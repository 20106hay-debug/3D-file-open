/**
 * Streaming chunked byte-level OBJ parser (Uint8Array / Float32Array / Uint32Array).
 *
 * Strictly avoids whole-file string allocation, `split('\n')`, `replace()`, or global regexes
 * so 60MB–200MB+ HK CSDI OBJ tiles parse cleanly inside a Web Worker with minimal GC pressure.
 */

export const OBJ_PARSE_CHUNK_BYTES = 2 * 1024 * 1024; // 2 MB chunk window
const MAX_MTLLIB_HEADER_SCAN_BYTES = 8 * 1024;

export interface ObjParseProgress {
  bytesRead: number;
  totalBytes: number;
  vertices: number;
  faces: number;
  phase: 'parsing' | 'finalizing';
}

export interface ParsedObjMaterialMeshData {
  materialName: string;
  positions: Float32Array;
  normals: Float32Array | null;
  uvs: Float32Array | null;
  vertexCount: number;
  triangleCount: number;
}

export interface ParsedObjBinaryResult {
  meshes: ParsedObjMaterialMeshData[];
  mtllib: string | null;
  bytesRead: number;
  totalBytes: number;
  vertexPoolCount: number;
  faceCount: number;
  totalVertices: number;
  totalTriangles: number;
  elapsedMs: number;
  /** Unique underlying ArrayBuffers ready for postMessage(..., transferables). */
  transferables: ArrayBuffer[];
}

class GrowableFloat32 {
  private buf: Float32Array;
  public length = 0;

  constructor(initialCapacity = 1024) {
    this.buf = new Float32Array(Math.max(16, initialCapacity));
  }

  private ensure(extra: number): void {
    const needed = this.length + extra;
    if (needed <= this.buf.length) return;
    let nextCap = Math.ceil(this.buf.length * 1.5);
    if (nextCap < needed) nextCap = needed;
    const next = new Float32Array(nextCap);
    next.set(this.buf.subarray(0, this.length));
    this.buf = next;
  }

  push3(a: number, b: number, c: number): void {
    this.ensure(3);
    const l = this.length;
    this.buf[l] = a;
    this.buf[l + 1] = b;
    this.buf[l + 2] = c;
    this.length = l + 3;
  }

  push2(a: number, b: number): void {
    this.ensure(2);
    const l = this.length;
    this.buf[l] = a;
    this.buf[l + 1] = b;
    this.length = l + 2;
  }

  get raw(): Float32Array {
    return this.buf;
  }

  /**
   * Produces a tightly trimmed Float32Array backed by its own exclusive ArrayBuffer
   * so it can be safely listed in postMessage transferables without aliasing.
   */
  toTransferableFloat32(): Float32Array {
    if (this.length === 0) return new Float32Array(0);
    if (this.length === this.buf.length) return this.buf;
    return this.buf.slice(0, this.length);
  }
}

class GrowableUint32 {
  private buf: Uint32Array;
  public length = 0;

  constructor(initialCapacity = 64) {
    this.buf = new Uint32Array(Math.max(16, initialCapacity));
  }

  push(val: number): void {
    if (this.length >= this.buf.length) {
      const next = new Uint32Array(Math.ceil(this.buf.length * 1.5));
      next.set(this.buf);
      this.buf = next;
    }
    this.buf[this.length++] = val >>> 0;
  }

  reset(): void {
    this.length = 0;
  }

  getAt(i: number): number {
    return this.buf[i];
  }
}

interface MaterialBucket {
  name: string;
  positions: GrowableFloat32;
  normals: GrowableFloat32;
  uvs: GrowableFloat32;
  hasNormals: boolean;
  hasUvs: boolean;
}

const ASCII_POW10 = (() => {
  const arr = new Float64Array(61); // indices -30..+30 shifted by +30
  for (let i = -30; i <= 30; i++) {
    arr[i + 30] = Math.pow(10, i);
  }
  return arr;
})();

function isHorizontalSpace(c: number): boolean {
  return c === 32 || c === 9 || c === 13;
}

function skipSpaces(bytes: Uint8Array, pos: number, end: number): number {
  while (pos < end && isHorizontalSpace(bytes[pos])) pos++;
  return pos;
}

/**
 * Zero-allocation ASCII float parser directly over Uint8Array bytes.
 * Supports sign, decimals, and scientific notation (e/E).
 */
export function parseAsciiFloat(
  bytes: Uint8Array,
  start: number,
  end: number,
): { value: number; next: number } {
  let pos = skipSpaces(bytes, start, end);
  if (pos >= end) return { value: 0, next: pos };

  let sign = 1;
  const first = bytes[pos];
  if (first === 45 /* - */) {
    sign = -1;
    pos++;
  } else if (first === 43 /* + */) {
    pos++;
  }

  let intPart = 0;
  let digits = 0;
  while (pos < end) {
    const d = bytes[pos] - 48;
    if (d < 0 || d > 9) break;
    intPart = intPart * 10 + d;
    digits++;
    pos++;
  }

  let fracPart = 0;
  let fracScale = 1;
  if (pos < end && bytes[pos] === 46 /* . */) {
    pos++;
    while (pos < end) {
      const d = bytes[pos] - 48;
      if (d < 0 || d > 9) break;
      if (fracScale < 1e15) {
        fracPart = fracPart * 10 + d;
        fracScale *= 10;
      }
      digits++;
      pos++;
    }
  }

  if (digits === 0) {
    // Advance past non-numeric token (e.g. NaN / inf / stray symbol)
    while (pos < end && !isHorizontalSpace(bytes[pos]) && bytes[pos] !== 35) pos++;
    return { value: 0, next: pos };
  }

  let value = intPart + (fracScale > 1 ? fracPart / fracScale : 0);

  if (pos < end && (bytes[pos] === 101 /* e */ || bytes[pos] === 69 /* E */)) {
    pos++;
    let expSign = 1;
    if (pos < end && bytes[pos] === 45) {
      expSign = -1;
      pos++;
    } else if (pos < end && bytes[pos] === 43) {
      pos++;
    }
    let exp = 0;
    while (pos < end) {
      const d = bytes[pos] - 48;
      if (d < 0 || d > 9) break;
      exp = exp * 10 + d;
      pos++;
    }
    const signedExp = expSign * exp;
    if (signedExp >= -30 && signedExp <= 30) {
      value *= ASCII_POW10[signedExp + 30];
    } else {
      value *= Math.pow(10, signedExp);
    }
  }

  return { value: sign * value, next: pos };
}

function parseAsciiIntToken(
  bytes: Uint8Array,
  start: number,
  end: number,
): { value: number; hasValue: boolean; next: number } {
  let pos = start;
  if (pos >= end) return { value: 0, hasValue: false, next: pos };
  let sign = 1;
  const first = bytes[pos];
  if (first === 45 /* - */) {
    sign = -1;
    pos++;
  } else if (first === 43 /* + */) {
    pos++;
  }
  let val = 0;
  let hasDigit = false;
  while (pos < end) {
    const d = bytes[pos] - 48;
    if (d < 0 || d > 9) break;
    val = val * 10 + d;
    hasDigit = true;
    pos++;
  }
  return { value: hasDigit ? sign * val : 0, hasValue: hasDigit, next: pos };
}

function resolveObjIndex(rawIdx: number, poolCount: number): number {
  if (rawIdx > 0) return rawIdx - 1;
  if (rawIdx < 0) return poolCount + rawIdx;
  return -1;
}

/**
 * Peeks at the beginning of a Uint8Array / Blob for an `mtllib <name>` directive
 * without decoding the full file into a JavaScript string.
 */
export function extractMtllibFromBytes(bytes: Uint8Array): string | null {
  const limit = Math.min(bytes.length, MAX_MTLLIB_HEADER_SCAN_BYTES);
  const decoder = new TextDecoder('utf-8');
  let pos = 0;
  while (pos < limit) {
    let nl = pos;
    while (nl < limit && bytes[nl] !== 10 /* \n */) nl++;
    let s = skipSpaces(bytes, pos, nl);
    // Match ASCII `mtllib ` (case-insensitive)
    if (
      nl - s >= 7 &&
      (bytes[s] === 109 || bytes[s] === 77) &&
      (bytes[s + 1] === 116 || bytes[s + 1] === 84) &&
      (bytes[s + 2] === 108 || bytes[s + 2] === 76) &&
      (bytes[s + 3] === 108 || bytes[s + 3] === 76) &&
      (bytes[s + 4] === 105 || bytes[s + 4] === 73) &&
      (bytes[s + 5] === 98 || bytes[s + 5] === 66) &&
      isHorizontalSpace(bytes[s + 6])
    ) {
      let e = nl;
      for (let k = s + 7; k < nl; k++) {
        if (bytes[k] === 35 /* # */) {
          e = k;
          break;
        }
      }
      while (e > s + 7 && isHorizontalSpace(bytes[e - 1])) e--;
      const name = decoder.decode(bytes.subarray(skipSpaces(bytes, s + 7, e), e)).trim();
      if (name) return name;
    }
    pos = nl + 1;
  }
  return null;
}

/**
 * Computes flat per-triangle normals in-place so WebGL can render meshes immediately
 * without requiring the main thread to invoke `geometry.computeVertexNormals()`.
 */
function computeFlatNormals(positions: Float32Array): Float32Array {
  const len = positions.length;
  const normals = new Float32Array(len);
  for (let i = 0; i + 8 < len; i += 9) {
    const ax = positions[i];
    const ay = positions[i + 1];
    const az = positions[i + 2];
    const bx = positions[i + 3] - ax;
    const by = positions[i + 4] - ay;
    const bz = positions[i + 5] - az;
    const cx = positions[i + 6] - ax;
    const cy = positions[i + 7] - ay;
    const cz = positions[i + 8] - az;
    let nx = by * cz - bz * cy;
    let ny = bz * cx - bx * cz;
    let nz = bx * cy - by * cx;
    const invLen = Math.hypot(nx, ny, nz);
    if (invLen > 1e-12) {
      const s = 1 / invLen;
      nx *= s;
      ny *= s;
      nz *= s;
    } else {
      nx = 0;
      ny = 0;
      nz = 1;
    }
    normals[i] = nx;
    normals[i + 1] = ny;
    normals[i + 2] = nz;
    normals[i + 3] = nx;
    normals[i + 4] = ny;
    normals[i + 5] = nz;
    normals[i + 6] = nx;
    normals[i + 7] = ny;
    normals[i + 8] = nz;
  }
  return normals;
}

/**
 * Stateful incremental chunked OBJ binary parser. Feed arbitrary Uint8Array chunks
 * via `pushChunk()`, then call `finish()` to get compact Transferable TypedArrays.
 */
export class StreamingObjBinaryParser {
  private readonly posPool = new GrowableFloat32(4096);
  private readonly uvPool = new GrowableFloat32(4096);
  private readonly normPool = new GrowableFloat32(4096);
  private readonly buckets = new Map<string, MaterialBucket>();
  private readonly decoder = new TextDecoder('utf-8');
  private readonly faceV = new GrowableUint32(16);
  private readonly faceVt = new GrowableUint32(16);
  private readonly faceVn = new GrowableUint32(16);
  private readonly faceHasVt = new Uint8Array(256);
  private readonly faceHasVn = new Uint8Array(256);
  private leftover: Uint8Array | null = null;
  private activeBucket: MaterialBucket;
  private mtllib: string | null = null;
  private bytesRead = 0;
  private faceCount = 0;
  private readonly startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();

  constructor() {
    this.activeBucket = this.getOrCreateBucket('');
  }

  private getOrCreateBucket(name: string): MaterialBucket {
    let b = this.buckets.get(name);
    if (!b) {
      b = {
        name,
        positions: new GrowableFloat32(1024),
        normals: new GrowableFloat32(1024),
        uvs: new GrowableFloat32(1024),
        hasNormals: false,
        hasUvs: false,
      };
      this.buckets.set(name, b);
    }
    return b;
  }

  private emitVertex(
    bucket: MaterialBucket,
    vi: number,
    vti: number,
    hasVt: boolean,
    vni: number,
    hasVn: boolean,
  ): void {
    const pArr = this.posPool.raw;
    const po = vi * 3;
    if (po >= 0 && po + 2 < this.posPool.length) {
      bucket.positions.push3(pArr[po], pArr[po + 1], pArr[po + 2]);
    } else {
      bucket.positions.push3(0, 0, 0);
    }

    if (hasVt) {
      const uArr = this.uvPool.raw;
      const uo = vti * 2;
      if (uo >= 0 && uo + 1 < this.uvPool.length) {
        bucket.uvs.push2(uArr[uo], uArr[uo + 1]);
        bucket.hasUvs = true;
      } else {
        bucket.uvs.push2(0, 0);
      }
    } else if (bucket.hasUvs) {
      bucket.uvs.push2(0, 0);
    }

    if (hasVn) {
      const nArr = this.normPool.raw;
      const no = vni * 3;
      if (no >= 0 && no + 2 < this.normPool.length) {
        bucket.normals.push3(nArr[no], nArr[no + 1], nArr[no + 2]);
        bucket.hasNormals = true;
      } else {
        bucket.normals.push3(0, 0, 1);
      }
    } else if (bucket.hasNormals) {
      bucket.normals.push3(0, 0, 1);
    }
  }

  private parseLine(bytes: Uint8Array, start: number, rawEnd: number): void {
    let s = skipSpaces(bytes, start, rawEnd);
    if (s >= rawEnd) return;
    const b0 = bytes[s];
    if (b0 === 35 /* # */) return;

    // Trim inline comment (#) within this single line slice
    let end = rawEnd;
    for (let k = s; k < rawEnd; k++) {
      if (bytes[k] === 35 /* # */) {
        end = k;
        break;
      }
    }
    while (end > s && isHorizontalSpace(bytes[end - 1])) end--;
    if (s >= end) return;

    // Fast path: v / vt / vn
    if (b0 === 118 /* v */) {
      const b1 = s + 1 < end ? bytes[s + 1] : 0;
      if (isHorizontalSpace(b1)) {
        const r0 = parseAsciiFloat(bytes, s + 2, end);
        const r1 = parseAsciiFloat(bytes, r0.next, end);
        const r2 = parseAsciiFloat(bytes, r1.next, end);
        this.posPool.push3(r0.value, r1.value, r2.value);
        return;
      }
      if (b1 === 116 /* vt */ && s + 2 < end && isHorizontalSpace(bytes[s + 2])) {
        const r0 = parseAsciiFloat(bytes, s + 3, end);
        const r1 = parseAsciiFloat(bytes, r0.next, end);
        this.uvPool.push2(r0.value, r1.value);
        return;
      }
      if (b1 === 110 /* vn */ && s + 2 < end && isHorizontalSpace(bytes[s + 2])) {
        const r0 = parseAsciiFloat(bytes, s + 3, end);
        const r1 = parseAsciiFloat(bytes, r0.next, end);
        const r2 = parseAsciiFloat(bytes, r1.next, end);
        this.normPool.push3(r0.value, r1.value, r2.value);
        return;
      }
      return;
    }

    // Fast path: f (tri, quad, or n-gon fan triangulation)
    if (b0 === 102 /* f */ && s + 1 < end && isHorizontalSpace(bytes[s + 1])) {
      let pos = skipSpaces(bytes, s + 2, end);
      this.faceV.reset();
      this.faceVt.reset();
      this.faceVn.reset();
      const vPoolCount = Math.floor(this.posPool.length / 3);
      const vtPoolCount = Math.floor(this.uvPool.length / 2);
      const vnPoolCount = Math.floor(this.normPool.length / 3);

      let count = 0;
      let anyHasVt = false;
      let anyHasVn = false;

      while (pos < end) {
        const vt = parseAsciiIntToken(bytes, pos, end);
        pos = vt.next;
        if (!vt.hasValue) {
          // Skip unexpected character
          while (pos < end && !isHorizontalSpace(bytes[pos])) pos++;
          pos = skipSpaces(bytes, pos, end);
          continue;
        }
        const vi = resolveObjIndex(vt.value, vPoolCount);
        let vti = 0;
        let hasVt = false;
        let vni = 0;
        let hasVn = false;

        if (pos < end && bytes[pos] === 47 /* / */) {
          pos++;
          if (pos < end && bytes[pos] !== 47) {
            const t = parseAsciiIntToken(bytes, pos, end);
            pos = t.next;
            if (t.hasValue) {
              vti = resolveObjIndex(t.value, vtPoolCount);
              hasVt = vti >= 0 && vti < vtPoolCount;
            }
          }
          if (pos < end && bytes[pos] === 47 /* / */) {
            pos++;
            const n = parseAsciiIntToken(bytes, pos, end);
            pos = n.next;
            if (n.hasValue) {
              vni = resolveObjIndex(n.value, vnPoolCount);
              hasVn = vni >= 0 && vni < vnPoolCount;
            }
          }
        }

        // Advance safely if extra slashes exist
        while (pos < end && !isHorizontalSpace(bytes[pos])) pos++;
        pos = skipSpaces(bytes, pos, end);

        if (vi < 0 || vi >= vPoolCount) continue;

        this.faceV.push(vi);
        this.faceVt.push(hasVt ? vti : 0);
        this.faceVn.push(hasVn ? vni : 0);
        if (count < this.faceHasVt.length) {
          this.faceHasVt[count] = hasVt ? 1 : 0;
          this.faceHasVn[count] = hasVn ? 1 : 0;
        }
        if (hasVt) anyHasVt = true;
        if (hasVn) anyHasVn = true;
        count++;
      }

      if (count >= 3) {
        const bucket = this.activeBucket;
        // Backfill earlier missing UVs/normals in the same bucket if this face introduces them
        const currentVerts = Math.floor(bucket.positions.length / 3);
        if (anyHasVt && !bucket.hasUvs) {
          for (let pad = 0; pad < currentVerts; pad++) bucket.uvs.push2(0, 0);
          bucket.hasUvs = true;
        }
        if (anyHasVn && !bucket.hasNormals) {
          for (let pad = 0; pad < currentVerts; pad++) bucket.normals.push3(0, 0, 1);
          bucket.hasNormals = true;
        }

        const v0 = this.faceV.getAt(0);
        const vt0 = this.faceVt.getAt(0);
        const vn0 = this.faceVn.getAt(0);
        const hvt0 = this.faceHasVt[0] === 1;
        const hvn0 = this.faceHasVn[0] === 1;

        for (let k = 1; k + 1 < count; k++) {
          const vk = this.faceV.getAt(k);
          const vtk = this.faceVt.getAt(k);
          const vnk = this.faceVn.getAt(k);
          const hvtk = k < this.faceHasVt.length ? this.faceHasVt[k] === 1 : false;
          const hvnk = k < this.faceHasVn.length ? this.faceHasVn[k] === 1 : false;

          const vk1 = this.faceV.getAt(k + 1);
          const vtk1 = this.faceVt.getAt(k + 1);
          const vnk1 = this.faceVn.getAt(k + 1);
          const hvtk1 = k + 1 < this.faceHasVt.length ? this.faceHasVt[k + 1] === 1 : false;
          const hvnk1 = k + 1 < this.faceHasVn.length ? this.faceHasVn[k + 1] === 1 : false;

          this.emitVertex(bucket, v0, vt0, hvt0, vn0, hvn0);
          this.emitVertex(bucket, vk, vtk, hvtk, vnk, hvnk);
          this.emitVertex(bucket, vk1, vtk1, hvtk1, vnk1, hvnk1);
        }
        this.faceCount++;
      }
      return;
    }

    // usemtl <materialName>
    if (
      b0 === 117 /* u */ &&
      end - s >= 7 &&
      bytes[s + 1] === 115 /* s */ &&
      bytes[s + 2] === 101 /* e */ &&
      bytes[s + 3] === 109 /* m */ &&
      bytes[s + 4] === 116 /* t */ &&
      bytes[s + 5] === 108 /* l */ &&
      isHorizontalSpace(bytes[s + 6])
    ) {
      const matName = this.decoder
        .decode(bytes.subarray(skipSpaces(bytes, s + 7, end), end))
        .trim();
      this.activeBucket = this.getOrCreateBucket(matName);
      return;
    }

    // mtllib <filename>
    if (
      this.mtllib === null &&
      (b0 === 109 || b0 === 77) &&
      end - s >= 7 &&
      (bytes[s + 1] === 116 || bytes[s + 1] === 84) &&
      (bytes[s + 2] === 108 || bytes[s + 2] === 76) &&
      (bytes[s + 3] === 108 || bytes[s + 3] === 76) &&
      (bytes[s + 4] === 105 || bytes[s + 4] === 73) &&
      (bytes[s + 5] === 98 || bytes[s + 5] === 66) &&
      isHorizontalSpace(bytes[s + 6])
    ) {
      const libName = this.decoder
        .decode(bytes.subarray(skipSpaces(bytes, s + 7, end), end))
        .trim();
      if (libName) this.mtllib = libName;
    }
  }

  pushChunk(chunk: Uint8Array): void {
    if (chunk.byteLength === 0) return;
    this.bytesRead += chunk.byteLength;

    let data: Uint8Array;
    if (this.leftover && this.leftover.byteLength > 0) {
      data = new Uint8Array(this.leftover.byteLength + chunk.byteLength);
      data.set(this.leftover, 0);
      data.set(chunk, this.leftover.byteLength);
      this.leftover = null;
    } else {
      data = chunk;
    }

    let lineStart = 0;
    const len = data.byteLength;
    for (let i = 0; i < len; i++) {
      if (data[i] === 10 /* \n */) {
        this.parseLine(data, lineStart, i);
        lineStart = i + 1;
      }
    }

    if (lineStart < len) {
      this.leftover = data.slice(lineStart);
    }
  }

  getProgress(totalBytes: number, phase: 'parsing' | 'finalizing' = 'parsing'): ObjParseProgress {
    return {
      bytesRead: this.bytesRead,
      totalBytes: Math.max(totalBytes, this.bytesRead),
      vertices: Math.floor(this.posPool.length / 3),
      faces: this.faceCount,
      phase,
    };
  }

  finish(totalBytes = this.bytesRead): ParsedObjBinaryResult {
    if (this.leftover && this.leftover.byteLength > 0) {
      this.parseLine(this.leftover, 0, this.leftover.byteLength);
      this.leftover = null;
    }

    const meshes: ParsedObjMaterialMeshData[] = [];
    const transferables: ArrayBuffer[] = [];
    let totalVertices = 0;
    let totalTriangles = 0;

    for (const bucket of this.buckets.values()) {
      const vertexCount = Math.floor(bucket.positions.length / 3);
      if (vertexCount < 3) continue;
      const triangleCount = Math.floor(vertexCount / 3);

      const positions = bucket.positions.toTransferableFloat32();
      transferables.push(positions.buffer as ArrayBuffer);

      let normals: Float32Array | null = null;
      if (bucket.hasNormals && bucket.normals.length >= vertexCount * 3) {
        normals = bucket.normals.toTransferableFloat32();
      } else {
        normals = computeFlatNormals(positions);
      }
      transferables.push(normals.buffer as ArrayBuffer);

      let uvs: Float32Array | null = null;
      if (bucket.hasUvs && bucket.uvs.length >= vertexCount * 2) {
        uvs = bucket.uvs.toTransferableFloat32();
        transferables.push(uvs.buffer as ArrayBuffer);
      }

      meshes.push({
        materialName: bucket.name,
        positions,
        normals,
        uvs,
        vertexCount,
        triangleCount,
      });
      totalVertices += vertexCount;
      totalTriangles += triangleCount;
    }

    const endedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return {
      meshes,
      mtllib: this.mtllib,
      bytesRead: this.bytesRead,
      totalBytes: Math.max(totalBytes, this.bytesRead),
      vertexPoolCount: Math.floor(this.posPool.length / 3),
      faceCount: this.faceCount,
      totalVertices,
      totalTriangles,
      elapsedMs: Math.max(0, Math.round(endedAt - this.startedAt)),
      transferables,
    };
  }
}

/**
 * Parses an in-memory Uint8Array in fixed chunks (default 2MB) with zero whole-file string ops.
 */
export function parseObjFromUint8Array(
  bytes: Uint8Array,
  options?: {
    chunkBytes?: number;
    onProgress?: (progress: ObjParseProgress) => void;
    progressIntervalMs?: number;
  },
): ParsedObjBinaryResult {
  const chunkBytes = Math.max(64, options?.chunkBytes ?? OBJ_PARSE_CHUNK_BYTES);
  const parser = new StreamingObjBinaryParser();
  const totalBytes = bytes.byteLength;
  const intervalMs = options?.progressIntervalMs ?? 120;
  let lastEmit = 0;

  for (let offset = 0; offset < totalBytes; offset += chunkBytes) {
    const end = Math.min(totalBytes, offset + chunkBytes);
    parser.pushChunk(bytes.subarray(offset, end));
    if (options?.onProgress) {
      const now = Date.now();
      if (now - lastEmit >= intervalMs || end >= totalBytes) {
        lastEmit = now;
        options.onProgress(parser.getProgress(totalBytes, 'parsing'));
      }
    }
  }

  options?.onProgress?.(parser.getProgress(totalBytes, 'finalizing'));
  return parser.finish(totalBytes);
}

/**
 * Parses a Blob / File sequentially in 2MB–4MB slices via `blob.slice()` so giant OBJs
 * never need to be decoded into a single UTF-16 string or resident ArrayBuffer.
 */
export async function parseObjFromBlobInChunks(
  blob: Blob,
  options?: {
    chunkBytes?: number;
    onProgress?: (progress: ObjParseProgress) => void;
    progressIntervalMs?: number;
    signal?: AbortSignal;
  },
): Promise<ParsedObjBinaryResult> {
  const chunkBytes = Math.max(64 * 1024, options?.chunkBytes ?? OBJ_PARSE_CHUNK_BYTES);
  const parser = new StreamingObjBinaryParser();
  const totalBytes = blob.size;
  const intervalMs = options?.progressIntervalMs ?? 120;
  let lastEmit = 0;

  for (let offset = 0; offset < totalBytes; offset += chunkBytes) {
    if (options?.signal?.aborted) {
      throw new DOMException('Loading cancelled', 'AbortError');
    }
    const end = Math.min(totalBytes, offset + chunkBytes);
    const sliceBuf = await blob.slice(offset, end).arrayBuffer();
    parser.pushChunk(new Uint8Array(sliceBuf));
    if (options?.onProgress) {
      const now = Date.now();
      if (now - lastEmit >= intervalMs || end >= totalBytes) {
        lastEmit = now;
        options.onProgress(parser.getProgress(totalBytes, 'parsing'));
      }
    }
  }

  if (options?.signal?.aborted) {
    throw new DOMException('Loading cancelled', 'AbortError');
  }
  options?.onProgress?.(parser.getProgress(totalBytes, 'finalizing'));
  return parser.finish(totalBytes);
}

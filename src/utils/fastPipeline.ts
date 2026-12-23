import { getBaseName, normalizeZipPath } from './mtlPathResolver';
import type {
  ArchiveEntryMeta,
  CompanionHintMap,
  GroupedArchiveResult,
  TileGroup,
} from './tileGrouping';
import { groupArchiveEntriesByTile } from './tileGrouping';

/** Default threshold above which the UI highlights "快速預覽 (只讀 v/f)" before full parse. */
export const LARGE_OBJ_PREVIEW_BYTES = 12 * 1024 * 1024;

export function isLargeObjForQuickPreview(
  sizeBytes: number,
  thresholdBytes = LARGE_OBJ_PREVIEW_BYTES,
): boolean {
  return sizeBytes >= thresholdBytes;
}

export interface FlatAssetMaps {
  /** Normalized full lowercase path -> original entry path */
  pathMap: Map<string, string>;
  /** Lowercase basename -> array of original entry paths (O(1) lookup) */
  baseNameMap: Map<string, string[]>;
  /** Lowercase stem -> array of original entry paths */
  stemMap: Map<string, string[]>;
}

/**
 * Builds flat O(1) lookup maps keyed by lowercase normalized path, basename, and stem
 * so companion .mtl and texture discovery avoids repeated linear Array scans.
 */
export function buildFlatAssetMaps(entries: ReadonlyArray<ArchiveEntryMeta>): FlatAssetMaps {
  const pathMap = new Map<string, string>();
  const baseNameMap = new Map<string, string[]>();
  const stemMap = new Map<string, string[]>();

  for (let i = 0; i < entries.length; i++) {
    const p = entries[i].path;
    const norm = normalizeZipPath(p);
    pathMap.set(norm, p);

    const base = getBaseName(p);
    let baseBucket = baseNameMap.get(base);
    if (!baseBucket) {
      baseBucket = [];
      baseNameMap.set(base, baseBucket);
    }
    baseBucket.push(p);

    const dot = base.lastIndexOf('.');
    const stem = dot >= 0 ? base.slice(0, dot) : base;
    let stemBucket = stemMap.get(stem);
    if (!stemBucket) {
      stemBucket = [];
      stemMap.set(stem, stemBucket);
    }
    stemBucket.push(p);
  }

  return { pathMap, baseNameMap, stemMap };
}

/**
 * Single-pass OBJ preprocessor that strips comments (#), blank lines, and redundant
 * whitespace without running global multi-pass regexes across giant strings.
 */
export function preprocessObjText(raw: string): string {
  const len = raw.length;
  if (len === 0) return '';
  const out: string[] = [];
  let pos = 0;

  while (pos < len) {
    let nl = raw.indexOf('\n', pos);
    if (nl === -1) nl = len;

    // Trim leading whitespace
    let start = pos;
    let end = nl;
    while (start < end) {
      const c = raw.charCodeAt(start);
      if (c === 32 || c === 9 || c === 13) start++;
      else break;
    }

    // Skip blank lines and comment lines (#)
    if (start < end && raw.charCodeAt(start) !== 35 /* # */) {
      // Trim trailing whitespace
      while (end > start) {
        const c = raw.charCodeAt(end - 1);
        if (c === 32 || c === 9 || c === 13) end--;
        else break;
      }

      // Strip inline comment if present
      const hashIdx = raw.indexOf('#', start);
      if (hashIdx !== -1 && hashIdx < end) {
        end = hashIdx;
        while (end > start) {
          const c = raw.charCodeAt(end - 1);
          if (c === 32 || c === 9 || c === 13) end--;
          else break;
        }
      }

      if (start < end) {
        // Collapse repeated horizontal spaces/tabs in one small slice
        const line = raw.slice(start, end);
        out.push(line.indexOf('  ') !== -1 || line.indexOf('\t') !== -1 ? line.replace(/[ \t]+/g, ' ') : line);
      }
    }

    pos = nl + 1;
  }

  return out.join('\n');
}

export interface ObjQuickStats {
  vertexCount: number;
  faceCount: number;
  normalCount: number;
  uvCount: number;
  mtllib: string | null;
}

function accumulateObjLine(line: string, stats: ObjQuickStats): void {
  const len = line.length;
  let i = 0;
  while (i < len && (line.charCodeAt(i) === 32 || line.charCodeAt(i) === 9)) i++;
  if (i >= len) return;

  const c0 = line.charCodeAt(i);
  if (c0 === 35 /* # */) return;

  const c1 = i + 1 < len ? line.charCodeAt(i + 1) : 0;
  if (c0 === 118 /* v */) {
    if (c1 === 32 || c1 === 9) {
      stats.vertexCount += 1;
    } else if (c1 === 110 /* n */ && i + 2 < len && (line.charCodeAt(i + 2) === 32 || line.charCodeAt(i + 2) === 9)) {
      stats.normalCount += 1;
    } else if (c1 === 116 /* t */ && i + 2 < len && (line.charCodeAt(i + 2) === 32 || line.charCodeAt(i + 2) === 9)) {
      stats.uvCount += 1;
    }
    return;
  }
  if (c0 === 102 /* f */ && (c1 === 32 || c1 === 9)) {
    stats.faceCount += 1;
    return;
  }
  if (!stats.mtllib && c0 === 109 /* m */ && line.slice(i, i + 7).toLowerCase() === 'mtllib ') {
    const rawVal = line.slice(i + 7);
    const hashIdx = rawVal.indexOf('#');
    const val = (hashIdx !== -1 ? rawVal.slice(0, hashIdx) : rawVal).trim();
    if (val) stats.mtllib = val;
  }
}

/**
 * Counts only v/vn/vt/f lines and first mtllib directive in a single linear pass.
 */
export function scanObjQuickStats(raw: string): ObjQuickStats {
  const stats: ObjQuickStats = {
    vertexCount: 0,
    faceCount: 0,
    normalCount: 0,
    uvCount: 0,
    mtllib: null,
  };
  let pos = 0;
  const len = raw.length;
  while (pos < len) {
    let nl = raw.indexOf('\n', pos);
    if (nl === -1) nl = len;
    accumulateObjLine(raw.slice(pos, nl), stats);
    pos = nl + 1;
  }
  return stats;
}

/**
 * Streams a ReadableStream<Uint8Array> chunk-by-chunk to count OBJ v/f stats
 * without ever materializing the full file as a single giant string.
 */
export async function scanObjQuickStatsFromStream(
  stream: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
): Promise<ObjQuickStats> {
  const stats: ObjQuickStats = {
    vertexCount: 0,
    faceCount: 0,
    normalCount: 0,
    uvCount: 0,
    mtllib: null,
  };
  const reader = stream.getReader();
  const decoder = new TextDecoder('utf-8');
  let carry = '';

  try {
    while (true) {
      if (signal?.aborted) {
        await reader.cancel().catch(() => {});
        throw new DOMException('Loading cancelled', 'AbortError');
      }
      const { value, done } = await reader.read();
      if (done) break;
      const chunkText = carry + decoder.decode(value, { stream: true });
      const lines = chunkText.split('\n');
      carry = lines.pop() ?? '';
      for (let i = 0; i < lines.length; i++) {
        accumulateObjLine(lines[i], stats);
      }
    }
    const tail = carry + decoder.decode();
    if (tail) accumulateObjLine(tail, stats);
    return stats;
  } finally {
    reader.releaseLock();
  }
}

/**
 * Counts how many distinct parent folders contain .obj entries.
 */
export function countUniqueObjFolders(tiles: ReadonlyArray<TileGroup>): number {
  const folders = new Set<string>();
  for (let i = 0; i < tiles.length; i++) {
    folders.add(tiles[i].folder || '');
  }
  return folders.size;
}

function waitNextFrameOrTimeout(fallbackMs = 60): Promise<void> {
  return new Promise<void>((resolve) => {
    if (typeof requestAnimationFrame !== 'function') {
      setTimeout(resolve, 0);
      return;
    }
    let done = false;
    let rafId = 0;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (typeof cancelAnimationFrame === 'function' && rafId) {
        cancelAnimationFrame(rafId);
      }
      resolve();
    };
    const timer = setTimeout(finish, fallbackMs);
    rafId = requestAnimationFrame(finish);
  });
}

/**
 * Time-slice yield scheduler: in Turbo mode yields at most once every `budgetMs` (default 16ms)
 * instead of blocking/waiting after every single file or mesh.
 */
export class TimeSliceYielder {
  private lastYieldMs: number;

  constructor(private readonly nowFn: () => number = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())) {
    this.lastYieldMs = this.nowFn();
  }

  shouldYield(budgetMs: number): boolean {
    if (budgetMs <= 0) return true;
    return this.nowFn() - this.lastYieldMs >= budgetMs;
  }

  async maybeYield(budgetMs: number, pauseMs: number): Promise<boolean> {
    if (pauseMs > 0) {
      await new Promise<void>((resolve) => {
        setTimeout(() => {
          waitNextFrameOrTimeout(60).then(resolve);
        }, pauseMs);
      });
      this.lastYieldMs = this.nowFn();
      return true;
    }

    if (!this.shouldYield(budgetMs)) {
      return false;
    }

    await waitNextFrameOrTimeout(60);
    this.lastYieldMs = this.nowFn();
    return true;
  }
}

/**
 * Self-contained inline Blob Web Worker script for offloading ZIP/folder entry
 * pre-filtering, flat O(1) basename Map building, tile grouping, and natural sorting.
 */
const INDEX_WORKER_SOURCE = `
const TEXTURE_EXT = new Set(['jpg', 'jpeg', 'png', 'webp', 'bmp']);
const SUPPORTED_EXT = new Set(['obj', 'mtl', 'jpg', 'jpeg', 'png', 'webp', 'bmp']);
const KIND_ORDER = { coord: 0, sheet: 1, numeric: 2, alpha: 3 };

function normalizePath(raw) {
  const cleaned = String(raw || '').replace(/\\\\/g, '/').replace(/^blob:https?:\\/\\/[^/]+\\//i, '').replace(/^[a-zA-Z]:/, '').trim();
  const out = [];
  const parts = cleaned.split('/');
  for (let i = 0; i < parts.length; i++) {
    const s = parts[i];
    if (!s || s === '.') continue;
    if (s === '..') out.pop();
    else out.push(s);
  }
  return out.join('/').toLowerCase();
}
function origName(p) {
  const s = String(p || '').replace(/\\\\/g, '/');
  const idx = s.lastIndexOf('/');
  return idx >= 0 ? s.slice(idx + 1) : s;
}
function baseName(p) { return origName(p).toLowerCase(); }
function extOf(p) {
  const b = baseName(p);
  const i = b.lastIndexOf('.');
  return i >= 0 ? b.slice(i + 1) : '';
}
function stemOf(p) {
  const b = baseName(p);
  const i = b.lastIndexOf('.');
  return i >= 0 ? b.slice(0, i) : b;
}
function dirOf(p) {
  const n = normalizePath(p);
  const i = n.lastIndexOf('/');
  return i >= 0 ? n.slice(0, i) : '';
}
function natCmp(a, b) {
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
}
function isJunk(raw) {
  const norm = String(raw || '').replace(/\\\\/g, '/').replace(/^\\/+/, '');
  if (!norm || norm.endsWith('/')) return true;
  const segs = norm.toLowerCase().split('/').filter(Boolean);
  if (!segs.length) return true;
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    if (s === '__macosx' || s === '.thumbnails' || s === 'thumbnails' || s === '.trashed' || s === 'cache' || s === '.cache') return true;
    if (s.startsWith('.trashed-') || s.startsWith('._') || s.startsWith('thumbcache')) return true;
    if (s === '.ds_store' || s === 'thumbs.db' || s === 'desktop.ini') return true;
  }
  const b = segs[segs.length - 1];
  return b.endsWith('.thm') || b.endsWith('.tmp') || b.endsWith('.part');
}
function parseTileId(name) {
  const stem = origName(name).replace(/\\.[^.]+$/, '').trim();
  const numericMatches = stem.match(/-?\\d+(?:\\.\\d+)?/g) || [];
  const numericParts = numericMatches.map(Number).filter(Number.isFinite);
  const xy = stem.match(/(?:^|[_\\-\\s])X([+-]?\\d+(?:\\.\\d+)?)[_\\-\\s]+Y([+-]?\\d+(?:\\.\\d+)?)(?:[_\\-\\s]+Z?([+-]?\\d+(?:\\.\\d+)?))?/i);
  if (xy) {
    const x = Number(xy[1]), y = Number(xy[2]), z = xy[3] !== undefined ? Number(xy[3]) : undefined;
    return { kind: 'coord', label: 'X' + (x >= 0 ? '+' : '') + x + ' Y' + (y >= 0 ? '+' : '') + y + (z !== undefined ? ' #' + z : ''), x, y, z, numericParts: z !== undefined ? [x, y, z] : [x, y], groupKey: 'coord_' + x + '_' + y + (z !== undefined ? '_' + z : '') };
  }
  const tc = stem.match(/(?:tile|block|chunk|grid|cell)?[_\\-\\s]*([+-]\\d+(?:\\.\\d+)?)[_\\-\\s]+([+-]\\d+(?:\\.\\d+)?)(?:[_\\-\\s]+([+-]?\\d+(?:\\.\\d+)?))?/i)
    || stem.match(/(?:^|[_\\-\\s])(?:tile|block|chunk|grid|cell)[_\\-\\s]+(\\d+(?:\\.\\d+)?)[_\\-\\s]+(\\d+(?:\\.\\d+)?)(?:[_\\-\\s]+(\\d+(?:\\.\\d+)?))?/i);
  if (tc) {
    const x = Number(tc[1]), y = Number(tc[2]), z = tc[3] !== undefined ? Number(tc[3]) : undefined;
    const f = v => (v >= 0 ? '+' : '') + v;
    return { kind: 'coord', label: z !== undefined ? '(' + f(x) + ', ' + f(y) + ', ' + z + ')' : '(' + f(x) + ', ' + f(y) + ')', x, y, z, numericParts: z !== undefined ? [x, y, z] : [x, y], groupKey: 'coord_' + x + '_' + y + (z !== undefined ? '_' + z : '') };
  }
  const sh = stem.match(/(?:^|[^A-Za-z0-9])(\\d{1,2})[-_]?([NS][EW])[-_]?(\\d{1,2})([A-D])?(?:[-_](\\d+))?(?:$|[^A-Za-z0-9])/i);
  if (sh) {
    const sheetNum = Number(sh[1]), sheetQuadrant = sh[2].toUpperCase(), sheetSubNum = Number(sh[3]), sheetSubLetter = (sh[4] || '').toUpperCase(), sheetIndex = sh[5] !== undefined ? Number(sh[5]) : undefined;
    const label = sheetNum + '-' + sheetQuadrant + '-' + sheetSubNum + sheetSubLetter + (sheetIndex !== undefined ? '-' + sheetIndex : '');
    return { kind: 'sheet', label, sheetNum, sheetQuadrant, sheetSubNum, sheetSubLetter, sheetIndex, numericParts: sheetIndex !== undefined ? [sheetNum, sheetSubNum, sheetIndex] : [sheetNum, sheetSubNum], groupKey: 'sheet_' + label.toLowerCase() };
  }
  if (numericParts.length) {
    return { kind: 'numeric', label: '#' + numericParts[numericParts.length - 1], z: numericParts[numericParts.length - 1], numericParts, groupKey: stem.toLowerCase() };
  }
  return { kind: 'alpha', label: stem.slice(0, 14) || 'Tile', numericParts: [], groupKey: stem.toLowerCase() };
}
function cmpTileIds(a, b) {
  const A = a.parsedId, B = b.parsedId;
  if (A.kind !== B.kind) return KIND_ORDER[A.kind] - KIND_ORDER[B.kind];
  if (A.kind === 'coord') {
    if (A.x !== B.x) return A.x - B.x;
    if (A.y !== B.y) return A.y - B.y;
    const dz = (A.z ?? -Infinity) - (B.z ?? -Infinity);
    if (dz !== 0 && Number.isFinite(dz)) return dz;
    if ((A.z === undefined) !== (B.z === undefined)) return A.z === undefined ? -1 : 1;
    return natCmp(a.objName, b.objName);
  }
  if (A.kind === 'sheet') {
    if (A.sheetNum !== B.sheetNum) return A.sheetNum - B.sheetNum;
    const dq = A.sheetQuadrant.localeCompare(B.sheetQuadrant); if (dq !== 0) return dq;
    if (A.sheetSubNum !== B.sheetSubNum) return A.sheetSubNum - B.sheetSubNum;
    const dl = A.sheetSubLetter.localeCompare(B.sheetSubLetter); if (dl !== 0) return dl;
    if ((A.sheetIndex ?? -1) !== (B.sheetIndex ?? -1)) return (A.sheetIndex ?? -1) - (B.sheetIndex ?? -1);
    return natCmp(a.objName, b.objName);
  }
  if (A.kind === 'numeric') {
    const len = Math.max(A.numericParts.length, B.numericParts.length);
    for (let i = 0; i < len; i++) {
      if (A.numericParts[i] === undefined) return -1;
      if (B.numericParts[i] === undefined) return 1;
      if (A.numericParts[i] !== B.numericParts[i]) return A.numericParts[i] - B.numericParts[i];
    }
    return natCmp(a.objName, b.objName);
  }
  return natCmp(a.folder || '', b.folder || '') || natCmp(a.objName, b.objName);
}

self.onmessage = function (ev) {
  const { rawEntries, archiveName } = ev.data;
  const archiveId = parseTileId(archiveName || '');
  const validEntries = [];
  let skippedCount = 0;
  const sizeLookup = new Map();
  const objEntries = [];
  const mtlEntries = [];
  const texEntries = [];
  const mtlByStem = new Map();
  const mtlByGroupKey = new Map();
  const texByStem = new Map();
  const texByGroupKey = new Map();
  const texByFolder = new Map();

  for (let i = 0; i < rawEntries.length; i++) {
    const e = rawEntries[i];
    const ext = extOf(e.path);
    if (isJunk(e.path) || !SUPPORTED_EXT.has(ext)) {
      skippedCount += 1;
      continue;
    }
    validEntries.push(e);
    sizeLookup.set(e.path, e.sizeBytes || 0);
    if (ext === 'obj') {
      objEntries.push(e);
    } else if (ext === 'mtl') {
      mtlEntries.push(e);
      const st = stemOf(e.path);
      if (!mtlByStem.has(st)) mtlByStem.set(st, []);
      mtlByStem.get(st).push(e.path);
      const gk = parseTileId(origName(e.path)).groupKey;
      if (gk) {
        if (!mtlByGroupKey.has(gk)) mtlByGroupKey.set(gk, []);
        mtlByGroupKey.get(gk).push(e.path);
      }
    } else if (TEXTURE_EXT.has(ext)) {
      texEntries.push(e);
      const st = stemOf(e.path);
      if (!texByStem.has(st)) texByStem.set(st, []);
      texByStem.get(st).push(e.path);
      const gk = parseTileId(origName(e.path)).groupKey;
      if (gk) {
        if (!texByGroupKey.has(gk)) texByGroupKey.set(gk, []);
        texByGroupKey.get(gk).push(e.path);
      }
      const dir = dirOf(e.path);
      if (!texByFolder.has(dir)) texByFolder.set(dir, []);
      texByFolder.get(dir).push(e.path);
    }
  }

  const assignedMtls = new Set();
  const assignedTexs = new Set();
  const singleObj = objEntries.length === 1;

  const tiles = objEntries.map((objEntry) => {
    const objName = origName(objEntry.path);
    const objStem = stemOf(objEntry.path);
    const objFolder = dirOf(objEntry.path);
    const parsedId = parseTileId(objName);
    const matchedMtls = [];
    const matchedTexs = [];
    const seenMtl = new Set();
    const seenTex = new Set();

    const addMtl = (p) => { if (!seenMtl.has(p)) { seenMtl.add(p); matchedMtls.push(p); assignedMtls.add(p); } };
    const addTex = (p) => { if (!seenTex.has(p)) { seenTex.add(p); matchedTexs.push(p); assignedTexs.add(p); } };

    // O(1) exact stem / groupKey MTL matching
    const stemMtls = mtlByStem.get(objStem);
    if (stemMtls) for (let i = 0; i < stemMtls.length; i++) addMtl(stemMtls[i]);
    if (parsedId.kind !== 'alpha') {
      const gkMtls = mtlByGroupKey.get(parsedId.groupKey);
      if (gkMtls) for (let i = 0; i < gkMtls.length; i++) addMtl(gkMtls[i]);
    }
    if (singleObj) {
      for (let i = 0; i < mtlEntries.length; i++) {
        if (dirOf(mtlEntries[i].path) === objFolder) addMtl(mtlEntries[i].path);
      }
    }

    // O(1) exact stem / groupKey / same-folder texture matching
    if (singleObj) {
      for (let i = 0; i < texEntries.length; i++) addTex(texEntries[i].path);
    } else {
      const sTex = texByStem.get(objStem);
      if (sTex) for (let i = 0; i < sTex.length; i++) addTex(sTex[i]);
      if (parsedId.kind !== 'alpha') {
        const gTex = texByGroupKey.get(parsedId.groupKey);
        if (gTex) for (let i = 0; i < gTex.length; i++) addTex(gTex[i]);
      }
      const fTex = texByFolder.get(objFolder);
      if (fTex) {
        for (let i = 0; i < fTex.length; i++) {
          const tp = fTex[i];
          const ts = stemOf(tp);
          if (ts === objStem || ts.startsWith(objStem + '_') || ts.startsWith(objStem + '-') || ts.startsWith(objStem + '.')) {
            addTex(tp);
          }
        }
      }
    }

    matchedMtls.sort(natCmp);
    matchedTexs.sort(natCmp);
    const companions = [];
    let companionBytes = 0;
    for (let i = 0; i < matchedMtls.length; i++) {
      const p = matchedMtls[i];
      const sz = sizeLookup.get(p) || 0;
      companionBytes += sz;
      companions.push({ path: p, name: origName(p), ext: extOf(p).toUpperCase(), sizeBytes: sz, type: 'mtl' });
    }
    for (let i = 0; i < matchedTexs.length; i++) {
      const p = matchedTexs[i];
      const sz = sizeLookup.get(p) || 0;
      companionBytes += sz;
      companions.push({ path: p, name: origName(p), ext: extOf(p).toUpperCase(), sizeBytes: sz, type: 'texture' });
    }

    return {
      id: normalizePath(objEntry.path),
      objPath: objEntry.path,
      objName,
      objSizeBytes: objEntry.sizeBytes || 0,
      parsedId,
      mtlPaths: matchedMtls,
      texturePaths: matchedTexs,
      companions,
      totalSizeBytes: (objEntry.sizeBytes || 0) + companionBytes,
      folder: objFolder,
    };
  });

  tiles.sort(cmpTileIds);
  const unassignedMtlPaths = [];
  for (let i = 0; i < mtlEntries.length; i++) {
    if (!assignedMtls.has(mtlEntries[i].path)) unassignedMtlPaths.push(mtlEntries[i].path);
  }
  const unassignedTexturePaths = [];
  for (let i = 0; i < texEntries.length; i++) {
    if (!assignedTexs.has(texEntries[i].path)) unassignedTexturePaths.push(texEntries[i].path);
  }

  self.postMessage({
    grouped: { archiveId, tiles, unassignedMtlPaths, unassignedTexturePaths },
    validEntries,
    skippedCount,
  });
};
`;

export interface WorkerIndexResult {
  grouped: GroupedArchiveResult;
  validEntries: ArchiveEntryMeta[];
  skippedCount: number;
  usedWorker: boolean;
}

/**
 * Offloads archive entry filtering, flat O(1) basename Map matching, grouping,
 * and natural/coordinate sorting to an inline Blob Web Worker when supported.
 */
export async function indexEntriesInWorker(
  rawEntries: ArchiveEntryMeta[],
  archiveName: string,
  signal?: AbortSignal,
  hints?: CompanionHintMap,
): Promise<WorkerIndexResult> {
  if (signal?.aborted) {
    throw new DOMException('Loading cancelled', 'AbortError');
  }

  // Only spawn worker in browser environments where Worker + Blob URL are available
  if (
    typeof Worker !== 'undefined' &&
    typeof Blob !== 'undefined' &&
    typeof URL !== 'undefined' &&
    typeof URL.createObjectURL === 'function' &&
    !hints?.objToMtlLib &&
    !hints?.mtlToTextures
  ) {
    let workerUrl = '';
    let worker: Worker | null = null;
    try {
      workerUrl = URL.createObjectURL(new Blob([INDEX_WORKER_SOURCE], { type: 'text/javascript' }));
      worker = new Worker(workerUrl);

      const result = await new Promise<WorkerIndexResult>((resolve, reject) => {
        const onAbort = () => {
          reject(new DOMException('Loading cancelled', 'AbortError'));
        };
        signal?.addEventListener('abort', onAbort, { once: true });

        worker!.onmessage = (ev: MessageEvent) => {
          signal?.removeEventListener('abort', onAbort);
          const { grouped, validEntries, skippedCount } = ev.data as {
            grouped: GroupedArchiveResult;
            validEntries: ArchiveEntryMeta[];
            skippedCount: number;
          };
          resolve({ grouped, validEntries, skippedCount, usedWorker: true });
        };
        worker!.onerror = (err) => {
          signal?.removeEventListener('abort', onAbort);
          reject(err);
        };
        worker!.postMessage({ rawEntries, archiveName });
      });

      return result;
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') throw err;
      // Fallback to main thread below if CSP/WebView blocks blob workers
    } finally {
      if (worker) {
        try {
          worker.terminate();
        } catch {
          // ignore
        }
      }
      if (workerUrl) {
        try {
          URL.revokeObjectURL(workerUrl);
        } catch {
          // ignore
        }
      }
    }
  }

  const grouped = groupArchiveEntriesByTile(rawEntries, archiveName, hints);
  const validEntries = rawEntries.filter((e) => !e.path.endsWith('/'));
  return { grouped, validEntries, skippedCount: 0, usedWorker: false };
}

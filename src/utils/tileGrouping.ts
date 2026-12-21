import { getBaseName, getFileExtension, normalizeZipPath } from './mtlPathResolver';
import { isJunkAssetPath } from './archiveSource';

export type TileSortMode = 'id-asc' | 'id-desc' | 'filename' | 'size';

export type TileIdKind = 'coord' | 'sheet' | 'numeric' | 'alpha';

export interface ParsedTileIdentifier {
  kind: TileIdKind;
  label: string;
  /** Primary coordinate (X / Easting) when kind === 'coord' */
  x?: number;
  /** Secondary coordinate (Y / Northing) when kind === 'coord' */
  y?: number;
  /** Optional tertiary coordinate (Z) or index suffix */
  z?: number;
  /** HK sheet code parts, e.g. 11-SE-6A-1 -> [11, 'SE', 6, 'A', 1] */
  sheetNum?: number;
  sheetQuadrant?: string;
  sheetSubNum?: number;
  sheetSubLetter?: string;
  sheetIndex?: number;
  /** Extracted numeric segments for natural fallback */
  numericParts: number[];
  /** Normalized base key for grouping companions */
  groupKey: string;
}

export interface ArchiveEntryMeta {
  path: string;
  sizeBytes: number;
}

export interface TileCompanionAsset {
  path: string;
  name: string;
  ext: string;
  sizeBytes: number;
  type: 'mtl' | 'texture';
}

export interface TileGroup {
  id: string;
  objPath: string;
  objName: string;
  objSizeBytes: number;
  parsedId: ParsedTileIdentifier;
  mtlPaths: string[];
  texturePaths: string[];
  companions: TileCompanionAsset[];
  totalSizeBytes: number;
  folder: string;
  declaredMtlLib?: string;
  missingTextureRefs?: string[];
}

export interface GroupedArchiveResult {
  archiveId: ParsedTileIdentifier;
  tiles: TileGroup[];
  unassignedMtlPaths: string[];
  unassignedTexturePaths: string[];
}

const TEXTURE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'bmp']);

function getDirectory(path: string): string {
  const norm = normalizeZipPath(path);
  const idx = norm.lastIndexOf('/');
  return idx >= 0 ? norm.slice(0, idx) : '';
}

function getStem(path: string): string {
  const base = getBaseName(path);
  const dot = base.lastIndexOf('.');
  return dot >= 0 ? base.slice(0, dot) : base;
}

function getOriginalFileName(path: string): string {
  const norm = path.replace(/\\/g, '/');
  return norm.split('/').pop() || norm;
}

function getOriginalStem(path: string): string {
  const name = getOriginalFileName(path);
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(0, dot) : name;
}

/**
 * Natural alphanumeric comparator where "2" sorts before "10".
 */
export function compareNaturalStrings(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

/**
 * Parses numeric, coordinate, and Hong Kong CSDI sheet-code identifiers
 * from either a .zip filename or an extracted 3D file path.
 *
 * Examples:
 * - Tile_+250_+111.obj          -> coord (x: 250, y: 111)
 * - Tile_+254_+110_2.obj        -> coord (x: 254, y: 110, z: 2)
 * - Tile_-012_+034.obj          -> coord (x: -12, y: 34)
 * - Block_X838420_Y816910.obj   -> coord (x: 838420, y: 816910)
 * - 11-SE-2C.obj                -> sheet (11, SE, 2, C)
 * - 11-SE-6A-1_Deck.obj         -> sheet (11, SE, 6, A, 1)
 * - 11SE19C_NorthPoint.zip      -> sheet (11, SE, 19, C)
 * - Building_10.obj / _2.obj    -> numeric ([10] / [2])
 */
export function parseTileIdentifier(pathOrName: string): ParsedTileIdentifier {
  const stem = getOriginalStem(pathOrName).trim();
  const numericMatches = stem.match(/-?\d+(?:\.\d+)?/g) || [];
  const numericParts = numericMatches.map((n) => Number(n)).filter((n) => Number.isFinite(n));

  // 1. Explicit X / Y / Z coordinate format (e.g. X250_Y111, X838420_Y816910_Z10)
  const xyMatch = stem.match(
    /(?:^|[_\-\s])X([+-]?\d+(?:\.\d+)?)[_\-\s]+Y([+-]?\d+(?:\.\d+)?)(?:[_\-\s]+Z?([+-]?\d+(?:\.\d+)?))?/i,
  );
  if (xyMatch) {
    const x = Number(xyMatch[1]);
    const y = Number(xyMatch[2]);
    const z = xyMatch[3] !== undefined ? Number(xyMatch[3]) : undefined;
    const label =
      z !== undefined
        ? `X${x >= 0 ? '+' : ''}${x} Y${y >= 0 ? '+' : ''}${y} #${z}`
        : `X${x >= 0 ? '+' : ''}${x} Y${y >= 0 ? '+' : ''}${y}`;
    return {
      kind: 'coord',
      label,
      x,
      y,
      z,
      numericParts: z !== undefined ? [x, y, z] : [x, y],
      groupKey: `coord_${x}_${y}${z !== undefined ? `_${z}` : ''}`,
    };
  }

  // 2. Signed or Tile_ coordinate pairs (e.g. Tile_+250_+111, Tile_-12_+34_2, Tile_250_111)
  const tileCoordMatch = stem.match(
    /(?:tile|block|chunk|grid|cell)?[_\-\s]*([+-]\d+(?:\.\d+)?)[_\-\s]+([+-]\d+(?:\.\d+)?)(?:[_\-\s]+([+-]?\d+(?:\.\d+)?))?/i,
  );
  const plainTileCoordMatch = stem.match(
    /(?:^|[_\-\s])(?:tile|block|chunk|grid|cell)[_\-\s]+(\d+(?:\.\d+)?)[_\-\s]+(\d+(?:\.\d+)?)(?:[_\-\s]+(\d+(?:\.\d+)?))?/i,
  );
  const coordHit = tileCoordMatch || plainTileCoordMatch;
  if (coordHit) {
    const x = Number(coordHit[1]);
    const y = Number(coordHit[2]);
    const z = coordHit[3] !== undefined ? Number(coordHit[3]) : undefined;
    const fmt = (v: number) => `${v >= 0 ? '+' : ''}${v}`;
    const label = z !== undefined ? `(${fmt(x)}, ${fmt(y)}, ${z})` : `(${fmt(x)}, ${fmt(y)})`;
    return {
      kind: 'coord',
      label,
      x,
      y,
      z,
      numericParts: z !== undefined ? [x, y, z] : [x, y],
      groupKey: `coord_${x}_${y}${z !== undefined ? `_${z}` : ''}`,
    };
  }

  // 3. HK CSDI Sheet Codes (e.g. 11-SE-2C, 11-SE-6A-1, 11SE19C)
  const sheetMatch = stem.match(
    /(?:^|[^A-Za-z0-9])(\d{1,2})[-_]?([NS][EW])[-_]?(\d{1,2})([A-D])?(?:[-_](\d+))?(?:$|[^A-Za-z0-9])/i,
  );
  if (sheetMatch) {
    const sheetNum = Number(sheetMatch[1]);
    const sheetQuadrant = sheetMatch[2].toUpperCase();
    const sheetSubNum = Number(sheetMatch[3]);
    const sheetSubLetter = (sheetMatch[4] || '').toUpperCase();
    const sheetIndex = sheetMatch[5] !== undefined ? Number(sheetMatch[5]) : undefined;
    const label = `${sheetNum}-${sheetQuadrant}-${sheetSubNum}${sheetSubLetter}${
      sheetIndex !== undefined ? `-${sheetIndex}` : ''
    }`;
    return {
      kind: 'sheet',
      label,
      sheetNum,
      sheetQuadrant,
      sheetSubNum,
      sheetSubLetter,
      sheetIndex,
      numericParts:
        sheetIndex !== undefined ? [sheetNum, sheetSubNum, sheetIndex] : [sheetNum, sheetSubNum],
      groupKey: `sheet_${label.toLowerCase()}`,
    };
  }

  // 4. Generic numeric suffix / ID (e.g. Building_2, part-10, 003_mesh)
  if (numericParts.length > 0) {
    const lastNum = numericParts[numericParts.length - 1];
    return {
      kind: 'numeric',
      label: `#${lastNum}`,
      z: lastNum,
      numericParts,
      groupKey: stem.toLowerCase(),
    };
  }

  // 5. Pure alphabetic fallback
  return {
    kind: 'alpha',
    label: stem.slice(0, 14) || 'Tile',
    numericParts: [],
    groupKey: stem.toLowerCase(),
  };
}

const KIND_ORDER: Record<TileIdKind, number> = {
  coord: 0,
  sheet: 1,
  numeric: 2,
  alpha: 3,
};

function compareTileIds(a: TileGroup, b: TileGroup): number {
  const idA = a.parsedId;
  const idB = b.parsedId;

  if (idA.kind !== idB.kind) {
    return KIND_ORDER[idA.kind] - KIND_ORDER[idB.kind];
  }

  if (idA.kind === 'coord' && idB.kind === 'coord') {
    const dx = (idA.x ?? 0) - (idB.x ?? 0);
    if (dx !== 0) return dx;
    const dy = (idA.y ?? 0) - (idB.y ?? 0);
    if (dy !== 0) return dy;
    const dz = (idA.z ?? -Infinity) - (idB.z ?? -Infinity);
    if (dz !== 0 && Number.isFinite(dz)) return dz;
    if ((idA.z === undefined) !== (idB.z === undefined)) {
      return idA.z === undefined ? -1 : 1;
    }
    return compareNaturalStrings(a.objName, b.objName);
  }

  if (idA.kind === 'sheet' && idB.kind === 'sheet') {
    const ds = (idA.sheetNum ?? 0) - (idB.sheetNum ?? 0);
    if (ds !== 0) return ds;
    const dq = (idA.sheetQuadrant ?? '').localeCompare(idB.sheetQuadrant ?? '');
    if (dq !== 0) return dq;
    const dn = (idA.sheetSubNum ?? 0) - (idB.sheetSubNum ?? 0);
    if (dn !== 0) return dn;
    const dl = (idA.sheetSubLetter ?? '').localeCompare(idB.sheetSubLetter ?? '');
    if (dl !== 0) return dl;
    const di = (idA.sheetIndex ?? -1) - (idB.sheetIndex ?? -1);
    if (di !== 0) return di;
    return compareNaturalStrings(a.objName, b.objName);
  }

  if (idA.kind === 'numeric' && idB.kind === 'numeric') {
    const len = Math.max(idA.numericParts.length, idB.numericParts.length);
    for (let i = 0; i < len; i++) {
      const av = idA.numericParts[i];
      const bv = idB.numericParts[i];
      if (av === undefined) return -1;
      if (bv === undefined) return 1;
      if (av !== bv) return av - bv;
    }
    return compareNaturalStrings(a.objName, b.objName);
  }

  const folderCmp = compareNaturalStrings(a.folder || '', b.folder || '');
  if (folderCmp !== 0) return folderCmp;
  return compareNaturalStrings(a.objName, b.objName);
}

export function sortTileGroups(tiles: TileGroup[], mode: TileSortMode): TileGroup[] {
  const copy = [...tiles];
  switch (mode) {
    case 'id-asc':
      return copy.sort(compareTileIds);
    case 'id-desc':
      return copy.sort((a, b) => compareTileIds(b, a));
    case 'filename':
      return copy.sort(
        (a, b) =>
          compareNaturalStrings(a.folder || '', b.folder || '') ||
          compareNaturalStrings(a.objName, b.objName),
      );
    case 'size':
      return copy.sort(
        (a, b) =>
          b.totalSizeBytes - a.totalSizeBytes || compareNaturalStrings(a.objName, b.objName),
      );
  }
}

/**
 * Extracts mtllib and map_* texture filenames declared inside MTL/OBJ text
 * so companion assets are accurately grouped even if their names don't share the OBJ stem.
 */
export function extractReferencedTexturesFromMtl(mtlText: string): string[] {
  const refs: string[] = [];
  const mapDir = /^(?:map_ka|map_kd|map_ks|map_ke|map_ns|map_d|map_bump|bump|disp|decal|refl|norm)\s+(.+)$/i;
  for (const rawLine of mtlText.split(/\r?\n/)) {
    const line = rawLine.trim();
    const m = line.match(mapDir);
    if (!m || !m[1]) continue;
    const tokens = m[1].trim().split(/\s+/);
    let idx = 0;
    while (idx < tokens.length - 1) {
      const t = tokens[idx];
      if (t === '-s' || t === '-o' || t === '-t') idx += 4;
      else if (t === '-mm') idx += 3;
      else if (t.startsWith('-')) idx += 2;
      else break;
    }
    if (idx >= tokens.length) idx = tokens.length - 1;
    refs.push(normalizeZipPath(tokens.slice(idx).join(' ')));
  }
  return refs;
}

export interface CompanionHintMap {
  /** Map from OBJ entry path -> declared mtllib basename/path */
  objToMtlLib?: Map<string, string>;
  /** Map from MTL entry path -> declared texture normalized paths */
  mtlToTextures?: Map<string, string[]>;
}

/**
 * Groups .mtl and texture assets under each discovered .obj tile entry and returns
 * the archive's parsed identifier alongside unassigned assets.
 */
export function groupArchiveEntriesByTile(
  entries: ArchiveEntryMeta[],
  zipFilename: string,
  hints?: CompanionHintMap,
): GroupedArchiveResult {
  const archiveId = parseTileIdentifier(zipFilename);
  const validEntries = entries.filter(
    (e) => !e.path.endsWith('/') && !isJunkAssetPath(e.path),
  );

  const sizeLookup = new Map<string, number>();
  const objEntries: ArchiveEntryMeta[] = [];
  const mtlEntries: ArchiveEntryMeta[] = [];
  const texEntries: ArchiveEntryMeta[] = [];

  // Flat O(1) lookup maps keyed by lowercase path / basename / stem
  const mtlByPath = new Map<string, ArchiveEntryMeta>();
  const mtlByBase = new Map<string, ArchiveEntryMeta[]>();
  const mtlByStem = new Map<string, ArchiveEntryMeta[]>();
  const mtlByGroupKey = new Map<string, ArchiveEntryMeta[]>();
  const texByPath = new Map<string, ArchiveEntryMeta>();
  const texByBase = new Map<string, ArchiveEntryMeta[]>();
  const texByStem = new Map<string, ArchiveEntryMeta[]>();
  const texByGroupKey = new Map<string, ArchiveEntryMeta[]>();
  const texByFolder = new Map<string, ArchiveEntryMeta[]>();

  const pushBucket = <T,>(map: Map<string, T[]>, key: string, value: T) => {
    let bucket = map.get(key);
    if (!bucket) {
      bucket = [];
      map.set(key, bucket);
    }
    bucket.push(value);
  };

  for (let i = 0; i < validEntries.length; i++) {
    const entry = validEntries[i];
    sizeLookup.set(entry.path, entry.sizeBytes);
    const ext = getFileExtension(entry.path);
    if (ext === 'obj') {
      objEntries.push(entry);
    } else if (ext === 'mtl') {
      mtlEntries.push(entry);
      const norm = normalizeZipPath(entry.path);
      mtlByPath.set(norm, entry);
      pushBucket(mtlByBase, getBaseName(entry.path), entry);
      pushBucket(mtlByStem, getStem(entry.path), entry);
      const mId = parseTileIdentifier(entry.path);
      if (mId.kind !== 'alpha') pushBucket(mtlByGroupKey, mId.groupKey, entry);
    } else if (TEXTURE_EXTENSIONS.has(ext)) {
      texEntries.push(entry);
      const norm = normalizeZipPath(entry.path);
      texByPath.set(norm, entry);
      pushBucket(texByBase, getBaseName(entry.path), entry);
      pushBucket(texByStem, getStem(entry.path), entry);
      pushBucket(texByFolder, getDirectory(entry.path), entry);
      const tId = parseTileIdentifier(entry.path);
      if (tId.kind !== 'alpha') pushBucket(texByGroupKey, tId.groupKey, entry);
    }
  }

  const assignedMtls = new Set<string>();
  const assignedTexs = new Set<string>();
  const singleObj = objEntries.length === 1;

  const tiles: TileGroup[] = objEntries.map((objEntry) => {
    const objName = getOriginalFileName(objEntry.path);
    const objStem = getStem(objEntry.path);
    const objFolder = getDirectory(objEntry.path);
    const parsedId = parseTileIdentifier(objName);

    const matchedMtls: string[] = [];
    const matchedTexs: string[] = [];
    const seenMtl = new Set<string>();
    const seenTex = new Set<string>();

    const addMtl = (path: string) => {
      if (!seenMtl.has(path)) {
        seenMtl.add(path);
        matchedMtls.push(path);
        assignedMtls.add(path);
      }
    };
    const addTex = (path: string) => {
      if (!seenTex.has(path)) {
        seenTex.add(path);
        matchedTexs.push(path);
        assignedTexs.add(path);
      }
    };

    // 1. O(1) MTL match via hint (mtllib directive)
    const hintMtl = hints?.objToMtlLib?.get(objEntry.path);
    if (hintMtl) {
      const hintNorm = normalizeZipPath(hintMtl);
      const exact = mtlByPath.get(hintNorm);
      if (exact) {
        addMtl(exact.path);
      } else {
        const byBase = mtlByBase.get(getBaseName(hintNorm));
        if (byBase && byBase.length > 0) addMtl(byBase[0].path);
      }
    }

    // 2. O(1) MTL match via exact stem or matching tile ID
    const stemMtls = mtlByStem.get(objStem);
    if (stemMtls) {
      for (let i = 0; i < stemMtls.length; i++) addMtl(stemMtls[i].path);
    }
    if (parsedId.kind !== 'alpha') {
      const gkMtls = mtlByGroupKey.get(parsedId.groupKey);
      if (gkMtls) {
        for (let i = 0; i < gkMtls.length; i++) addMtl(gkMtls[i].path);
      }
    }
    if (singleObj) {
      for (let i = 0; i < mtlEntries.length; i++) {
        if (getDirectory(mtlEntries[i].path) === objFolder) addMtl(mtlEntries[i].path);
      }
    }

    // 3. O(1) texture match referenced directly by matched MTLs
    const missingTextureRefs: string[] = [];
    for (let mi = 0; mi < matchedMtls.length; mi++) {
      const mtlPath = matchedMtls[mi];
      const refs = hints?.mtlToTextures?.get(mtlPath);
      if (!refs) continue;
      for (let ri = 0; ri < refs.length; ri++) {
        const ref = refs[ri];
        const refBase = getBaseName(ref);
        const foundExact = texByPath.get(ref);
        const foundBase = !foundExact ? texByBase.get(refBase)?.[0] : undefined;
        const foundTex = foundExact || foundBase;
        if (foundTex) {
          addTex(foundTex.path);
        } else if (!missingTextureRefs.includes(ref)) {
          missingTextureRefs.push(ref);
        }
      }
    }

    // 4. Match textures by exact stem, groupKey, same-folder prefix, or single-OBJ archive
    if (singleObj) {
      for (let i = 0; i < texEntries.length; i++) addTex(texEntries[i].path);
    } else {
      const sTex = texByStem.get(objStem);
      if (sTex) for (let i = 0; i < sTex.length; i++) addTex(sTex[i].path);
      if (parsedId.kind !== 'alpha') {
        const gkTex = texByGroupKey.get(parsedId.groupKey);
        if (gkTex) {
          for (let i = 0; i < gkTex.length; i++) {
            const tFolder = getDirectory(gkTex[i].path);
            if (objFolder === '' || tFolder === objFolder || tFolder.startsWith(`${objFolder}/`)) {
              addTex(gkTex[i].path);
            }
          }
        }
      }
      const fTex = texByFolder.get(objFolder);
      if (fTex) {
        for (let i = 0; i < fTex.length; i++) {
          const tStem = getStem(fTex[i].path);
          if (
            tStem === objStem ||
            tStem.startsWith(`${objStem}_`) ||
            tStem.startsWith(`${objStem}-`) ||
            tStem.startsWith(`${objStem}.`)
          ) {
            addTex(fTex[i].path);
          }
        }
      }
    }

    matchedMtls.sort(compareNaturalStrings);
    matchedTexs.sort(compareNaturalStrings);

    const companions: TileCompanionAsset[] = [];
    for (let i = 0; i < matchedMtls.length; i++) {
      const p = matchedMtls[i];
      companions.push({
        path: p,
        name: getOriginalFileName(p),
        ext: getFileExtension(p).toUpperCase(),
        sizeBytes: sizeLookup.get(p) ?? 0,
        type: 'mtl',
      });
    }
    for (let i = 0; i < matchedTexs.length; i++) {
      const p = matchedTexs[i];
      companions.push({
        path: p,
        name: getOriginalFileName(p),
        ext: getFileExtension(p).toUpperCase(),
        sizeBytes: sizeLookup.get(p) ?? 0,
        type: 'texture',
      });
    }

    const companionBytes = companions.reduce((sum, c) => sum + c.sizeBytes, 0);

    return {
      id: normalizeZipPath(objEntry.path),
      objPath: objEntry.path,
      objName,
      objSizeBytes: objEntry.sizeBytes,
      parsedId,
      mtlPaths: matchedMtls,
      texturePaths: matchedTexs,
      companions,
      totalSizeBytes: objEntry.sizeBytes + companionBytes,
      folder: objFolder,
      declaredMtlLib: hintMtl,
      missingTextureRefs,
    };
  });

  const sortedTiles = sortTileGroups(tiles, 'id-asc');

  return {
    archiveId,
    tiles: sortedTiles,
    unassignedMtlPaths: mtlEntries.map((m) => m.path).filter((p) => !assignedMtls.has(p)),
    unassignedTexturePaths: texEntries.map((t) => t.path).filter((p) => !assignedTexs.has(p)),
  };
}

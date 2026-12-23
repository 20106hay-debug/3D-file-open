import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectDeviceProfile,
  resolveEffectiveLoadingMode,
  getThrottleConfig,
} from './deviceProfiler';
import {
  normalizeZipPath,
  discoverArchiveAssets,
  selectMatchingMtlPath,
  normalizeMtlTexturePaths,
  TextureUrlRegistry,
} from './mtlPathResolver';
import {
  computeAlignmentPlan,
  estimateMemoryBytes,
  formatBytes,
  formatTileDisplayName,
} from './sceneMath';
import { buildStandaloneSingleFileHtml } from './standaloneHtmlGenerator';
import { BlobWriter, TextReader, ZipWriter, configure as configureZipJsTest } from '@zip.js/zip.js';
import {
  ZipStageError,
  classifyRuntimeError,
  detectArchiveDiagnostics,
  formatErrorLogForCopy,
  isFilePermissionError,
} from './tileDiagnostics';
import {
  ZIP64_BOUNDARY_BYTES,
  disposeModelBundle,
  indexCsdiZipArchive,
  readImageHeaderDimensions,
  readLocalFileBytesWithFallback,
} from './zipSceneLoader';
import {
  compareNaturalStrings,
  extractReferencedTexturesFromMtl,
  groupArchiveEntriesByTile,
  parseTileIdentifier,
  sortTileGroups,
} from './tileGrouping';
import {
  filterFolderFiles,
  isJunkAssetPath,
  isSupportedAssetPath,
  parseShareLaunchParams,
} from './archiveSource';
import fs from 'node:fs';
import {
  TimeSliceYielder,
  buildFlatAssetMaps,
  countUniqueObjFolders,
  isLargeObjForQuickPreview,
  scanObjQuickStats,
  scanObjQuickStatsFromStream,
} from './fastPipeline';
import {
  extractMtllibFromBytes,
  parseAsciiFloat,
  parseObjFromUint8Array,
} from './objStreamingParser';
import {
  SESSION_SCHEMA_VERSION,
  SESSION_STORAGE_KEY,
  buildSourceMetaFromFile,
  buildSourceMetaFromFolder,
  buildTileBookmarks,
  clearPersistedSession,
  estimatePersistedBytes,
  loadPersistedSession,
  savePersistedSession,
  type StorageLike,
} from './sessionPersistence';

test('deviceProfiler classifies Low, Mid, High tiers accurately', () => {
  const low = detectDeviceProfile({
    deviceMemory: 2,
    hardwareConcurrency: 4,
    devicePixelRatio: 2,
    isMobile: true,
    isSoftwareGl: false,
  });
  assert.equal(low.tier, 'Low');

  const software = detectDeviceProfile({
    deviceMemory: 16,
    hardwareConcurrency: 16,
    devicePixelRatio: 2,
    isMobile: false,
    isSoftwareGl: true,
  });
  assert.equal(software.tier, 'Low');

  const high = detectDeviceProfile({
    deviceMemory: 8,
    hardwareConcurrency: 8,
    devicePixelRatio: 2,
    isMobile: false,
    isSoftwareGl: false,
  });
  assert.equal(high.tier, 'High');
});

test('resolveEffectiveLoadingMode respects manual overrides and drops down on low FPS', () => {
  assert.equal(resolveEffectiveLoadingMode('turbo', 'Low', 15), 'turbo');
  assert.equal(resolveEffectiveLoadingMode('auto', 'High', 18), 'power-save');
  assert.equal(resolveEffectiveLoadingMode('auto', 'High', 35), 'balanced');
  assert.equal(resolveEffectiveLoadingMode('auto', 'High', 60), 'turbo');
  assert.equal(resolveEffectiveLoadingMode('auto', 'Low', 60), 'power-save');
});

test('getThrottleConfig caps pixel ratio on low-end / software WebGL and configures batches', () => {
  const powerSave = getThrottleConfig('power-save', 3, false);
  assert.equal(powerSave.loadingPixelRatio, 1);
  assert.equal(powerSave.maxTextureSize, 512);
  assert.equal(powerSave.textureBatchSize, 1);

  const turboSw = getThrottleConfig('turbo', 3, true);
  assert.equal(turboSw.loadingPixelRatio, 1);
  assert.equal(turboSw.idlePixelRatio, 1);
});

test('mtlPathResolver normalizes Windows paths, discovers assets, and resolves case-insensitive Blob URLs', () => {
  assert.equal(normalizeZipPath('.\\Textures\\Sub/../Facade_01.JPG'), 'textures/facade_01.jpg');

  const assets = discoverArchiveAssets([
    '__MACOSX/._tile.obj',
    '11SE19C/Textures/Facade_A.JPG',
    '11SE19C/Textures/Roof.png',
    '11SE19C/Tile_11SE19C.MTL',
    '11SE19C/Tile_11SE19C.OBJ',
  ]);

  assert.equal(assets.objPath, '11SE19C/Tile_11SE19C.OBJ');
  assert.deepEqual(assets.mtlPaths, ['11SE19C/Tile_11SE19C.MTL']);
  assert.equal(assets.texturePaths.length, 2);

  const mtl = selectMatchingMtlPath(
    assets.objPath!,
    'mtllib Tile_11SE19C.mtl\nv 0 0 0',
    assets.mtlPaths,
  );
  assert.equal(mtl, '11SE19C/Tile_11SE19C.MTL');

  const rewritten = normalizeMtlTexturePaths(
    'newmtl M1\nmap_Kd Textures\\Facade_A.JPG\nbump -bm 0.5 ./Textures/Roof.png',
  );
  assert.equal(
    rewritten,
    'newmtl M1\nmap_Kd textures/facade_a.jpg\nbump -bm 0.5 textures/roof.png',
  );

  const registry = new TextureUrlRegistry();
  registry.register('11SE19C/Textures/Facade_A.JPG', 'blob:http://localhost/tex1');
  assert.equal(registry.resolve('textures/facade_a.jpg'), 'blob:http://localhost/tex1');
  assert.equal(registry.resolve('Facade_A.jpg?v=1'), 'blob:http://localhost/tex1');

  const revoked: string[] = [];
  registry.revokeAll((u) => revoked.push(u));
  assert.deepEqual(revoked, ['blob:http://localhost/tex1']);
});

test('computeAlignmentPlan centers HK1980 large coordinates and sets generous far plane', () => {
  const plan = computeAlignmentPlan(
    { x: 838340, y: 816850, z: 4 },
    { x: 838500, y: 816970, z: 102 },
  );

  assert.equal(plan.center.x, 838420);
  assert.equal(plan.center.y, 816910);
  assert.equal(plan.center.z, 53);
  assert.equal(plan.maxDimension, 160);
  assert.ok(plan.recommendedFar >= 100000);
  assert.ok(plan.recommendedCameraDistance > 200);
});

test('memory estimator and tile display formatter produce readable outputs', () => {
  const bytes = estimateMemoryBytes(10000, 5000, [{ width: 1024, height: 1024 }]);
  assert.ok(bytes > 5_000_000);
  assert.match(formatBytes(bytes), /MB$/);
  assert.equal(formatTileDisplayName('3D_Building_11SE19C_OBJ.zip'), '11SE19C');
  assert.equal(formatTileDisplayName('NorthPoint_KingsRd.zip'), 'NorthPoint_KingsRd');
});

test('standalone single-file HTML contains CDN loaders, throttling, and valid module script', () => {
  const html = buildStandaloneSingleFileHtml();
  assert.ok(html.startsWith('<!DOCTYPE html>'));
  assert.ok(html.includes('jszip@3.10.1'));
  assert.ok(html.includes('three@0.170.0'));
  assert.ok(html.includes('OrbitControls.js'));
  assert.ok(html.includes('MTLLoader.js'));
  assert.ok(html.includes('parseObjBlobInWorker'));
  assert.ok(html.includes('setURLModifier'));
  assert.ok(html.includes('navigator.deviceMemory'));
  assert.ok(html.includes('enqueueZipTask'));
  assert.ok(html.includes('disposeTabResources'));
});

test('parseTileIdentifier parses coordinate pairs, HK sheet codes, and numeric suffixes', () => {
  const c1 = parseTileIdentifier('Tile_+250_+111.obj');
  assert.equal(c1.kind, 'coord');
  assert.equal(c1.x, 250);
  assert.equal(c1.y, 111);

  const c2 = parseTileIdentifier('Tile_-12_+34_5.obj');
  assert.equal(c2.kind, 'coord');
  assert.equal(c2.x, -12);
  assert.equal(c2.y, 34);
  assert.equal(c2.z, 5);

  const s1 = parseTileIdentifier('11-SE-2C_Podium.obj');
  assert.equal(s1.kind, 'sheet');
  assert.equal(s1.sheetNum, 11);
  assert.equal(s1.sheetQuadrant, 'SE');
  assert.equal(s1.sheetSubNum, 2);
  assert.equal(s1.sheetSubLetter, 'C');

  const s2 = parseTileIdentifier('11-SE-6A-1_Deck.obj');
  assert.equal(s2.kind, 'sheet');
  assert.equal(s2.sheetIndex, 1);

  const n1 = parseTileIdentifier('Building_10.obj');
  assert.equal(n1.kind, 'numeric');
  assert.deepEqual(n1.numericParts, [10]);
  assert.ok(compareNaturalStrings('Building_2.obj', 'Building_10.obj') < 0);
});

test('groupArchiveEntriesByTile groups companion .mtl and textures under each .obj and sorts logically', () => {
  const entries = [
    { path: 'Tile_+254_+110/Tile_+254_+110.obj', sizeBytes: 4000 },
    { path: 'Tile_+254_+110/Tile_+254_+110.mtl', sizeBytes: 200 },
    { path: 'Tile_+254_+110/Tile_+254_+110_facade.jpg', sizeBytes: 12000 },
    { path: 'Tile_+250_+111/Tile_+250_+111.obj', sizeBytes: 1000 },
    { path: 'Tile_+250_+111/Tile_+250_+111.mtl', sizeBytes: 150 },
    { path: 'Tile_+250_+111/custom_wall.png', sizeBytes: 5000 },
    { path: 'Tile_+250_+108/Tile_+250_+108.obj', sizeBytes: 2500 },
    { path: 'Sheets/11-SE-10B.obj', sizeBytes: 3000 },
    { path: 'Sheets/11-SE-2C.obj', sizeBytes: 3500 },
    { path: 'Sheets/11-SE-6A-1.obj', sizeBytes: 3200 },
  ];

  const mtlToTextures = new Map<string, string[]>();
  mtlToTextures.set(
    'Tile_+250_+111/Tile_+250_+111.mtl',
    extractReferencedTexturesFromMtl('newmtl M\nmap_Kd custom_wall.png'),
  );

  const grouped = groupArchiveEntriesByTile(entries, 'HK_CSDI_11-SE-2C_Sample.zip', {
    mtlToTextures,
  });

  assert.equal(grouped.archiveId.label, '11-SE-2C');
  assert.equal(grouped.tiles.length, 6);

  // Default id-asc: coords sorted by X asc, Y asc; then sheets with 2C before 6A-1 before 10B
  assert.deepEqual(
    grouped.tiles.map((t) => t.objName),
    [
      'Tile_+250_+108.obj',
      'Tile_+250_+111.obj',
      'Tile_+254_+110.obj',
      '11-SE-2C.obj',
      '11-SE-6A-1.obj',
      '11-SE-10B.obj',
    ],
  );

  // Verify companion texture matched via MTL reference
  const t250_111 = grouped.tiles.find((t) => t.objName === 'Tile_+250_+111.obj')!;
  assert.equal(t250_111.mtlPaths.length, 1);
  assert.equal(t250_111.texturePaths[0], 'Tile_+250_+111/custom_wall.png');
  assert.equal(t250_111.totalSizeBytes, 6150);

  // Verify id-desc reverses order
  const desc = sortTileGroups(grouped.tiles, 'id-desc');
  assert.equal(desc[0].objName, '11-SE-10B.obj');
  assert.equal(desc[desc.length - 1].objName, 'Tile_+250_+108.obj');

  // Verify size sort places largest totalSizeBytes first
  const bySize = sortTileGroups(grouped.tiles, 'size');
  assert.equal(bySize[0].objName, 'Tile_+254_+110.obj');
  assert.equal(bySize[0].totalSizeBytes, 16200);

  // Verify natural filename sort
  const byName = sortTileGroups(grouped.tiles, 'filename');
  assert.equal(byName[0].objName, '11-SE-2C.obj');
  assert.equal(byName[1].objName, '11-SE-6A-1.obj');
  assert.equal(byName[2].objName, '11-SE-10B.obj');
});

test('tileDiagnostics detects missing MTL, missing textures, parse fallbacks, memory risk, and classifies runtime errors', () => {
  const entries = [
    { path: 'NoCoordMesh.obj', sizeBytes: 1200 },
    { path: 'Tile_+260_+120.obj', sizeBytes: 1500 },
    { path: 'Tile_+260_+120.mtl', sizeBytes: 120 },
  ];
  const objToMtlLib = new Map<string, string>([['NoCoordMesh.obj', 'missing_mat.mtl']]);
  const mtlToTextures = new Map<string, string[]>([
    ['Tile_+260_+120.mtl', ['missing_facade.png']],
  ]);
  const grouped = groupArchiveEntriesByTile(entries, 'BrokenSample.zip', {
    objToMtlLib,
    mtlToTextures,
  });

  const issues = detectArchiveDiagnostics(
    grouped,
    { objToMtlLib, mtlToTextures },
    { totalUncompressedBytes: 300 * 1024 * 1024, deviceMemoryGb: 4 },
  );

  const codes = new Set(issues.map((i) => i.code));
  assert.ok(codes.has('ID_PARSE_FALLBACK'));
  assert.ok(codes.has('MISSING_MTL'));
  assert.ok(codes.has('MISSING_TEXTURE'));
  assert.ok(codes.has('OUT_OF_MEMORY'));

  const corruptErr = classifyRuntimeError(
    new Error("Can't find end of central directory : is this a zip file ?"),
    'bad.zip',
    'unzip',
  );
  assert.equal(corruptErr.code, 'CORRUPT_ZIP');
  assert.equal(corruptErr.severity, 'error');

  const emptyErr = classifyRuntimeError(
    new Error('No .obj file found inside this ZIP archive.'),
    'empty.zip',
    'index',
  );
  assert.equal(emptyErr.code, 'EMPTY_ARCHIVE');

  const oomErr = classifyRuntimeError(
    new RangeError('Array buffer allocation failed'),
    'huge.obj',
    'tile-load',
  );
  assert.equal(oomErr.code, 'OUT_OF_MEMORY');

  const formatted = formatErrorLogForCopy([corruptErr, ...issues], 'BrokenSample.zip');
  assert.ok(formatted.includes('BrokenSample.zip'));
  assert.ok(formatted.includes('原因：'));
  assert.ok(formatted.includes('建議：'));
});

test('Android FILE_PERMISSION_LOST never misclassifies as CORRUPT_ZIP and fallback reader tries slice then FileReader', async () => {
  // 1. NotReadableError with Android Chrome exact wording
  const notReadable = new Error(
    'The requested file could not be read, typically due to permission problems that have occurred after a reference to a file was acquired.',
  );
  notReadable.name = 'NotReadableError';
  assert.equal(isFilePermissionError(notReadable), true);

  // Even if caller accidentally passes 'unzip', permission error MUST win
  const permIssue = classifyRuntimeError(notReadable, '11SE19C.zip', 'unzip');
  assert.equal(permIssue.code, 'FILE_PERMISSION_LOST');
  assert.ok(permIssue.reason.includes('Download'));
  assert.ok(permIssue.detail?.includes('NotReadableError'));
  assert.ok(permIssue.detail?.includes('permission problems that have occurred'));

  // 2. SecurityError
  const secErr = new Error('Access denied by browser sandbox');
  secErr.name = 'SecurityError';
  assert.equal(classifyRuntimeError(secErr, 'tile.zip', 'file-read').code, 'FILE_PERMISSION_LOST');

  // 3. Generic file-read failure must NOT become CORRUPT_ZIP
  const readStageErr = new ZipStageError('file-read', new Error('Transient stream error'), [
    'arrayBuffer() 失敗',
    'file.slice() 失敗',
    'FileReader 失敗',
  ]);
  const readIssue = classifyRuntimeError(readStageErr, 'tile.zip', 'unzip');
  assert.equal(readIssue.code, 'FILE_READ_ERROR');
  assert.ok(readIssue.detail?.includes('Error: Transient stream error'));

  // 4. Fallback: arrayBuffer fails -> chunked file.slice() succeeds
  const payload = new Uint8Array([80, 75, 3, 4, 10, 20]);
  const sliceOnlyFile = {
    name: 'slice.zip',
    size: payload.byteLength,
    arrayBuffer: async () => {
      throw Object.assign(new Error('arrayBuffer blocked'), { name: 'NotReadableError' });
    },
    slice: (start = 0, end = payload.byteLength) =>
      ({
        arrayBuffer: async () => payload.slice(start, end).buffer,
      }) as unknown as Blob,
  };
  const sliceBuf = await readLocalFileBytesWithFallback(sliceOnlyFile);
  assert.deepEqual(new Uint8Array(sliceBuf), payload);

  // 5. Fallback: arrayBuffer & slice fail -> FileReader succeeds
  const readerOnlyFile = {
    name: 'reader.zip',
    size: payload.byteLength,
    arrayBuffer: async () => {
      throw new Error('fail 1');
    },
    slice: () =>
      ({
        arrayBuffer: async () => {
          throw new Error('fail 2');
        },
      }) as unknown as Blob,
  };
  const readerBuf = await readLocalFileBytesWithFallback(
    readerOnlyFile,
    undefined,
    undefined,
    async () => payload.buffer.slice(0),
  );
  assert.deepEqual(new Uint8Array(readerBuf), payload);

  // 6. All 3 fail with NotReadableError -> throws ZipStageError('file-read') preserving original error.name/message
  const deadFile = {
    name: 'revoked.zip',
    size: 100,
    arrayBuffer: async () => {
      throw notReadable;
    },
    slice: () =>
      ({
        arrayBuffer: async () => {
          throw notReadable;
        },
      }) as unknown as Blob,
  };
  await assert.rejects(
    () =>
      readLocalFileBytesWithFallback(deadFile, undefined, undefined, async () => {
        throw notReadable;
      }),
    (err: unknown) => {
      const classified = classifyRuntimeError(err, 'revoked.zip', 'unzip');
      assert.equal(classified.code, 'FILE_PERMISSION_LOST');
      assert.ok(classified.detail?.includes('NotReadableError'));
      assert.ok(classified.detail?.includes('arrayBuffer() 失敗'));
      assert.ok(classified.detail?.includes('FileReader 失敗'));
      return true;
    },
  );

  // 7. Standalone HTML contains fallback + FILE_PERMISSION_LOST + folder + share launch logic
  const html = buildStandaloneSingleFileHtml();
  assert.ok(html.includes('FILE_PERMISSION_LOST'));
  assert.ok(html.includes('readLocalFileWithFallback'));
  assert.ok(html.includes('FileReader'));
  assert.ok(html.includes('file.slice'));
  assert.ok(html.includes('重新授權此資料夾／檔案'));
  assert.ok(html.includes('webkitdirectory'));
  assert.ok(html.includes('.trashed-'));
  assert.ok(html.includes('launchQueue'));
  assert.ok(html.includes('parseShareLaunchParams'));
  assert.ok(html.includes('handleFolderFilesForTab'));
  assert.ok(html.includes('handleZipUrlForTab'));
});

test('archiveSource filters Android/macOS junk files and parses safe share launch URLs', () => {
  assert.equal(isJunkAssetPath('11-SE-20A/.trashed-17000000-Tile.obj'), true);
  assert.equal(isJunkAssetPath('__MACOSX/._Tile_+250_+111.obj'), true);
  assert.equal(isJunkAssetPath('11-SE-20A/._Tile.mtl'), true);
  assert.equal(isJunkAssetPath('11-SE-20A/.DS_Store'), true);
  assert.equal(isJunkAssetPath('11-SE-20A/.thumbnails/preview.jpg'), true);
  assert.equal(isJunkAssetPath('11-SE-20A/thumbcache_96.png'), true);
  assert.equal(isJunkAssetPath('11-SE-20A/temp.obj.tmp'), true);
  assert.equal(isJunkAssetPath('11-SE-20A/11-SE-20A-1/Tile_+250_+111.obj'), false);

  assert.equal(isSupportedAssetPath('11-SE-20A/11-SE-20A-1/Tile.obj'), true);
  assert.equal(isSupportedAssetPath('11-SE-20A/11-SE-20A-1/Tile.mtl'), true);
  assert.equal(isSupportedAssetPath('11-SE-20A/11-SE-20A-1/tex.JPG'), true);
  assert.equal(isSupportedAssetPath('11-SE-20A/readme.txt'), false);
  assert.equal(isSupportedAssetPath('11-SE-20A/.trashed-123.obj'), false);

  const filtered = filterFolderFiles([
    { name: 'Tile_2.obj', webkitRelativePath: '11-SE-20A/11-SE-20A-2/Tile_2.obj' },
    { name: 'Tile_1.obj', webkitRelativePath: '11-SE-20A/11-SE-20A-1/Tile_1.obj' },
    { name: 'Tile_1.mtl', webkitRelativePath: '11-SE-20A/11-SE-20A-1/Tile_1.mtl' },
    { name: '.trashed-bad.obj', webkitRelativePath: '11-SE-20A/.trashed-bad.obj' },
    { name: '._Tile_1.obj', webkitRelativePath: '__MACOSX/11-SE-20A/._Tile_1.obj' },
    { name: '.DS_Store', webkitRelativePath: '11-SE-20A/.DS_Store' },
    { name: 'thumb.jpg', webkitRelativePath: '11-SE-20A/.thumbnails/thumb.jpg' },
    { name: 'notes.txt', webkitRelativePath: '11-SE-20A/notes.txt' },
  ]);
  assert.equal(filtered.rootFolderName, '11-SE-20A');
  assert.equal(filtered.valid.length, 3);
  assert.equal(filtered.skippedCount, 5);

  const relLaunch = parseShareLaunchParams('?share=1&url=/maps/11-SE-20A.zip&title=20A');
  assert.equal(relLaunch.fileUrl, '/maps/11-SE-20A.zip');
  assert.equal(relLaunch.title, '20A');
  assert.equal(relLaunch.sharedFlag, true);

  const httpsLaunch = parseShareLaunchParams('?zip=https%3A%2F%2Fexample.com%2Ftile.zip');
  assert.equal(httpsLaunch.fileUrl, 'https://example.com/tile.zip');

  assert.equal(parseShareLaunchParams('?url=javascript:alert(1)').fileUrl, null);
  assert.equal(parseShareLaunchParams('?url=data:application/zip;base64,AAAA').fileUrl, null);
});

test('fastPipeline provides O(1) flat asset maps, OBJ comment stripping, streaming v/f stats, and time-slice yielder', async () => {
  // 1. Flat lowercase asset Maps (O(1) lookup)
  const maps = buildFlatAssetMaps([
    { path: '11-SE-20A/11-SE-20A-1/Facade_A.JPG', sizeBytes: 1024 },
    { path: '11-SE-20A/11-SE-20A-1/Tile_1.MTL', sizeBytes: 128 },
  ]);
  assert.deepEqual(maps.baseNameMap.get('facade_a.jpg'), ['11-SE-20A/11-SE-20A-1/Facade_A.JPG']);
  assert.deepEqual(maps.stemMap.get('tile_1'), ['11-SE-20A/11-SE-20A-1/Tile_1.MTL']);
  assert.equal(
    maps.pathMap.get('11-se-20a/11-se-20a-1/facade_a.jpg'),
    '11-SE-20A/11-SE-20A-1/Facade_A.JPG',
  );

  // 2. OBJ comment, blank-line, and extra-whitespace stripping
  const rawObj = [
    '# Exported from CSDI',
    '',
    '  mtllib   Tile_1.mtl  # material file',
    'v   0.0\t\t0.0   0.0  ',
    '  # inline block comment',
    'v 1.0 0.0 0.0',
    'v 0.0 1.0 0.0',
    'vn 0 0 1',
    'vt 0.5 0.5',
    'f   1/1/1   2/1/1   3/1/1  # triangle',
    '',
  ].join('\n');
  const parsedStream = parseObjFromUint8Array(new TextEncoder().encode(rawObj), { chunkBytes: 64 });
  assert.equal(parsedStream.mtllib, 'Tile_1.mtl');
  assert.equal(parsedStream.totalVertices, 3);
  assert.equal(parsedStream.totalTriangles, 1);

  // 3. Synchronous quick stats
  const syncStats = scanObjQuickStats(rawObj);
  assert.equal(syncStats.vertexCount, 3);
  assert.equal(syncStats.normalCount, 1);
  assert.equal(syncStats.uvCount, 1);
  assert.equal(syncStats.faceCount, 1);
  assert.equal(syncStats.mtllib, 'Tile_1.mtl');

  // 4. Streaming quick stats across split UTF-8 line boundaries
  const encoder = new TextEncoder();
  const encoded = encoder.encode(rawObj);
  const mid = Math.floor(encoded.byteLength / 2);
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoded.subarray(0, mid));
      controller.enqueue(encoded.subarray(mid));
      controller.close();
    },
  });
  const streamStats = await scanObjQuickStatsFromStream(stream);
  assert.deepEqual(streamStats, syncStats);

  // 5. Large OBJ threshold & unique subfolder detection
  assert.equal(isLargeObjForQuickPreview(5 * 1024 * 1024), false);
  assert.equal(isLargeObjForQuickPreview(15 * 1024 * 1024), true);
  const groupedMulti = groupArchiveEntriesByTile(
    [
      { path: '11-SE-20A/11-SE-20A-1/Tile_1.obj', sizeBytes: 100 },
      { path: '11-SE-20A/11-SE-20A-2/Tile_2.obj', sizeBytes: 100 },
      { path: '11-SE-20A/11-SE-20A-2/Tile_3.obj', sizeBytes: 100 },
    ],
    '11-SE-20A.zip',
  );
  assert.equal(countUniqueObjFolders(groupedMulti.tiles), 2);

  // 6. Turbo yield budget skips redundant yields inside 16ms slice
  let fakeNow = 100;
  const yielder = new TimeSliceYielder(() => fakeNow);
  assert.equal(yielder.shouldYield(16), false);
  fakeNow = 110;
  assert.equal(yielder.shouldYield(16), false);
  fakeNow = 120;
  assert.equal(yielder.shouldYield(16), true);
  assert.equal(yielder.shouldYield(0), true);
  const didYieldWithinBudget = await yielder.maybeYield(100, 0);
  assert.equal(didYieldWithinBudget, false);

  // 7. readLocalFileBytesWithFallback prefers file.stream() before slice/arrayBuffer/FileReader
  const bytes = new Uint8Array([80, 75, 3, 4, 1, 2, 3]);
  let arrayBufferCalled = false;
  const streamFirstFile = {
    name: 'stream.zip',
    size: bytes.byteLength,
    stream: () =>
      new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(bytes.subarray(0, 3));
          c.enqueue(bytes.subarray(3));
          c.close();
        },
      }),
    arrayBuffer: async () => {
      arrayBufferCalled = true;
      return bytes.buffer;
    },
    slice: () => {
      throw new Error('slice should not be called');
    },
  };
  const readBuf = await readLocalFileBytesWithFallback(streamFirstFile);
  assert.deepEqual(new Uint8Array(readBuf), bytes);
  assert.equal(arrayBufferCalled, false);

  // 8. Standalone HTML includes all Turn 6 fast-pipeline markers
  const html = buildStandaloneSingleFileHtml();
  assert.ok(html.includes('readViaStream'));
  assert.ok(html.includes('indexEntriesInWorker'));
  assert.ok(html.includes('new Worker(blobUrl)'));
  assert.ok(html.includes('OBJ_WORKER_CODE'));
  assert.ok(html.includes('scanObjQuickStats'));
  assert.ok(html.includes('scanObjQuickStatsFromStream'));
  assert.ok(html.includes('countUniqueObjFolders'));
  assert.ok(html.includes('yieldBudgetMs'));
  assert.ok(html.includes('快速預覽'));
  assert.ok(html.includes('FILE_PERMISSION_LOST'));
  assert.ok(html.includes('.trashed-'));
});

test('sessionPersistence persists lightweight metadata only, enforces caps, handles QuotaExceededError & corrupt JSON, and PWA artifacts are complete', () => {
  const store = new Map<string, string>();
  const mockStorage: StorageLike = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => {
      store.set(k, v);
    },
    removeItem: (k) => {
      store.delete(k);
    },
  };

  // 1. Metadata builders (no large blobs)
  const fileMeta = buildSourceMetaFromFile({
    name: '11-SE-20A.zip',
    size: 42_000_000,
    lastModified: 1730000000000,
  });
  assert.equal(fileMeta.name, '11-SE-20A.zip');
  assert.equal(fileMeta.sizeBytes, 42_000_000);
  assert.equal(fileMeta.fileCount, 1);

  const folderMeta = buildSourceMetaFromFolder(
    [
      { name: 'Tile_1.obj', size: 1000, lastModified: 100, webkitRelativePath: '11-SE-20A/Tile_1.obj' },
      { name: 'Tile_2.obj', size: 2500, lastModified: 500, webkitRelativePath: '11-SE-20A/Tile_2.obj' },
    ],
    '11-SE-20A',
  );
  assert.equal(folderMeta.sizeBytes, 3500);
  assert.equal(folderMeta.lastModified, 500);
  assert.equal(folderMeta.fileCount, 2);

  // 2. Bookmarks generation + round-trip
  const grouped = groupArchiveEntriesByTile(
    Array.from({ length: 165 }, (_, i) => ({
      path: `11-SE-20A/Tile_${i + 1}.obj`,
      sizeBytes: 100 + i,
    })),
    '11-SE-20A.zip',
  );
  const bookmarks = buildTileBookmarks(grouped.tiles, [grouped.tiles[0].id]);
  assert.equal(bookmarks.length, 150);
  assert.equal(bookmarks[0].wasLoaded, true);
  assert.equal(bookmarks[1].wasLoaded, false);

  const saved = savePersistedSession(
    {
      schemaVersion: SESSION_SCHEMA_VERSION,
      savedAt: Date.now(),
      activeTabId: 'tab-2',
      modeSetting: 'power-save',
      ambientIntensity: 1.25,
      tabSeq: 3,
      tabs: [
        {
          id: 'tab-2',
          title: '11-SE-20A',
          fileName: '11-SE-20A.zip',
          sourceKind: 'zip',
          sourceMeta: fileMeta,
          lastStatus: 'ready',
          progress: 100,
          step: 'Ready',
          axisMode: 'y-up',
          wireframe: true,
          sortMode: 'size',
          archiveId: grouped.archiveId,
          camera: { position: [10, 20, 30], target: [1, 2, 3], near: 0.5, far: 50000 },
          loadedTileIds: [grouped.tiles[0].id],
          loadedTileNames: [grouped.tiles[0].objName],
          tileBookmarks: bookmarks,
          quickStatsByTileId: {},
          issues: Array.from({ length: 95 }, (_, idx) => ({
            id: `err-${idx}`,
            timestamp: idx,
            severity: 'warning' as const,
            code: 'MISSING_TEXTURE' as const,
            tileName: `Tile_${idx}.obj`,
            title: '缺少貼圖',
            reason: '測試',
            suggestion: '檢查',
          })),
          fatalIssue: null,
        },
      ],
    },
    mockStorage,
  );
  assert.equal(saved.ok, true);
  assert.ok(estimatePersistedBytes(mockStorage) > 0);

  const loaded = loadPersistedSession(mockStorage);
  assert.ok(loaded);
  assert.equal(loaded.activeTabId, 'tab-2');
  assert.equal(loaded.modeSetting, 'power-save');
  assert.equal(loaded.ambientIntensity, 1.25);
  assert.equal(loaded.tabs[0].axisMode, 'y-up');
  assert.equal(loaded.tabs[0].wireframe, true);
  assert.equal(loaded.tabs[0].sortMode, 'size');
  assert.deepEqual(loaded.tabs[0].camera?.position, [10, 20, 30]);
  assert.equal(loaded.tabs[0].issues.length, 80); // capped

  // 3. QuotaExceededError shrink fallback succeeds
  let attempts = 0;
  const tightStorage: StorageLike = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => {
      attempts++;
      if (attempts === 1) throw new Error('QuotaExceededError');
      store.set(k, v);
    },
    removeItem: (k) => store.delete(k),
  };
  const shrunk = savePersistedSession(loaded, tightStorage);
  assert.equal(shrunk.ok, true);
  assert.equal(shrunk.truncated, true);
  assert.equal(loadPersistedSession(tightStorage)?.tabs[0].tileBookmarks.length, 20);

  // 4. Corrupt JSON returns null cleanly
  store.set(SESSION_STORAGE_KEY, '{not-valid-json');
  assert.equal(loadPersistedSession(mockStorage), null);

  // 5. Clear removes key
  clearPersistedSession(mockStorage);
  assert.equal(estimatePersistedBytes(mockStorage), 0);

  // 6. PWA artifacts, subpath compatibility, safe SW HTML caching, ErrorBoundary & deploy workflow
  const swSrc = fs.readFileSync('public/sw.js', 'utf8');
  assert.ok(swSrc.includes("CACHE_VERSION = 'csdi-3d-v6'"));
  assert.ok(swSrc.includes('PRECACHE_URLS'));
  assert.ok(swSrc.includes('self.registration.scope'));
  assert.ok(swSrc.includes('isCacheableHtmlResponse'));
  assert.ok(swSrc.includes('getValidCachedHtml'));
  assert.ok(swSrc.includes("cache: 'no-store'"));
  assert.ok(swSrc.includes('isCacheableAssetResponse'));
  assert.ok(swSrc.includes("text.includes('/src/main.tsx')"));
  assert.ok(swSrc.includes('stripCacheBustKey'));
  assert.ok(swSrc.includes('FORCE_REFRESH'));
  assert.ok(swSrc.includes('GET_CACHE_STATUS'));
  assert.ok(swSrc.includes('CLEAR_CACHES'));
  assert.ok(swSrc.includes('csdi-3d-viewer.html'));

  const viteCfg = fs.readFileSync('vite.config.ts', 'utf8');
  assert.ok(viteCfg.includes('/3D-file-open/'));
  assert.ok(!viteCfg.includes('VITE_BASE_PATH'));

  const manifest = JSON.parse(fs.readFileSync('public/manifest.webmanifest', 'utf8'));
  assert.equal(manifest.id, './');
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');
  assert.ok(manifest.icons.some((i: { src: string; sizes: string }) => i.sizes === '192x192' && i.src.startsWith('./')));
  assert.ok(manifest.icons.some((i: { sizes: string; purpose?: string }) => i.sizes === '512x512' && i.purpose === 'any'));
  assert.ok(manifest.icons.some((i: { sizes: string; purpose?: string }) => i.sizes === '512x512' && i.purpose === 'maskable'));

  const mainTsx = fs.readFileSync('src/main.tsx', 'utf8');
  assert.ok(mainTsx.includes('AppErrorBoundary'));
  assert.ok(mainTsx.includes('unhandledrejection'));
  assert.ok(mainTsx.includes('forceClearAndReload'));
  assert.ok(mainTsx.includes("searchParams.set('_r'"));

  const pwaHook = fs.readFileSync('src/hooks/usePwaStatus.ts', 'utf8');
  assert.ok(pwaHook.includes("searchParams.set('_r'"));
  assert.ok(pwaHook.includes("updateViaCache: 'none'"));

  const workflow = fs.readFileSync('.github/workflows/deploy-pages.yml', 'utf8');
  assert.ok(workflow.includes('npm install --legacy-peer-deps'));
  assert.ok(workflow.includes('npm run verify:dist'));
  assert.ok(workflow.includes('upload-pages-artifact'));
  assert.ok(workflow.includes('path: dist'));
  assert.ok(workflow.includes('deploy-pages'));

  const verifyGate = fs.readFileSync('scripts/verify-dist.mjs', 'utf8');
  assert.ok(verifyGate.includes('/3D-file-open/assets/'));
  assert.ok(verifyGate.includes('src/main.tsx'));
  assert.ok(verifyGate.includes('public'));
  assert.ok(verifyGate.includes('dist/src/main.tsx') || verifyGate.includes("'src', 'main.tsx'"));

  const appTsx = fs.readFileSync('src/App.tsx', 'utf8');
  assert.ok(appTsx.includes('FILE_PICKER_UNAVAILABLE'));
  assert.ok(appTsx.includes('FILE_PICKER_DISABLED'));
  assert.ok(appTsx.includes('htmlFor={ZIP_INPUT_ID}'));
  assert.ok(appTsx.includes('htmlFor={FOLDER_INPUT_ID}'));
  assert.ok(!appTsx.includes('依平鋪'));

  const indexHtml = fs.readFileSync('index.html', 'utf8');
  assert.ok(indexHtml.includes('lang="zh-Hant-HK"'));
  assert.ok(indexHtml.includes('notranslate'));
  assert.ok(indexHtml.includes("searchParams.set('_r'"));

  const html = buildStandaloneSingleFileHtml();
  const diskStandaloneHtml = fs.readFileSync('public/csdi-3d-viewer.html', 'utf8');
  assert.equal(html, diskStandaloneHtml);
  assert.ok(html.includes('csdi_3d_viewer_session_v1'));
  assert.ok(html.includes('./sw.js'));
  assert.ok(html.includes("updateViaCache: 'none'"));
  assert.ok(html.includes('離線模式（已快取）'));
  assert.ok(html.includes('快取狀態'));
  assert.ok(html.includes('清除已存狀態'));
  assert.ok(html.includes('重新授權／掛載本機檔案'));
  assert.ok(html.includes('cdn-error-banner'));
  assert.ok(html.includes('for="zip-file-input"'));
  assert.ok(html.includes('for="folder-file-input"'));
  assert.ok(html.includes('FILE_PICKER_UNAVAILABLE'));
  assert.ok(html.includes('lang="zh-Hant-HK"'));
  assert.ok(html.includes('@zip.js/zip.js'));
  assert.ok(html.includes('BlobReader'));
  assert.ok(html.includes('ZipReader'));
  assert.ok(html.includes('ZIP64_UNSUPPORTED'));
  assert.ok(html.includes('ERR_EOCDR_NOT_FOUND'));
});

test('ZIP64 streaming loader reads Central Directory via slice() without whole-file arrayBuffer(), formats >2GB size, and distinguishes ZIP64 / EOCDR truncation / permission errors', async () => {
  configureZipJsTest({ useWebWorkers: false });

  // 1. GB formatting for 2.25 GiB archive
  const archive225Gb = Math.round(2.25 * 1024 * 1024 * 1024);
  assert.equal(formatBytes(archive225Gb), '2.25 GB');
  assert.ok(archive225Gb > ZIP64_BOUNDARY_BYTES);

  // 2. Error classification with 2.25GB ZIP64 context
  const ctx225 = { fileSizeBytes: archive225Gb, isZip64: true, engine: 'zip.js' as const };

  const jszipOverflow = classifyRuntimeError(
    new ZipStageError('unzip', new Error('Corrupted zip or bug: unexpected signature, asked index = -1873892089'), ['JSZip.loadAsync'], ctx225),
    '11-SE-20A.zip',
    'unzip',
    ctx225,
  );
  assert.equal(jszipOverflow.code, 'ZIP64_UNSUPPORTED');
  assert.ok(jszipOverflow.reason.includes('2.25 GB'));
  assert.ok(jszipOverflow.reason.includes('ZIP64'));

  const truncatedErr = classifyRuntimeError(
    new ZipStageError('unzip', new Error('ERR_EOCDR_NOT_FOUND: End of central directory not found'), ['zip.js BlobReader.getEntries'], ctx225),
    '11-SE-20A.zip',
    'unzip',
    ctx225,
  );
  assert.equal(truncatedErr.code, 'CORRUPT_ZIP');
  assert.ok(truncatedErr.title.includes('檔尾截斷'));
  assert.ok(truncatedErr.reason.includes('2.25 GB'));

  const permErr = classifyRuntimeError(
    new ZipStageError('file-read', new DOMException('Permission denied', 'NotReadableError'), ['file.slice() 權限檢查'], ctx225),
    '11-SE-20A.zip',
    'file-read',
    ctx225,
  );
  assert.equal(permErr.code, 'FILE_PERMISSION_LOST');
  assert.ok(permErr.reason.includes('2.25 GB'));

  // 3. Build a real >70KB ZIP64 archive via ZipWriter({ zip64: true }) so EOCDR scan uses slice() offsets and prove outer file.arrayBuffer() is NOT called
  const writer = new ZipWriter(new BlobWriter('application/zip'), { zip64: true, level: 0 });
  const paddingVerts = Array.from({ length: 6000 }, (_, i) => `v ${i} 0 0`).join('\n');
  await writer.add('11-SE-20A/11-SE-20A-1/Tile_1.obj', new TextReader(`v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n${paddingVerts}\n`));
  await writer.add('11-SE-20A/11-SE-20A-2/Tile_2.obj', new TextReader('v 0 0 1\nv 1 0 1\nv 0 1 1\nf 1 2 3\n'));
  await writer.add('__MACOSX/._Tile_1.obj', new TextReader('junk'));
  await writer.add('11-SE-20A/.trashed-1700000-Tile_2.obj', new TextReader('junk'));
  const realBlob = await writer.close();

  const streamingFile = new File([realBlob], '11-SE-20A.zip', { type: 'application/zip' });
  let wholeArrayBufferCalled = false;
  let sliceCalls = 0;
  const origSlice = streamingFile.slice.bind(streamingFile);
  streamingFile.slice = ((start?: number, end?: number, contentType?: string) => {
    sliceCalls += 1;
    return origSlice(start, end, contentType);
  }) as typeof streamingFile.slice;
  streamingFile.arrayBuffer = async () => {
    wholeArrayBufferCalled = true;
    throw new Error('Must not load whole archive into RAM via outer file.arrayBuffer()!');
  };

  const progressSteps: string[] = [];
  const bundle = await indexCsdiZipArchive(streamingFile, (p) => progressSteps.push(p.step));

  try {
    assert.equal(wholeArrayBufferCalled, false);
    assert.ok(sliceCalls >= 2);
    assert.equal(bundle.zipEngine, 'zip.js');
    assert.equal(bundle.isZip64, true);
    assert.equal(bundle.archiveBytes, realBlob.size);
    assert.equal(bundle.grouped.tiles.length, 2);
    assert.equal(bundle.skippedJunkCount, 2);
    assert.ok(progressSteps.some((s) => s.includes('Scanning Central Directory')));

    // Lazy per-tile read extracts only the requested tile's payload
    const obj1 = await bundle.source.readText(bundle.grouped.tiles[0].objPath);
    assert.ok(obj1.includes('v 0 0 0'));
    assert.ok(bundle.issues.some((i) => i.title.includes('ZIP64 串流按需索引')));
  } finally {
    disposeModelBundle(bundle);
  }
});

test('16. Empty guide card collapse/expand, bottom dock z-35, and picker responsiveness', async () => {
  const fs = await import('fs');
  const appTsx = fs.readFileSync('src/App.tsx', 'utf-8');
  const standaloneHtml = fs.readFileSync('public/csdi-3d-viewer.html', 'utf-8');

  // Verify App.tsx has collapse/expand guide card controls
  assert.ok(appTsx.includes('data-testid="collapse-guide-btn"'), 'App.tsx must have collapse-guide-btn');
  assert.ok(appTsx.includes('data-testid="expand-guide-btn"'), 'App.tsx must have expand-guide-btn');
  assert.ok(appTsx.includes('data-testid="collapsed-guide-bar"'), 'App.tsx must have collapsed-guide-bar');

  // Verify bottom dock is elevated to z-35 above overlays
  assert.ok(appTsx.includes('z-35 w-[min(860px,95vw)]'), 'App.tsx bottom dock must have z-35');

  // Verify file inputs do NOT have pointerEvents: 'none'
  assert.ok(!appTsx.includes("pointerEvents: 'none'"), 'App.tsx must not disable pointerEvents on file inputs');

  // Verify overlay container has pointer-events-none and card has pointer-events-auto
  assert.ok(appTsx.includes('pointer-events-none flex flex-col items-center justify-center p-4 pb-28 sm:pb-24'), 'App.tsx overlay container must be non-blocking');
  assert.ok(appTsx.includes('relative z-10 pointer-events-auto'), 'App.tsx guide card must have pointer-events-auto');

  // Verify standalone HTML parity
  assert.ok(standaloneHtml.includes('id="collapse-guide-btn"'), 'Standalone HTML must have collapse-guide-btn');
  assert.ok(standaloneHtml.includes('id="expand-guide-btn"'), 'Standalone HTML must have expand-guide-btn');
  assert.ok(standaloneHtml.includes('id="collapsed-guide-bar"'), 'Standalone HTML must have collapsed-guide-bar');
  assert.ok(standaloneHtml.includes('z-index: 35;'), 'Standalone HTML bottom dock must have z-index: 35');
  assert.ok(!standaloneHtml.includes('.sr-only-input {\n      position: fixed; top: 0; left: 0; width: 1px; height: 1px;\n      opacity: 0.001; pointer-events: none;'), 'Standalone HTML must not have pointer-events: none on sr-only-input');
});

test('17. Monotonic progress reporter clamps regressions, resets cleanly, and sub-steps are synced', async () => {
  const { createMonotonicProgressReporter } = await import('./zipSceneLoader');
  const seen: { percent: number; step: string }[] = [];
  const reporter = createMonotonicProgressReporter((u) => seen.push(u));

  reporter.report({ percent: 12, step: '[read] Reading' });
  reporter.report({ percent: 8, step: '[read] Retry fallback' });
  reporter.report({ percent: 68, step: '[decode] Textures decoded (113/113)' });
  reporter.report({ percent: 45, step: '[decode] Late callback' });
  reporter.report({ percent: 96, step: '[upload] Uploading GPU textures' });
  reporter.report({ percent: 120, step: '[merge] Overflow clamp' });

  assert.deepEqual(
    seen.map((s) => s.percent),
    [12, 12, 68, 68, 96, 100],
  );
  assert.equal(seen[1].step, '[read] Retry fallback');
  assert.equal(reporter.getHighest(), 100);

  // Explicit reset (Cancel/Reset) allows next session to restart from low percent
  reporter.reset();
  assert.equal(reporter.getHighest(), 0);
  reporter.report({ percent: 4, step: '[read] New session' });
  assert.equal(seen[seen.length - 1].percent, 4);

  const fs = await import('fs');
  const loaderSrc = fs.readFileSync('src/utils/zipSceneLoader.ts', 'utf-8');
  const standaloneHtml = fs.readFileSync('public/csdi-3d-viewer.html', 'utf-8');
  const drawerSrc = fs.readFileSync('src/components/TileDrawer.tsx', 'utf-8');
  const appSrc = fs.readFileSync('src/App.tsx', 'utf-8');

  for (const tag of ['[read]', '[decode]', '[parse]', '[mesh]', '[upload]', '[merge]', '[ready]']) {
    assert.ok(loaderSrc.includes(tag), `zipSceneLoader.ts must emit ${tag}`);
    assert.ok(standaloneHtml.includes(tag), `public/csdi-3d-viewer.html must emit ${tag}`);
  }
  assert.ok(standaloneHtml.includes('id="progress-cancel-btn"'), 'Standalone HTML must have Cancel button');
  assert.ok(standaloneHtml.includes('function setTabProgress('), 'Standalone HTML must have monotonic setTabProgress');
  assert.ok(drawerSrc.includes('data-testid="drawer-load-progress"'), 'TileDrawer must show batch/tile load progress banner');
  assert.ok(appSrc.includes('resetProgress: true'), 'App.tsx must pass explicit resetProgress on Cancel/new load');
});

test('18. MTL batched texture preload caps concurrency <= 2, caps size <= 2048px, skips timeouts, and syncs standalone HTML', async () => {
  const {
    MTL_TEXTURE_TIMEOUT_MS,
    SAFE_MAX_TEXTURE_PX,
    resolveSafeTextureMaxSize,
    resolveMtlUploadConcurrency,
    computeDownscaledDimensions,
    preloadMtlMaterialsBatched,
    raceWithTimeout,
  } = await import('./zipSceneLoader');
  const THREE = await import('three');
  const { MTLLoader } = await import('three/examples/jsm/loaders/MTLLoader.js');

  assert.equal(MTL_TEXTURE_TIMEOUT_MS, 8000);
  assert.equal(SAFE_MAX_TEXTURE_PX, 2048);

  // 1. Concurrency caps strictly at 1 (power-save) or <= 2 (balanced/turbo)
  assert.equal(resolveMtlUploadConcurrency({ mode: 'power-save', textureBatchSize: 1 }), 1);
  assert.equal(resolveMtlUploadConcurrency({ mode: 'power-save', textureBatchSize: 8 }), 1);
  assert.equal(resolveMtlUploadConcurrency({ mode: 'balanced', textureBatchSize: 3 }), 2);
  assert.equal(resolveMtlUploadConcurrency({ mode: 'turbo', textureBatchSize: 8 }), 2);

  // 2. Dimension ceiling strictly caps at <= 2048px (or lower mode cap)
  assert.equal(resolveSafeTextureMaxSize(4096), 2048);
  assert.equal(resolveSafeTextureMaxSize(1024), 1024);
  assert.equal(resolveSafeTextureMaxSize(512), 512);
  assert.deepEqual(computeDownscaledDimensions(4096, 2048, resolveSafeTextureMaxSize(4096)), {
    width: 2048,
    height: 1024,
    scaled: true,
  });
  assert.deepEqual(computeDownscaledDimensions(4096, 4096, resolveSafeTextureMaxSize(1024)), {
    width: 1024,
    height: 1024,
    scaled: true,
  });
  assert.deepEqual(computeDownscaledDimensions(1024, 512, 2048), {
    width: 1024,
    height: 512,
    scaled: false,
  });

  // 3. raceWithTimeout rejects cleanly when slow task exceeds timeoutMs
  await assert.rejects(
    () => raceWithTimeout(new Promise(() => {}), 30, 'hung_tile.jpg'),
    /timeout after 30ms: hung_tile\.jpg/i,
  );

  // 4. preloadMtlMaterialsBatched enforces concurrency <= 2, skips timeout cleanly, emits (i/total) · filename
  const mtlText = [
    'newmtl MatA',
    'Kd 0.8 0.8 0.8',
    'map_Kd tex_a.jpg',
    'newmtl MatB',
    'Kd 0.7 0.7 0.7',
    'map_Kd tex_hung.jpg',
    'newmtl MatC',
    'Kd 0.6 0.6 0.6',
    'map_Kd tex_c.jpg',
    'newmtl MatD',
    'Kd 0.5 0.5 0.5',
    'map_Kd tex_d.jpg',
  ].join('\n');

  const materials = new MTLLoader().parse(mtlText, '');
  const registry = new TextureUrlRegistry();
  const urlLabelMap = new Map<string, string>();
  for (const name of ['tex_a.jpg', 'tex_hung.jpg', 'tex_c.jpg', 'tex_d.jpg']) {
    const fakeBlobUrl = `blob:test/${name}`;
    registry.register(name, fakeBlobUrl);
    urlLabelMap.set(fakeBlobUrl, name);
  }

  let activeInFlight = 0;
  let peakInFlight = 0;
  const progressSteps: string[] = [];
  const tileIssues: import('./tileDiagnostics').TileDiagnosticIssue[] = [];

  const result = await preloadMtlMaterialsBatched({
    materials,
    registry,
    urlLabelMap,
    tileId: 'tile-290',
    tileName: 'Tile_+290_+092.obj',
    getThrottle: () => getThrottleConfig('turbo', 1, false),
    onProgress: (u) => progressSteps.push(u.step),
    tileIssues,
    timeoutMs: 40,
    loadTextureFn: async (url, maxSize, timeoutMs, displayName, signal) => {
      activeInFlight += 1;
      peakInFlight = Math.max(peakInFlight, activeInFlight);
      try {
        assert.ok(maxSize <= 2048, `Expected maxSize <= 2048, got ${maxSize}`);
        if (displayName === 'tex_hung.jpg') {
          await raceWithTimeout(new Promise(() => {}), timeoutMs, displayName, signal);
        }
        await new Promise((r) => setTimeout(r, 10));
        return new THREE.Texture();
      } finally {
        activeInFlight -= 1;
      }
    },
  });

  assert.equal(result.totalUnique, 4);
  assert.equal(result.loadedCount, 3);
  assert.equal(result.skippedCount, 1);
  assert.ok(peakInFlight <= 2, `Expected peak concurrency <= 2, got ${peakInFlight}`);
  assert.equal(tileIssues.length, 1);
  assert.equal(tileIssues[0].code, 'MISSING_TEXTURE');
  assert.ok(tileIssues[0].reason.includes('tex_hung.jpg'));
  assert.ok(progressSteps.some((s) => /\(1\/4\) · tex_/.test(s)), 'Progress must include (1/4) · filename');
  assert.ok(progressSteps.some((s) => /\(4\/4\) · tex_/.test(s)), 'Progress must include (4/4) · filename');
  // MatB's timed-out map_Kd was stripped so it renders cleanly with solid color
  const matB = materials.materials.MatB as import('three').MeshPhongMaterial | undefined;
  const matA = materials.materials.MatA as import('three').MeshPhongMaterial | undefined;
  assert.equal(matB?.map ?? null, null);
  assert.ok(matA?.map instanceof THREE.Texture);

  // 5. Static parity check: no synchronous preload() call left in app loader or standalone HTML
  const fs = await import('fs');
  const loaderSrc = fs.readFileSync('src/utils/zipSceneLoader.ts', 'utf-8');
  const standaloneHtml = fs.readFileSync('public/csdi-3d-viewer.html', 'utf-8');

  assert.ok(!/\bmaterials\.preload\(\)/.test(loaderSrc), 'zipSceneLoader.ts must not call synchronous materials.preload()');
  assert.ok(!/\bmats\.preload\(\)/.test(standaloneHtml), 'public/csdi-3d-viewer.html must not call synchronous mats.preload()');
  assert.ok(loaderSrc.includes('preloadMtlMaterialsBatched'), 'zipSceneLoader.ts must use preloadMtlMaterialsBatched');
  assert.ok(standaloneHtml.includes('preloadMtlMaterialsBatched'), 'public/csdi-3d-viewer.html must use preloadMtlMaterialsBatched');
  assert.ok(loaderSrc.includes('MTL_TEXTURE_TIMEOUT_MS = 8000'));
  assert.ok(standaloneHtml.includes('MTL_TEXTURE_TIMEOUT_MS = 8000'));
  assert.ok(loaderSrc.includes('SAFE_MAX_TEXTURE_PX = 2048'));
  assert.ok(standaloneHtml.includes('SAFE_MAX_TEXTURE_PX = 2048'));
});

test('19. Post-MTL handoff watchdog, rAF-stall fallback, cancel texture disposal at 74%+, and standalone parity', async () => {
  const {
    POST_MTL_STAGE_TIMEOUT_MS,
    createStageWatchdog,
    preloadMtlMaterialsBatched,
  } = await import('./zipSceneLoader');
  const THREE = await import('three');
  const { MTLLoader } = await import('three/examples/jsm/loaders/MTLLoader.js');

  assert.equal(POST_MTL_STAGE_TIMEOUT_MS, 15000);

  // 1. Stage watchdog fires on stall and cleans up on clear()
  const stalled: string[] = [];
  const wd = createStageWatchdog('building mesh', 30, (s) => stalled.push(s));
  await new Promise((r) => setTimeout(r, 55));
  wd.clear();
  assert.deepEqual(stalled, ['building mesh']);

  const notStalled: string[] = [];
  const wd2 = createStageWatchdog('preprocess', 60, (s) => notStalled.push(s));
  wd2.stage('mesh');
  wd2.clear();
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(notStalled.length, 0);

  // 2. TimeSliceYielder resolves even if requestAnimationFrame never fires (throttled mobile WebView)
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancelRaf = globalThis.cancelAnimationFrame;
  try {
    globalThis.requestAnimationFrame = () => 123; // Never invokes callback
    globalThis.cancelAnimationFrame = () => {};
    const y = new TimeSliceYielder();
    const t0 = Date.now();
    await y.maybeYield(0, 0);
    const dt = Date.now() - t0;
    assert.ok(dt < 250, `Expected maybeYield fallback to resolve quickly when rAF hangs, took ${dt}ms`);
  } finally {
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCancelRaf;
  }

  // 3. AbortSignal firing right after preload (during assigning-materials stage) disposes ALL created textures
  const mtlLines: string[] = [];
  const registry = new TextureUrlRegistry();
  const urlLabelMap = new Map<string, string>();
  for (let i = 1; i <= 20; i++) {
    mtlLines.push(`newmtl Mat_${i}`, 'Kd 0.8 0.8 0.8', `map_Kd tex_${i}.png`);
    const u = `blob:cancel-test/tex_${i}.png`;
    registry.register(`tex_${i}.png`, u);
    urlLabelMap.set(u, `tex_${i}.png`);
  }
  const materials = new MTLLoader().parse(mtlLines.join('\n'), '');
  const abortController = new AbortController();
  let disposedCount = 0;
  const steps: string[] = [];

  await assert.rejects(
    () =>
      preloadMtlMaterialsBatched({
        materials,
        registry,
        urlLabelMap,
        tileId: 'tile-290',
        tileName: 'Tile_+290_+092.obj',
        getThrottle: () => getThrottleConfig('turbo', 1, false),
        onProgress: (u) => {
          steps.push(u.step);
          if (u.step.includes('Assigning materials (0/20)')) {
            abortController.abort();
          }
        },
        tileIssues: [],
        signal: abortController.signal,
        loadTextureFn: async () => {
          const tex = new THREE.Texture();
          const origDispose = tex.dispose.bind(tex);
          tex.dispose = () => {
            disposedCount += 1;
            origDispose();
          };
          return tex;
        },
      }),
    (err: unknown) => (err as Error)?.name === 'AbortError',
  );

  assert.equal(disposedCount, 20, `Expected all 20 preloaded textures disposed on cancel at 74%+, got ${disposedCount}`);
  assert.ok(steps.some((s) => s.includes('Assigning materials (0/20)')));

  // 4. Static parity across main loader and standalone HTML
  const fs = await import('fs');
  const loaderSrc = fs.readFileSync('src/utils/zipSceneLoader.ts', 'utf-8');
  const standaloneHtml = fs.readFileSync('public/csdi-3d-viewer.html', 'utf-8');
  const fastSrc = fs.readFileSync('src/utils/fastPipeline.ts', 'utf-8');

  assert.ok(fastSrc.includes('waitNextFrameOrTimeout'));
  assert.ok(standaloneHtml.includes('function waitNextFrameOrTimeout('));
  for (const token of [
    'POST_MTL_STAGE_TIMEOUT_MS = 15000',
    'createStageWatchdog',
    'Assigning materials',
    'Streaming OBJ in Worker',
    'Building BufferGeometries',
    'Assigning materials & bounds',
    'Finalizing tile hierarchy & HK1980 bounds',
    'disposeMtlTextures',
  ]) {
    assert.ok(loaderSrc.includes(token), `zipSceneLoader.ts must include ${token}`);
    assert.ok(standaloneHtml.includes(token), `public/csdi-3d-viewer.html must include ${token}`);
  }
});

test('20. Material batching (8-12/yield), signature deduplication, lightweight 100+ texture mipmap policy, and First frame render parity', async () => {
  const {
    HEAVY_TILE_TEXTURE_THRESHOLD,
    resolveMaterialAssignBatchSize,
    resolveLightweightTexturePolicy,
    computeMaterialSignature,
    preloadMtlMaterialsBatched,
  } = await import('./zipSceneLoader');
  const THREE = await import('three');
  const { MTLLoader } = await import('three/examples/jsm/loaders/MTLLoader.js');

  assert.equal(HEAVY_TILE_TEXTURE_THRESHOLD, 100);

  // 1. Batch size strictly within 8-16
  assert.equal(resolveMaterialAssignBatchSize({ mode: 'power-save' }), 8);
  assert.equal(resolveMaterialAssignBatchSize({ mode: 'balanced' }), 12);
  assert.equal(resolveMaterialAssignBatchSize({ mode: 'turbo' }), 12);

  // 2. Lightweight texture/mipmap policy for power-save OR 100+ textures
  const heavyTurbo = resolveLightweightTexturePolicy({ textureCount: 113, mode: 'turbo', maxAnisotropy: 8 });
  assert.equal(heavyTurbo.lightweight, true);
  assert.equal(heavyTurbo.generateMipmaps, false);
  assert.equal(heavyTurbo.minFilter, THREE.LinearFilter);
  assert.equal(heavyTurbo.anisotropy, 1);

  const powerSaveSmall = resolveLightweightTexturePolicy({ textureCount: 4, mode: 'power-save', maxAnisotropy: 8 });
  assert.equal(powerSaveSmall.lightweight, true);
  assert.equal(powerSaveSmall.generateMipmaps, false);
  assert.equal(powerSaveSmall.anisotropy, 1);

  const normalTurbo = resolveLightweightTexturePolicy({ textureCount: 6, mode: 'turbo', maxAnisotropy: 8 });
  assert.equal(normalTurbo.lightweight, false);
  assert.equal(normalTurbo.generateMipmaps, true);
  assert.equal(normalTurbo.anisotropy, 4);

  // 3. Canonical material signature matches identical params + textures
  const sig1 = computeMaterialSignature({ kd: [0.8, 0.8, 0.8], ns: 30 }, { map_kd: 'blob:1/a.png' });
  const sig2 = computeMaterialSignature({ ns: 30, kd: [0.8, 0.8, 0.8] }, { map_kd: 'blob:1/a.png' });
  const sig3 = computeMaterialSignature({ kd: [0.8, 0.8, 0.8], ns: 30 }, { map_kd: 'blob:1/b.png' });
  assert.equal(sig1, sig2);
  assert.notEqual(sig1, sig3);

  // 4. Deduplication reuses identical Material instances and applies lightweight flags once per texture
  const mtlText = [
    'newmtl Mat_0', 'Kd 0.8 0.8 0.8', 'map_Kd shared.png',
    'newmtl Mat_1', 'Kd 0.8 0.8 0.8', 'map_Kd shared.png',
    'newmtl Mat_2', 'Kd 0.8 0.8 0.8', 'map_Kd unique.png',
  ].join('\n');
  const materials = new MTLLoader().parse(mtlText, '');
  const registry = new TextureUrlRegistry();
  const urlLabelMap = new Map<string, string>();
  registry.register('shared.png', 'blob:dedup/shared.png');
  registry.register('unique.png', 'blob:dedup/unique.png');
  urlLabelMap.set('blob:dedup/shared.png', 'shared.png');
  urlLabelMap.set('blob:dedup/unique.png', 'unique.png');

  const steps: string[] = [];
  const res = await preloadMtlMaterialsBatched({
    materials,
    registry,
    urlLabelMap,
    tileId: 'tile-290',
    tileName: 'Tile_+290_+092.obj',
    getThrottle: () => getThrottleConfig('power-save', 1, false),
    onProgress: (u) => steps.push(u.step),
    tileIssues: [],
    totalTextureCountHint: 113,
    maxAnisotropy: 8,
    loadTextureFn: async () => new THREE.Texture(),
  });

  assert.equal(res.createdMaterialCount, 2);
  assert.equal(res.reusedMaterialCount, 1);
  assert.equal(res.lightweightTextures, true);
  assert.strictEqual(materials.materials.Mat_0, materials.materials.Mat_1);
  assert.notStrictEqual(materials.materials.Mat_0, materials.materials.Mat_2);
  const sharedMap = (materials.materials.Mat_0 as import('three').MeshPhongMaterial).map!;
  assert.equal(sharedMap.generateMipmaps, false);
  assert.equal(sharedMap.anisotropy, 1);
  assert.ok(steps.some((s) => s.includes('1 shared')));
  assert.ok(steps.some((s) => s.includes('light-tex')));

  // 5. Static parity check across loader & standalone HTML
  const fs = await import('fs');
  const loaderSrc = fs.readFileSync('src/utils/zipSceneLoader.ts', 'utf-8');
  const standaloneHtml = fs.readFileSync('public/csdi-3d-viewer.html', 'utf-8');
  for (const token of [
    'HEAVY_TILE_TEXTURE_THRESHOLD = 100',
    'resolveMaterialAssignBatchSize',
    'resolveLightweightTexturePolicy',
    'computeMaterialSignature',
    'Finalizing / First frame render',
    'configuredTextures',
    'configuredMaterials',
  ]) {
    assert.ok(loaderSrc.includes(token), `zipSceneLoader.ts must include ${token}`);
    assert.ok(standaloneHtml.includes(token), `public/csdi-3d-viewer.html must include ${token}`);
  }
});

test('21. Hard per-material anti-deadlock: try/catch + timeout Lambert fallback, guaranteed 75% handoff, exact fn tracing, and O(N) chunked OBJ parse', async () => {
  const THREE = await import('three');
  const { MTLLoader } = await import('three/examples/jsm/loaders/MTLLoader.js');
  const {
    MATERIAL_ASSIGN_TIMEOUT_MS,
    preloadMtlMaterialsBatched,
    runMaterialCreateWithTimeout,
  } = await import('./zipSceneLoader');
  const { TextureUrlRegistry } = await import('./mtlPathResolver');
  const { getThrottleConfig } = await import('./deviceProfiler');

  assert.equal(MATERIAL_ASSIGN_TIMEOUT_MS, 3000);

  // 1. Direct timeout wrapper check
  await assert.rejects(
    () => runMaterialCreateWithTimeout(() => new Promise(() => {}), 30, 'material_112'),
    /timeout after 30ms.*material_112/i,
  );

  // 2. preloadMtlMaterialsBatched with a valid mat, a throwing mat, and a never-resolving material_112
  const mtlText = [
    'newmtl material_0',
    'Kd 0.7 0.7 0.7',
    'newmtl material_err',
    'Kd 0.6 0.6 0.6',
    'newmtl material_112',
    'Kd 0.5 0.5 0.5',
  ].join('\n');
  const materials = new MTLLoader().parse(mtlText, '');
  const registry = new TextureUrlRegistry();
  const issues: import('./tileDiagnostics').TileDiagnosticIssue[] = [];
  const updates: Array<{ percent: number; step: string }> = [];
  const stages: string[] = [];

  const res = await preloadMtlMaterialsBatched({
    materials,
    registry,
    urlLabelMap: new Map(),
    tileId: 'tile-290-deadlock',
    tileName: 'Tile_+290_+092.obj',
    getThrottle: () => getThrottleConfig('turbo', 4, true),
    onProgress: (u) => updates.push(u),
    onStage: (fnName) => stages.push(fnName),
    tileIssues: issues,
    materialTimeoutMs: 40,
    createMaterialFn: (matName) => {
      if (matName === 'material_err') throw new Error('Simulated GPU shader boom');
      if (matName === 'material_112') return new Promise(() => {}); // Never resolves!
      return materials.create(matName);
    },
  });

  assert.equal(res.createdMaterialCount, 1);
  assert.equal(res.fallbackMaterialCount, 2);
  assert.deepEqual(res.stalledMaterials, ['material_err', 'material_112']);
  assert.ok(materials.materials.material_err instanceof THREE.MeshLambertMaterial);
  assert.strictEqual(materials.materials.material_err, materials.materials.material_112);
  assert.equal(materials.materials.material_err.name, 'csdi_fallback_lambert');
  assert.equal(issues.length, 2);
  assert.ok(stages.includes('preloadMtlMaterialsBatched:createMaterial(material_112)'));
  assert.ok(stages.includes('preloadMtlMaterialsBatched:handoff'));
  const lastUpdate = updates[updates.length - 1];
  assert.equal(lastUpdate.percent, 78);
  assert.ok(lastUpdate.step.includes('handoff -> parseObjWorker'));
  assert.ok(lastUpdate.step.includes('2 fallback'));

  // 3. Linear O(N) byte-level chunked OBJ parser sanity check (10k vertices completes fast)
  const lines: string[] = [];
  for (let i = 0; i < 10000; i++) {
    lines.push(`v ${i} 1.25 3.5`);
  }
  lines.push('v 1 2 3 # trailing comment');
  const encodedLarge = new TextEncoder().encode(lines.join('\n'));
  const t0 = Date.now();
  const parsedLarge = parseObjFromUint8Array(encodedLarge, { chunkBytes: 64 * 1024 });
  const elapsedMs = Date.now() - t0;
  assert.ok(elapsedMs < 1500, `chunked OBJ parser should be linear and fast, took ${elapsedMs}ms`);
  assert.equal(parsedLarge.vertexPoolCount, 10001);

  // 4. Static parity check across loader & standalone HTML
  const fs = await import('fs');
  const loaderSrc = fs.readFileSync('src/utils/zipSceneLoader.ts', 'utf-8');
  const standaloneHtml = fs.readFileSync('public/csdi-3d-viewer.html', 'utf-8');
  for (const token of [
    'MATERIAL_ASSIGN_TIMEOUT_MS = 3000',
    'runMaterialCreateWithTimeout',
    'csdi_fallback_lambert',
    'preloadMtlMaterialsBatched:handoff',
    'handoff ->',
  ]) {
    assert.ok(loaderSrc.includes(token), `zipSceneLoader.ts must include ${token}`);
    assert.ok(standaloneHtml.includes(token), `public/csdi-3d-viewer.html must include ${token}`);
  }

  res.disposeTextures();
});

test('22. Preventive hardening: ZIP64 serial read queue + LRU cache, session texture cache, decode concurrency, GPU watermark, 150ms progress throttle, and Cancel z-45 clearance', async () => {
  const {
    BoundedLruCache,
    PROGRESS_THROTTLE_MS,
    clearSessionTextureCache,
    computeTabsToEvictForGpuLimit,
    createThrottledProgressReporter,
    createZipJsArchiveSource,
    getSessionTextureCache,
    getSessionTextureCacheStats,
    resolveDecodeConcurrency,
  } = await import('./zipSceneLoader');
  const { getThrottleConfig } = await import('./deviceProfiler');

  assert.equal(PROGRESS_THROTTLE_MS, 150);

  // 1. BoundedLruCache evicts oldest by count and byte ceiling, refreshes recency on get()
  const lru = new BoundedLruCache<string>(2, 10);
  lru.set('a', 'A', 4);
  lru.set('b', 'B', 4);
  assert.equal(lru.get('a'), 'A'); // refresh 'a' so 'b' is oldest
  lru.set('c', 'C', 4); // evicts 'b'
  assert.equal(lru.get('b'), undefined);
  assert.equal(lru.get('a'), 'A');
  assert.equal(lru.get('c'), 'C');
  lru.clear();
  assert.equal(lru.getStats().items, 0);

  // 2. createZipJsArchiveSource serializes concurrent reads (maxInFlight === 1) & reuses cached blobs
  let activeReads = 0;
  let maxActiveReads = 0;
  let readCalls = 0;
  const makeFakeEntry = (name: string) =>
    ({
      filename: name,
      directory: false,
      getData: async () => {
        readCalls += 1;
        activeReads += 1;
        maxActiveReads = Math.max(maxActiveReads, activeReads);
        await new Promise((r) => setTimeout(r, 15));
        activeReads -= 1;
        return new Blob([`payload:${name}`], { type: 'image/png' });
      },
    }) as unknown as import('@zip.js/zip.js').FileEntry;

  const entriesMap = new Map([
    ['t1.png', makeFakeEntry('t1.png')],
    ['t2.png', makeFakeEntry('t2.png')],
    ['t3.png', makeFakeEntry('t3.png')],
  ]);
  const src = createZipJsArchiveSource(
    entriesMap,
    [
      { path: 't1.png', sizeBytes: 12 },
      { path: 't2.png', sizeBytes: 12 },
      { path: 't3.png', sizeBytes: 12 },
    ],
    { fileSizeBytes: 36, isZip64: false, engine: 'zip.js' },
  );
  await Promise.all([
    src.readBlob('t1.png', 'image/png'),
    src.readBlob('t2.png', 'image/png'),
    src.readBlob('t3.png', 'image/png'),
    src.readBlob('t1.png', 'image/png'), // duplicate -> deduplicated by queue double-check/LRU
  ]);
  assert.equal(maxActiveReads, 1, 'ZIP64 reads must be serialized (max concurrency 1)');
  assert.equal(readCalls, 3, 'Duplicate readBlob on same entry must reuse LRU cache');
  src.clearCache?.();

  // 3. Session texture cache stores and clears cleanly
  clearSessionTextureCache();
  getSessionTextureCache().set('k1', { blob: new Blob(['x']), width: 64, height: 64 }, 1);
  assert.equal(getSessionTextureCacheStats().items, 1);
  clearSessionTextureCache();
  assert.equal(getSessionTextureCacheStats().items, 0);

  // 4. resolveDecodeConcurrency caps safely by mode & device memory
  assert.equal(resolveDecodeConcurrency(getThrottleConfig('power-save', 1, false), 8), 1);
  assert.equal(resolveDecodeConcurrency(getThrottleConfig('balanced', 1, false), 2), 1);
  assert.equal(resolveDecodeConcurrency(getThrottleConfig('balanced', 1, false), 8), 2);
  assert.equal(resolveDecodeConcurrency(getThrottleConfig('turbo', 2, false), 8), 3);
  assert.equal(resolveDecodeConcurrency(getThrottleConfig('turbo', 2, false), 4), 2);
  assert.equal(resolveDecodeConcurrency(getThrottleConfig('turbo', 2, false), 2), 1);

  // 5. Multi-tab GPU watermark evicts oldest inactive tabs, never active tab
  const evicted = computeTabsToEvictForGpuLimit(
    [
      { tabId: 'tab-old', lastActiveAt: 100, loadedTileCount: 2 },
      { tabId: 'tab-mid', lastActiveAt: 200, loadedTileCount: 1 },
      { tabId: 'tab-active', lastActiveAt: 300, loadedTileCount: 3 },
      { tabId: 'tab-empty', lastActiveAt: 50, loadedTileCount: 0 },
    ],
    'tab-active',
    2,
  );
  assert.deepEqual(evicted, ['tab-old']);

  // 6. Throttled progress reporter suppresses bursts & flushes stage milestones immediately
  const seen: Array<{ percent: number; step: string }> = [];
  const tRep = createThrottledProgressReporter((u) => seen.push(u), 150);
  tRep.report({ percent: 42, step: '[Tile] [decode] Texture (1/113)' });
  tRep.report({ percent: 43, step: '[Tile] [decode] Texture (2/113)' });
  tRep.report({ percent: 44, step: '[Tile] [decode] Texture (3/113)' });
  assert.equal(seen.length, 1, 'Rapid intermediate decode updates should be throttled');
  tRep.report({ percent: 72, step: '[Tile] [upload] Preloading MTL textures' }); // stage milestone
  assert.equal(seen.length, 2, 'Stage transition must flush immediately');
  tRep.report({ percent: 73, step: '[Tile] [upload] Texture (1/113)' });
  tRep.flush();
  assert.equal(seen.length, 3, 'flush() must emit pending trailing update');
  tRep.reset();

  // 7. Static checks for Cancel clearance & standalone parity
  const fs = await import('fs');
  const appSrc = fs.readFileSync('src/App.tsx', 'utf-8');
  const drawerSrc = fs.readFileSync('src/components/TileDrawer.tsx', 'utf-8');
  const standaloneHtml = fs.readFileSync('public/csdi-3d-viewer.html', 'utf-8');
  assert.ok(appSrc.includes('z-45'), 'App loading overlay must sit at z-45 above z-35 bottom dock');
  assert.ok(appSrc.includes('loading-cancel-btn'));
  assert.ok(appSrc.includes('clearSessionTextureCache'));
  assert.ok(appSrc.includes('enforceGpuTabWatermark'));
  assert.ok(drawerSrc.includes('pb-24 sm:pb-4'));
  assert.ok(standaloneHtml.includes('z-index: 45'));
  assert.ok(standaloneHtml.includes('clearSessionTexCache'));
  assert.ok(standaloneHtml.includes('resolveDecodeConcurrency'));
  assert.ok(standaloneHtml.includes('createThrottledReport'));
  assert.ok(standaloneHtml.includes("resizeQuality: 'medium'"));
});

test('23. Fast header-only image dimension parser, single-pass decode, opaque PNG->JPEG encode, and mobile Cancel safe padding', async () => {
  // PNG 1024x512
  const png = new Uint8Array(24);
  png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const pngView = new DataView(png.buffer);
  pngView.setUint32(16, 1024, false);
  pngView.setUint32(20, 512, false);
  assert.deepEqual(await readImageHeaderDimensions(new Blob([png], { type: 'image/png' })), {
    width: 1024,
    height: 512,
  });

  // GIF89a 640x480
  const gif = new Uint8Array(10);
  gif.set([0x47, 0x49, 0x46, 0x38, 0x39, 0x61], 0);
  const gifView = new DataView(gif.buffer);
  gifView.setUint16(6, 640, true);
  gifView.setUint16(8, 480, true);
  assert.deepEqual(await readImageHeaderDimensions(new Blob([gif], { type: 'image/gif' })), {
    width: 640,
    height: 480,
  });

  // JPEG SOF0 2048x1536 (after APP0 segment)
  const jpg = new Uint8Array([
    0xff, 0xd8, // SOI
    0xff, 0xe0, 0x00, 0x06, 0x4a, 0x46, 0x49, 0x46, // APP0 len=6
    0xff, 0xc0, 0x00, 0x0b, 0x08, // SOF0 len=11, precision=8
    0x06, 0x00, // height=1536
    0x08, 0x00, // width=2048
    0x03, 0x01, 0x11, 0x00,
  ]);
  assert.deepEqual(await readImageHeaderDimensions(new Blob([jpg], { type: 'image/jpeg' })), {
    width: 2048,
    height: 1536,
  });

  // WebP VP8X 3000x2000
  const webp = new Uint8Array(30);
  webp.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  webp.set([0x57, 0x45, 0x42, 0x50], 8); // WEBP
  webp.set([0x56, 0x50, 0x38, 0x58], 12); // VP8X
  const w1 = 3000 - 1;
  const h1 = 2000 - 1;
  webp[24] = w1 & 0xff;
  webp[25] = (w1 >> 8) & 0xff;
  webp[26] = (w1 >> 16) & 0xff;
  webp[27] = h1 & 0xff;
  webp[28] = (h1 >> 8) & 0xff;
  webp[29] = (h1 >> 16) & 0xff;
  assert.deepEqual(await readImageHeaderDimensions(new Blob([webp], { type: 'image/webp' })), {
    width: 3000,
    height: 2000,
  });

  // Invalid / truncated input falls back safely to null
  assert.equal(await readImageHeaderDimensions(new Blob([new Uint8Array([1, 2, 3])])), null);

  // Parity checks across React app & standalone HTML
  const loaderSrc = fs.readFileSync('src/utils/zipSceneLoader.ts', 'utf-8');
  const appSrc = fs.readFileSync('src/App.tsx', 'utf-8');
  const standaloneHtml = fs.readFileSync('public/csdi-3d-viewer.html', 'utf-8');
  assert.ok(loaderSrc.includes("premultiplyAlpha: 'none'"));
  assert.ok(loaderSrc.includes('hasAlphaChannelFast'));
  assert.ok(appSrc.includes('pb-[calc(11rem+env(safe-area-inset-bottom))]'));
  assert.ok(standaloneHtml.includes('readImgHeaderDims'));
  assert.ok(standaloneHtml.includes('hasAlphaFast'));
  assert.ok(standaloneHtml.includes('calc(140px + env(safe-area-inset-bottom, 0px))'));
});

test('24. Chunked Uint8Array OBJ streaming parser, Web Worker + Transferables, zero legacy preprocessObjText, and SW v6', () => {
  // 1. Byte-level ASCII float accuracy (HK1980 large coords, negatives, scientific notation)
  const enc = new TextEncoder();
  const samples = ['834210.4521', '-12.345', '+0.5', '1.25e-4', '3.5E+2', '0'];
  for (const s of samples) {
    const b = enc.encode(`  ${s}  `);
    const parsed = parseAsciiFloat(b, 0, b.byteLength);
    assert.ok(Math.abs(parsed.value - Number(s)) < 1e-6, `Mismatch for ${s}: got ${parsed.value}`);
  }

  // 2. mtllib header extraction directly from bytes
  const headerBytes = enc.encode('# comment\r\n  mtllib  Tile_+290_+092.mtl  # inline\r\nv 0 0 0\n');
  assert.equal(extractMtllibFromBytes(headerBytes), 'Tile_+290_+092.mtl');

  // 3. Multi-material, CRLF, comments, quads, negative indices, missing normals, split across tiny 64B chunks
  const complexObj = [
    '# HK CSDI synthetic test',
    'mtllib Tile_test.mtl',
    'v 0 0 0',
    'v 10 0 0',
    'v 10 10 0',
    'v 0 10 0',
    'vt 0 0',
    'vt 1 0',
    'vt 1 1',
    'vt 0 1',
    'usemtl mat_wall',
    'f 1/1 2/2 3/3 4/4 # quad -> 2 triangles',
    'usemtl mat_roof',
    'f -4/-4 -3/-3 -2/-2',
  ].join('\r\n');
  const progressEvents: number[] = [];
  const res = parseObjFromUint8Array(enc.encode(complexObj), {
    chunkBytes: 64,
    progressIntervalMs: 0,
    onProgress: (p) => progressEvents.push(p.bytesRead),
  });
  assert.equal(res.mtllib, 'Tile_test.mtl');
  assert.equal(res.meshes.length, 2);
  assert.equal(res.meshes[0].materialName, 'mat_wall');
  assert.equal(res.meshes[0].triangleCount, 2);
  assert.equal(res.meshes[0].vertexCount, 6);
  assert.ok(res.meshes[0].normals && res.meshes[0].normals.length === 18); // auto-computed flat normals
  assert.ok(res.meshes[0].uvs && res.meshes[0].uvs.length === 12);
  assert.equal(res.meshes[1].materialName, 'mat_roof');
  assert.equal(res.meshes[1].triangleCount, 1);
  assert.equal(res.totalTriangles, 3);
  assert.ok(progressEvents.length >= 2);
  // Every transferable ArrayBuffer must be strictly unique
  const uniqueBuffers = new Set(res.transferables);
  assert.equal(uniqueBuffers.size, res.transferables.length);
  assert.ok(res.transferables.length >= 6);

  // 4. Verify legacy whole-string preprocessObjText & OBJLoader are completely removed
  const fastSrc = fs.readFileSync('src/utils/fastPipeline.ts', 'utf-8');
  const loaderSrc = fs.readFileSync('src/utils/zipSceneLoader.ts', 'utf-8');
  const workerSrc = fs.readFileSync('src/workers/objParser.worker.ts', 'utf-8');
  const standaloneHtml = fs.readFileSync('public/csdi-3d-viewer.html', 'utf-8');
  const swSrc = fs.readFileSync('public/sw.js', 'utf-8');

  assert.ok(!fastSrc.includes('export function preprocessObjText'));
  assert.ok(!loaderSrc.includes('preprocessObjText('));
  assert.ok(!loaderSrc.includes('OBJLoader'));
  assert.ok(loaderSrc.includes('worker.terminate()'));
  assert.ok(loaderSrc.includes('objParser.worker.ts'));
  assert.ok(workerSrc.includes('ctx.postMessage(doneMsg, transferables)'));
  assert.ok(!standaloneHtml.includes('function preprocessObjText'));
  assert.ok(!standaloneHtml.includes('OBJLoader.js'));
  assert.ok(standaloneHtml.includes('OBJ_WORKER_CODE'));
  assert.ok(swSrc.includes("CACHE_VERSION = 'csdi-3d-v6'"));
});


import type { CompanionHintMap, GroupedArchiveResult } from './tileGrouping';
import { formatBytes } from './sceneMath';

export type IssueSeverity = 'error' | 'warning' | 'info';

export type IssueCode =
  | 'FILE_PERMISSION_LOST'
  | 'FILE_READ_ERROR'
  | 'FILE_PICKER_UNAVAILABLE'
  | 'FILE_PICKER_DISABLED'
  | 'FILE_PICKER_TRIGGER_FAILED'
  | 'FOLDER_PICKER_UNSUPPORTED'
  | 'ZIP64_UNSUPPORTED'
  | 'MISSING_MTL'
  | 'MISSING_TEXTURE'
  | 'ID_PARSE_FALLBACK'
  | 'UNMATCHED_ASSET'
  | 'CORRUPT_ZIP'
  | 'EMPTY_ARCHIVE'
  | 'TILE_LOAD_ERROR'
  | 'OUT_OF_MEMORY'
  | 'WEBGL_CONTEXT_LOST';

export interface TileDiagnosticIssue {
  id: string;
  timestamp: number;
  severity: IssueSeverity;
  code: IssueCode;
  tileId?: string;
  tileName: string;
  title: string;
  reason: string;
  suggestion: string;
  detail?: string;
}

let issueSeq = 1;

export function createDiagnosticIssue(
  params: Omit<TileDiagnosticIssue, 'id' | 'timestamp'>,
): TileDiagnosticIssue {
  return {
    id: `iss-${Date.now()}-${issueSeq++}`,
    timestamp: Date.now(),
    ...params,
  };
}

export interface ArchiveDiagnosticOptions {
  totalUncompressedBytes?: number;
  deviceMemoryGb?: number;
  isStreamingZip?: boolean;
  archiveFileBytes?: number;
  isZip64?: boolean;
}

/**
 * Inspects a grouped archive index to surface missing .mtl files, missing texture
 * references, unparseable tile IDs, unmatched orphan assets, and high memory risk.
 */
export function detectArchiveDiagnostics(
  grouped: GroupedArchiveResult,
  hints?: CompanionHintMap,
  options?: ArchiveDiagnosticOptions,
): TileDiagnosticIssue[] {
  const issues: TileDiagnosticIssue[] = [];
  const totalBytes = options?.totalUncompressedBytes ?? 0;
  const memGb = options?.deviceMemoryGb ?? 8;

  // Memory risk pre-check for mobile / large CSDI archives
  const highRiskThreshold = memGb <= 4 ? 120 * 1024 * 1024 : 250 * 1024 * 1024;
  if (totalBytes > highRiskThreshold) {
    const sizeLabel = formatBytes(totalBytes);
    issues.push(
      createDiagnosticIssue({
        severity: 'warning',
        code: 'OUT_OF_MEMORY',
        tileName: grouped.archiveId.label || 'ZIP Archive',
        title: options?.isStreamingZip ? '大型封存檔（已啟用按需串流防爆 RAM）' : '壓縮檔體積較大（記憶體風險）',
        reason: options?.isStreamingZip
          ? `封存檔解壓後總計約 ${sizeLabel}（約 ${memGb} GB RAM 裝置）。系統已只讀取目錄，僅串流解壓目前查看嘅 Tile。`
          : `解壓後總大小約 ${sizeLabel}，高於目前裝置（約 ${memGb} GB RAM）的建議門檻。`,
        suggestion:
          '建議保持「Power Save (Anti-Crash)」模式、逐個載入需要的 Tile，並喺唔需要時卸載舊 Tile 或按「Keep Current」。',
      }),
    );
  }

  for (const tile of grouped.tiles) {
    // 1. Unparseable ID / filename fallback warning
    if (tile.parsedId.kind === 'alpha') {
      issues.push(
        createDiagnosticIssue({
          severity: 'warning',
          code: 'ID_PARSE_FALLBACK',
          tileId: tile.id,
          tileName: tile.objName,
          title: '編號／座標解析失敗',
          reason: `未能從「${tile.objName}」識別座標（如 Tile_+250_+111）、圖幅編號（如 11-SE-2C）或數字尾碼，已改用字母自然排序。`,
          suggestion:
            '如欲自動按空間座標或順序排列，建議重新命名為 Tile_+X_+Y.obj 或包含圖幅編號／數字序號。',
        }),
      );
    }

    // 2. Missing companion .mtl warning
    const declaredMtl = tile.declaredMtlLib;
    const hasGlobalMtlFallback = grouped.unassignedMtlPaths.length > 0;
    if (declaredMtl && tile.mtlPaths.length === 0) {
      issues.push(
        createDiagnosticIssue({
          severity: 'warning',
          code: 'MISSING_MTL',
          tileId: tile.id,
          tileName: tile.objName,
          title: '找不到指定的 .mtl 材質檔',
          reason: `OBJ 標頭指定引用「${declaredMtl}」，但在 ZIP 內找不到對應檔案。模型將以預設灰白色顯示。`,
          suggestion: '請確認原壓縮檔包含同名的 .mtl 檔，且沒有在壓縮時遺漏或改名。',
          detail: `mtllib ${declaredMtl}`,
        }),
      );
    } else if (tile.mtlPaths.length === 0 && !hasGlobalMtlFallback) {
      issues.push(
        createDiagnosticIssue({
          severity: 'warning',
          code: 'MISSING_MTL',
          tileId: tile.id,
          tileName: tile.objName,
          title: '缺少 .mtl 材質檔',
          reason: `未能為「${tile.objName}」配對任何 .mtl 檔，貼圖與材質顏色將無法套用。`,
          suggestion:
            '請檢查 ZIP 內是否有對應的 .mtl 檔（建議與 .obj 同名，例如 Tile_+250_+111.mtl）。',
        }),
      );
    }

    // 3. Missing texture files declared inside companion .mtl
    if (tile.missingTextureRefs && tile.missingTextureRefs.length > 0) {
      const sampleList = tile.missingTextureRefs.slice(0, 5).join(', ');
      const extraCount =
        tile.missingTextureRefs.length > 5
          ? ` 等共 ${tile.missingTextureRefs.length} 個`
          : '';
      issues.push(
        createDiagnosticIssue({
          severity: 'warning',
          code: 'MISSING_TEXTURE',
          tileId: tile.id,
          tileName: tile.objName,
          title: '找不到貼圖檔案',
          reason: `材質檔引用的貼圖在 ZIP 內不存在：${sampleList}${extraCount}。`,
          suggestion:
            '請確認原 .jpg／.png 貼圖已一併解壓並保留喺 ZIP 內，且檔名與 .mtl 內記載一致（系統已忽略大小寫及子資料夾差異）。',
          detail: tile.missingTextureRefs.join('\n'),
        }),
      );
    } else if (hints?.mtlToTextures) {
      // Fallback double-check if hints supplied directly without precomputed missingTextureRefs
      for (const mtlPath of tile.mtlPaths) {
        const refs = hints.mtlToTextures.get(mtlPath) || [];
        if (refs.length > 0 && tile.texturePaths.length === 0 && grouped.unassignedTexturePaths.length === 0) {
          issues.push(
            createDiagnosticIssue({
              severity: 'warning',
              code: 'MISSING_TEXTURE',
              tileId: tile.id,
              tileName: tile.objName,
              title: '找不到貼圖檔案',
              reason: `材質檔「${mtlPath}」引用了 ${refs.length} 張貼圖，但在 ZIP 內找不到對應影像檔。`,
              suggestion: '請確認原 .jpg／.png 貼圖已包含於壓縮檔內，避免模型呈現純灰或純白。',
              detail: refs.join('\n'),
            }),
          );
        }
      }
    }
  }

  // 4. Orphan/unmatched companion assets inside multi-tile archives
  if (grouped.tiles.length > 1) {
    if (grouped.unassignedMtlPaths.length > 0) {
      issues.push(
        createDiagnosticIssue({
          severity: 'info',
          code: 'UNMATCHED_ASSET',
          tileName: grouped.archiveId.label || 'ZIP Archive',
          title: '有未能自動歸組的 .mtl 檔',
          reason: `發現 ${grouped.unassignedMtlPaths.length} 個 .mtl 檔未能精確對應至任何單一 .obj。`,
          suggestion: '如某個 Tile 缺少材質，將自動嘗試回退使用這些檔案；或可統一 .obj 與 .mtl 檔名。',
          detail: grouped.unassignedMtlPaths.slice(0, 8).join('\n'),
        }),
      );
    }
    if (grouped.unassignedTexturePaths.length > 0) {
      issues.push(
        createDiagnosticIssue({
          severity: 'info',
          code: 'UNMATCHED_ASSET',
          tileName: grouped.archiveId.label || 'ZIP Archive',
          title: '有未能自動歸組的貼圖檔',
          reason: `發現 ${grouped.unassignedTexturePaths.length} 個貼圖檔未能精確對應至任何 .obj 或 .mtl。`,
          suggestion: '請檢查貼圖檔名是否與所屬 Tile 編號或 .mtl 內路徑相符。',
          detail: grouped.unassignedTexturePaths.slice(0, 8).join('\n'),
        }),
      );
    }
  }

  return issues;
}

export type RuntimeErrorStage = 'file-read' | 'unzip' | 'index' | 'tile-load' | 'webgl';

export interface RuntimeArchiveContext {
  fileSizeBytes?: number;
  isZip64?: boolean;
  engine?: 'zip.js' | 'jszip' | 'folder' | 'url';
}

export class ZipStageError extends Error {
  readonly stage: RuntimeErrorStage;
  readonly originalName: string;
  readonly originalMessage: string;
  readonly attempts: string[];
  readonly archiveContext?: RuntimeArchiveContext;

  constructor(
    stage: RuntimeErrorStage,
    originalError: unknown,
    attempts: string[] = [],
    archiveContext?: RuntimeArchiveContext,
  ) {
    const oName = extractErrorName(originalError);
    const oMsg = extractErrorMessage(originalError);
    super(oMsg);
    this.name = oName || 'Error';
    this.stage = stage;
    this.originalName = oName;
    this.originalMessage = oMsg;
    this.attempts = attempts;
    this.archiveContext = archiveContext;
  }
}

export function extractErrorName(err: unknown): string {
  if (err && typeof err === 'object' && 'originalName' in err && typeof (err as ZipStageError).originalName === 'string') {
    return (err as ZipStageError).originalName;
  }
  if (err instanceof Error && err.name) return err.name;
  if (err && typeof err === 'object' && 'name' in err && typeof (err as { name: unknown }).name === 'string') {
    return (err as { name: string }).name;
  }
  return '';
}

export function extractErrorMessage(err: unknown): string {
  if (err && typeof err === 'object' && 'originalMessage' in err && typeof (err as ZipStageError).originalMessage === 'string') {
    return (err as ZipStageError).originalMessage;
  }
  if (err instanceof Error) return err.message || '';
  if (err && typeof err === 'object' && 'message' in err && typeof (err as { message: unknown }).message === 'string') {
    return (err as { message: string }).message;
  }
  return String(err || 'Unknown error');
}

export function isFilePermissionError(err: unknown): boolean {
  const errName = extractErrorName(err);
  const rawMessage = extractErrorMessage(err);
  if (errName === 'NotReadableError' || errName === 'SecurityError') {
    return true;
  }
  return /permission problems that have occurred after a reference to a file was acquired|NotReadableError|SecurityError|could not be read.*permission|permission denied/i.test(
    rawMessage,
  );
}

export function isZip64OrOffsetLimitError(rawMessage: string): boolean {
  return /asked index\s*=\s*-\d+|Zip64 is not supported|exceeds Number\.MAX_SAFE_INTEGER|ERR_UNSUPPORTED_UINT64|ERR_UNSUPPORTED_FORMAT|ERR_UNSUPPORTED_COMPRESSION|compression method not supported|deflate64|32-bit.*offset/i.test(
    rawMessage,
  );
}

export function isZipTruncatedError(rawMessage: string): boolean {
  return /end of central directory|end of zip64 central directory|central directory header not found|local file header not found|entry data out of bounds|unexpected end of file|can't find end of central|eocdr/i.test(
    rawMessage,
  );
}

export function isZipSignatureOrCorruptionError(rawMessage: string): boolean {
  return /end of central directory|end of zip64|central directory|local file header|out of bounds|bad crc|invalid crc32|crc|invalid zip|not a zip|bad zip|file format is not recognized|corrupted zip|corrupt|invalid signature|signature|invalid compressed data|compressed data|unexpected end of file|split zip file|encrypted central directory|file contains encrypted entry|can't find end of central/i.test(
    rawMessage,
  );
}

function formatArchiveContextSummary(ctx?: RuntimeArchiveContext): string {
  if (!ctx) return '';
  const parts: string[] = [];
  if (typeof ctx.fileSizeBytes === 'number' && ctx.fileSizeBytes > 0) {
    parts.push(`檔案大小：${formatBytes(ctx.fileSizeBytes)} (${ctx.fileSizeBytes.toLocaleString()} bytes)`);
  }
  if (typeof ctx.isZip64 === 'boolean') {
    parts.push(`ZIP64 狀態：${ctx.isZip64 ? '已啟用／超過 2GB' : '標準 32-bit ZIP'}`);
  } else if (typeof ctx.fileSizeBytes === 'number' && ctx.fileSizeBytes >= 0x80000000) {
    parts.push('ZIP64 狀態：檔案超過 2GB（需 ZIP64 64-bit 偏移量）');
  }
  if (ctx.engine) {
    parts.push(`讀取引擎：${ctx.engine}`);
  }
  return parts.join('｜');
}

export function formatOriginalErrorDetail(err: unknown, context?: RuntimeArchiveContext): string {
  const errName = extractErrorName(err) || 'Error';
  const rawMessage = extractErrorMessage(err) || 'Unknown error';
  const lines = [`${errName}: ${rawMessage}`];
  const mergedCtx: RuntimeArchiveContext | undefined =
    err && typeof err === 'object' && 'archiveContext' in err && (err as ZipStageError).archiveContext
      ? { ...(err as ZipStageError).archiveContext, ...context }
      : context;
  const ctxSummary = formatArchiveContextSummary(mergedCtx);
  if (ctxSummary) {
    lines.push(ctxSummary);
  }
  if (err && typeof err === 'object' && 'attempts' in err && Array.isArray((err as ZipStageError).attempts)) {
    const attempts = (err as ZipStageError).attempts;
    if (attempts.length > 0) {
      lines.push(`嘗試途徑：${attempts.join(' → ')}`);
    }
  }
  return lines.join('\n');
}

/**
 * Classifies runtime exceptions into structured, actionable diagnostics in Traditional Chinese.
 * Strictly prioritizes FILE_PERMISSION_LOST over ZIP64_UNSUPPORTED / CORRUPT_ZIP so Android
 * content:// permission revocation errors are never misreported as damaged archives.
 */
export function classifyRuntimeError(
  err: unknown,
  targetName: string,
  stage: RuntimeErrorStage,
  context?: RuntimeArchiveContext,
): TileDiagnosticIssue {
  const effectiveStage = err instanceof ZipStageError ? err.stage : stage;
  const mergedCtx: RuntimeArchiveContext | undefined =
    err instanceof ZipStageError && err.archiveContext
      ? { ...err.archiveContext, ...context }
      : context;
  const rawMessage = extractErrorMessage(err);
  const errName = extractErrorName(err);
  const detail = formatOriginalErrorDetail(err, mergedCtx);
  const sizeNote =
    mergedCtx?.fileSizeBytes && mergedCtx.fileSizeBytes > 0
      ? `（檔案大小：${formatBytes(mergedCtx.fileSizeBytes)}，ZIP64：${
          mergedCtx.isZip64 || mergedCtx.fileSizeBytes >= 0x80000000 ? '是' : '標準／未知'
        }）`
      : '';

  // 1. File permission / Android content:// access revocation MUST be checked FIRST
  if (isFilePermissionError(err)) {
    return createDiagnosticIssue({
      severity: 'error',
      code: 'FILE_PERMISSION_LOST',
      tileName: targetName,
      title: 'Android 檔案存取權限已失效',
      reason:
        `Android 檔案／資料夾存取權限已失效，請喺檔案選擇器切換至本機 Download 資料夾重新授權或揀選 .zip／資料夾（避免由『最近』或搜尋結果揀檔）${sizeNote}`,
      suggestion:
        '請按下方「重新授權此資料夾／檔案」，喺選擇器左側選單揀選本機儲存空間嘅「Download」／「下載」資料夾重新開啟，避免由「最近」、搜尋結果或雲端捷徑揀選。',
      detail,
    });
  }

  // 2. ZIP64 / legacy 32-bit offset overflow / unsupported compression method
  if (isZip64OrOffsetLimitError(rawMessage)) {
    return createDiagnosticIssue({
      severity: 'error',
      code: 'ZIP64_UNSUPPORTED',
      tileName: targetName,
      title: 'ZIP64／大型壓縮檔格式限制',
      reason: `偵測到大型 ZIP64 偏移量或非標準壓縮格式異常${sizeNote}（例如舊版 32-bit 引擎偏移量溢位 asked index 為負數，或壓縮檔採用不支援嘅演算法）。`,
      suggestion:
        '系統已預設採用支援 ZIP64 與 BigInt 64-bit 偏移量嘅 @zip.js/zip.js 串流引擎；如壓縮檔使用了 Deflate64／LZMA 或自訂加密，請改用標準 Deflate / Store ZIP64 重新壓縮後再試。',
      detail,
    });
  }

  // 3. Out of memory / allocation failure
  if (
    errName === 'RangeError' ||
    /out of memory|array buffer allocation|allocation failed|memory limit|cannot allocate/i.test(
      rawMessage,
    )
  ) {
    return createDiagnosticIssue({
      severity: 'error',
      code: 'OUT_OF_MEMORY',
      tileName: targetName,
      title: '記憶體不足（無法完成解壓或渲染）',
      reason: `處理「${targetName}」時瀏覽器記憶體耗盡，無法繼續分配緩衝區${sizeNote}。`,
      suggestion:
        '請切換至「Power Save (Anti-Crash)」模式、按「Keep Current」釋放其他分頁、卸載未查看的 Tile，或改用電腦瀏覽器開啟。',
      detail,
    });
  }

  // 4. WebGL context lost
  if (effectiveStage === 'webgl' || /context lost|webgl/i.test(rawMessage)) {
    return createDiagnosticIssue({
      severity: 'error',
      code: 'WEBGL_CONTEXT_LOST',
      tileName: targetName,
      title: 'WebGL 繪圖內容中斷（常見於記憶體過高）',
      reason: '裝置 GPU 驅動或瀏覽器已強制回收 3D 畫面內容。',
      suggestion:
        '請按「Release All」釋放資源，並切換至「Power Save」模式後重新載入較少 Tile。',
      detail,
    });
  }

  // 5. Empty archive (no .obj)
  if (/no \.obj file/i.test(rawMessage)) {
    return createDiagnosticIssue({
      severity: 'error',
      code: 'EMPTY_ARCHIVE',
      tileName: targetName,
      title: '找不到有效的 .obj 模型檔',
      reason: `「${targetName}」不含任何有效嘅 .obj 格式 3D 模型檔案${sizeNote}。`,
      suggestion:
        '請確認從 CSDI 門戶下載的是「OBJ」格式壓縮檔或已解壓的資料夾（非 GeoJSON、SHP、3D Tiles 或 FBX），且並非只有快取／垃圾檔。',
      detail,
    });
  }

  // 6. Local file read failure (NOT a ZIP extraction/corruption error)
  if (effectiveStage === 'file-read') {
    return createDiagnosticIssue({
      severity: 'error',
      code: 'FILE_READ_ERROR',
      tileName: targetName,
      title: '無法讀取本機檔案／資料夾（非壓縮檔損毀）',
      reason: `瀏覽器未能讀取「${targetName}」嘅位元組內容${sizeNote}（已先後嘗試串流／分塊及 FileReader）。`,
      suggestion:
        '請確認檔案或資料夾仍存在於本機「Download」資料夾且未有被其他 App 鎖定或同步中，再按「重新授權此資料夾／檔案」重試。',
      detail,
    });
  }

  // 7. Truncated tail vs CRC/signature corruption — ONLY in unzip stage
  if (effectiveStage === 'unzip' && isZipSignatureOrCorruptionError(rawMessage)) {
    const truncated = isZipTruncatedError(rawMessage);
    return createDiagnosticIssue({
      severity: 'error',
      code: 'CORRUPT_ZIP',
      tileName: targetName,
      title: truncated ? 'ZIP 檔尾截斷或中央目錄遺失' : 'ZIP 壓縮檔損毀或格式無效',
      reason: truncated
        ? `讀取 ZIP 中央目錄／檔尾（EOCDR / ZIP64 Locator）失敗${sizeNote}，「${targetName}」極可能下載未完成或檔尾被截斷。`
        : `進入 ZIP 解壓階段後發生 CRC／資料塊／簽名校驗錯誤${sizeNote}，「${targetName}」可能損毀或並非標準 .zip 格式。`,
      suggestion:
        '請核對下載後嘅檔案大小是否與 CSDI 來源一致；如檔案大小偏細或下載曾中斷，請重新下載完整 .zip 後再試。',
      detail,
    });
  }

  // 8. Generic single-tile / parsing error
  return createDiagnosticIssue({
    severity: 'error',
    code: 'TILE_LOAD_ERROR',
    tileName: targetName,
    title: 'Tile 解析或載入失敗',
    reason: `載入「${targetName}」的幾何資料或材質時發生異常${sizeNote}。`,
    suggestion:
      '請展開該 Tile 檢查是否缺少 .mtl 或貼圖；可嘗試重新載入該 Tile，或略過此 Tile 繼續瀏覽其他區域。',
    detail,
  });
}

export function formatErrorLogForCopy(
  issues: TileDiagnosticIssue[],
  archiveFileName: string | null,
): string {
  const header = `HK CSDI 3D Map Viewer — 錯誤與異常記錄${
    archiveFileName ? ` (${archiveFileName})` : ''
  }`;
  if (issues.length === 0) {
    return `${header}\n暫無錯誤或警告記錄。`;
  }
  const lines = [header, `共 ${issues.length} 項記錄：`, ''];
  for (const item of issues) {
    const time = new Date(item.timestamp).toLocaleTimeString('zh-HK', { hour12: false });
    const sev = item.severity === 'error' ? 'ERROR' : item.severity === 'warning' ? 'WARN' : 'INFO';
    lines.push(`[${time}] [${sev}] [${item.code}] ${item.tileName} — ${item.title}`);
    lines.push(`  原因：${item.reason}`);
    lines.push(`  建議：${item.suggestion}`);
    if (item.detail) {
      lines.push(`  詳情：${item.detail.replace(/\n/g, ' | ')}`);
    }
    lines.push('');
  }
  return lines.join('\n').trim();
}

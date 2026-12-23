import { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Crosshair,
  Download,
  Eye,
  FileCode2,
  Image as ImageIcon,
  Info,
  Layers,
  Trash2,
  X,
} from 'lucide-react';
import { isLargeObjForQuickPreview, type ObjQuickStats } from '../utils/fastPipeline';
import { formatBytes } from '../utils/sceneMath';
import {
  formatErrorLogForCopy,
  type IssueSeverity,
  type TileDiagnosticIssue,
} from '../utils/tileDiagnostics';
import type {
  ParsedTileIdentifier,
  TileGroup,
  TileSortMode,
} from '../utils/tileGrouping';

export type TileItemStatus = 'unloaded' | 'loading' | 'loaded' | 'error';
export type DrawerViewTab = 'tiles' | 'log';

interface TileDrawerProps {
  open: boolean;
  activeView: DrawerViewTab;
  onActiveViewChange: (view: DrawerViewTab) => void;
  onClose: () => void;
  archiveFileName: string | null;
  archiveId: ParsedTileIdentifier | null;
  archiveBytes?: number;
  isZip64?: boolean;
  tiles: TileGroup[];
  sortMode: TileSortMode;
  onSortModeChange: (mode: TileSortMode) => void;
  tileStatuses: Record<string, TileItemStatus>;
  quickStatsByTileId?: Record<string, ObjQuickStats>;
  previewingTileIds?: Record<string, boolean>;
  issues: TileDiagnosticIssue[];
  onClearIssues: () => void;
  onJumpToTile: (tile: TileGroup) => void;
  onLoadTile: (tile: TileGroup) => void;
  onQuickPreviewTile?: (tile: TileGroup) => void;
  onUnloadTile: (tile: TileGroup) => void;
  onLoadAll: () => void;
  onUnloadAll: () => void;
  loadProgress?: { percent: number; step: string } | null;
  onCancelLoad?: () => void;
}

const SORT_OPTIONS: { value: TileSortMode; label: string }[] = [
  { value: 'id-asc', label: '編號／座標升序' },
  { value: 'id-desc', label: '編號／座標降序' },
  { value: 'filename', label: '檔名' },
  { value: 'size', label: '檔案大小' },
];

type SeverityFilter = 'all' | IssueSeverity;

function formatTime(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString('zh-HK', { hour12: false });
  } catch {
    return '';
  }
}

export function TileDrawer({
  open,
  activeView,
  onActiveViewChange,
  onClose,
  archiveFileName,
  archiveId,
  archiveBytes,
  isZip64,
  tiles,
  sortMode,
  onSortModeChange,
  tileStatuses,
  quickStatsByTileId,
  previewingTileIds,
  issues,
  onClearIssues,
  onJumpToTile,
  onLoadTile,
  onQuickPreviewTile,
  onUnloadTile,
  onLoadAll,
  onUnloadAll,
  loadProgress,
  onCancelLoad,
}: TileDrawerProps) {
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>('all');
  const [copied, setCopied] = useState(false);

  const issuesByTileId = useMemo(() => {
    const map = new Map<string, TileDiagnosticIssue[]>();
    for (const issue of issues) {
      if (issue.tileId) {
        const list = map.get(issue.tileId) || [];
        list.push(issue);
        map.set(issue.tileId, list);
      } else {
        const matched = tiles.find((t) => t.objName === issue.tileName);
        if (matched) {
          const list = map.get(matched.id) || [];
          list.push(issue);
          map.set(matched.id, list);
        }
      }
    }
    return map;
  }, [issues, tiles]);

  const errorCount = useMemo(
    () => issues.filter((i) => i.severity === 'error').length,
    [issues],
  );
  const warningCount = useMemo(
    () => issues.filter((i) => i.severity === 'warning').length,
    [issues],
  );

  const filteredIssues = useMemo(() => {
    const base =
      severityFilter === 'all'
        ? issues
        : issues.filter((i) => i.severity === severityFilter);
    return [...base].reverse();
  }, [issues, severityFilter]);

  if (!open) return null;

  const loadedCount = tiles.filter((t) => tileStatuses[t.id] === 'loaded').length;
  const totalBytes = tiles.reduce((sum, t) => sum + t.totalSizeBytes, 0);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleCopyLog = async () => {
    const text = formatErrorLogForCopy(issues, archiveFileName);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback for restricted clipboard environments
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      } finally {
        document.body.removeChild(ta);
      }
    }
  };

  return (
    <aside
      aria-label="已排序 Tile 清單與錯誤記錄"
      data-testid="tile-drawer"
      className="absolute top-3 left-3 right-3 sm:left-auto sm:w-[360px] sm:bottom-24 max-h-[calc(100%-13.5rem)] sm:max-h-none z-30 flex flex-col rounded-xl border border-white/15 bg-slate-900 shadow-2xl overflow-hidden"
    >
      {/* Header */}
      <div className="px-3.5 pt-3 pb-2 border-b border-white/10 shrink-0 space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-100">
              <Layers className="w-4 h-4 text-sky-400 shrink-0" aria-hidden="true" />
              <span className="truncate">Tiles ({loadedCount}/{tiles.length})</span>
            </div>
            {archiveFileName && (
              <div className="mt-0.5 text-[11px] text-slate-400 font-mono-tabular truncate">
                {archiveId ? `${archiveId.label} · ` : ''}
                {archiveFileName}
                {(archiveBytes && archiveBytes > 0) || totalBytes > 0
                  ? ` · ${formatBytes(archiveBytes && archiveBytes > 0 ? archiveBytes : totalBytes)}`
                  : ''}
                {isZip64 ? ' · ZIP64' : ''}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉 Tile 抽屜"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Drawer Sub-tabs: Tile List / Error Log */}
        <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-slate-950/70 border border-white/10" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeView === 'tiles'}
            data-testid="drawer-tab-tiles"
            onClick={() => onActiveViewChange('tiles')}
            className={`min-h-[32px] px-2 rounded-md text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              activeView === 'tiles'
                ? 'bg-slate-800 text-slate-100'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Layers className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Tile 清單</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeView === 'log'}
            data-testid="drawer-tab-log"
            onClick={() => onActiveViewChange('log')}
            className={`min-h-[32px] px-2 rounded-md text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              activeView === 'log'
                ? 'bg-slate-800 text-slate-100'
                : errorCount > 0
                  ? 'text-red-300 hover:text-red-200'
                  : warningCount > 0
                    ? 'text-amber-300 hover:text-amber-200'
                    : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {errorCount > 0 ? (
              <AlertCircle className="w-3.5 h-3.5 text-red-400 shrink-0" aria-hidden="true" />
            ) : warningCount > 0 ? (
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
            ) : (
              <Info className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>錯誤記錄 ({issues.length})</span>
          </button>
        </div>
      </div>

      {activeView === 'tiles' ? (
        <>
          {/* Compact issue summary bar if warnings/errors exist */}
          {(errorCount > 0 || warningCount > 0) && (
            <button
              type="button"
              onClick={() => onActiveViewChange('log')}
              data-testid="drawer-issue-banner"
              className={`w-full px-3.5 py-2 border-b border-white/10 flex items-center justify-between gap-2 text-left text-[11px] font-medium cursor-pointer transition-colors shrink-0 ${
                errorCount > 0
                  ? 'bg-red-950/50 text-red-200 hover:bg-red-950/70'
                  : 'bg-amber-950/45 text-amber-200 hover:bg-amber-950/65'
              }`}
            >
              <span className="flex items-center gap-1.5 min-w-0 truncate">
                {errorCount > 0 ? (
                  <AlertCircle className="w-3.5 h-3.5 text-red-400 shrink-0" aria-hidden="true" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
                )}
                <span className="truncate">
                  偵測到異常：
                  {errorCount > 0 ? ` ${errorCount} 個錯誤` : ''}
                  {errorCount > 0 && warningCount > 0 ? '、' : ''}
                  {warningCount > 0 ? ` ${warningCount} 個警告` : ''}
                </span>
              </span>
              <span className="underline shrink-0">查看詳情</span>
            </button>
          )}

          {/* Sort Selector & Bulk Actions */}
          <div className="px-3.5 py-2.5 border-b border-white/10 bg-slate-950/50 space-y-2 shrink-0">
            <div className="flex items-center gap-2">
              <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
              <label htmlFor="tile-sort-select" className="text-xs text-slate-400 shrink-0">
                排序方式
              </label>
              <select
                id="tile-sort-select"
                data-testid="tile-sort-select"
                value={sortMode}
                onChange={(e) => onSortModeChange(e.target.value as TileSortMode)}
                className="flex-1 min-w-0 bg-slate-800 text-slate-100 border border-white/10 rounded-md px-2 py-1.5 text-xs min-h-[34px] cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400"
              >
                {SORT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onLoadAll}
                disabled={loadedCount === tiles.length || tiles.length === 0}
                className="flex-1 min-h-[34px] px-2.5 rounded-md border border-sky-500/40 bg-sky-500/15 hover:bg-sky-500/25 disabled:opacity-40 text-xs font-medium text-sky-200 cursor-pointer transition-colors"
              >
                全部載入
              </button>
              <button
                type="button"
                onClick={onUnloadAll}
                disabled={loadedCount === 0}
                className="flex-1 min-h-[34px] px-2.5 rounded-md border border-white/10 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs font-medium text-slate-200 cursor-pointer transition-colors"
              >
                全部卸載
              </button>
            </div>

            {loadProgress && (
              <div
                data-testid="drawer-load-progress"
                role="status"
                aria-live="polite"
                className="rounded-lg border border-sky-500/35 bg-sky-950/35 px-2.5 py-2 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2 text-[11px] font-mono-tabular">
                  <span className="text-sky-200 truncate" title={loadProgress.step}>
                    {loadProgress.step || 'Loading...'}
                  </span>
                  <span className="text-sky-300 font-semibold shrink-0">{loadProgress.percent}%</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-sky-400 transition-all duration-150"
                    style={{ width: `${loadProgress.percent}%` }}
                  />
                </div>
                {onCancelLoad && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={onCancelLoad}
                      data-testid="drawer-cancel-load-btn"
                      className="min-h-[32px] px-2.5 rounded border border-sky-400/35 bg-sky-900/40 hover:bg-sky-800/60 text-[11px] font-medium text-sky-100 cursor-pointer"
                    >
                      取消載入
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Scrollable Sorted Tile List */}
          <div className="flex-1 overflow-y-auto divide-y divide-white/5 pb-24 sm:pb-4" role="list" data-testid="tile-list">
            {tiles.map((tile, idx) => {
              const status = tileStatuses[tile.id] ?? 'unloaded';
              const isLoaded = status === 'loaded';
              const isLoading = status === 'loading';
              const isExpanded = !!expandedIds[tile.id];
              const isLargeObj = isLargeObjForQuickPreview(tile.objSizeBytes);
              const quickStats = quickStatsByTileId?.[tile.id];
              const isPreviewing = !!previewingTileIds?.[tile.id];
              const mtlCount = tile.mtlPaths.length;
              const texCount = tile.texturePaths.length;
              const tileIssues = issuesByTileId.get(tile.id) || [];
              const hasTileErr = tileIssues.some((i) => i.severity === 'error') || status === 'error';
              const hasTileWarn = tileIssues.some((i) => i.severity === 'warning');

              return (
                <div
                  key={tile.id}
                  role="listitem"
                  data-testid={`tile-row-${idx}`}
                  data-tile-name={tile.objName}
                  data-tile-status={status}
                  className="px-3.5 py-2.5 hover:bg-white/[0.03] transition-colors"
                >
                  <div className="flex items-start gap-2">
                    <button
                      type="button"
                      onClick={() => toggleExpand(tile.id)}
                      aria-label={`${isExpanded ? '收合' : '展開'} ${tile.objName} 附屬檔案與異常`}
                      aria-expanded={isExpanded}
                      className="mt-0.5 min-h-[28px] min-w-[24px] flex items-center justify-center rounded text-slate-400 hover:text-slate-100 hover:bg-white/10 cursor-pointer shrink-0"
                    >
                      {isExpanded ? (
                        <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                    </button>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 text-xs font-mono-tabular">
                        <span className="text-slate-500">#{idx + 1}</span>
                        <span className="text-sky-300 font-medium truncate">{tile.parsedId.label}</span>
                        <span aria-hidden="true" className="text-slate-600">·</span>
                        <span
                          className={
                            status === 'error'
                              ? 'text-red-300'
                              : isLoaded
                                ? 'text-emerald-300'
                                : 'text-slate-400'
                          }
                        >
                          {isLoading
                            ? '載入中'
                            : isLoaded
                              ? '已載入'
                              : status === 'error'
                                ? '失敗'
                                : '未載入'}
                        </span>
                        {hasTileErr && (
                          <AlertCircle
                            className="w-3.5 h-3.5 text-red-400 shrink-0"
                            aria-label="此 Tile 有錯誤"
                          />
                        )}
                        {!hasTileErr && hasTileWarn && (
                          <AlertTriangle
                            className="w-3.5 h-3.5 text-amber-400 shrink-0"
                            aria-label="此 Tile 有警告"
                          />
                        )}
                      </div>

                      <div className="mt-0.5 text-xs font-medium text-slate-100 truncate" title={tile.objPath}>
                        {tile.objName}
                      </div>

                      <div className="mt-0.5 text-[11px] text-slate-400 font-mono-tabular">
                        {formatBytes(tile.totalSizeBytes)}
                        {mtlCount > 0 ? ` · ${mtlCount} MTL` : ' · 缺 MTL'}
                        {texCount > 0 ? ` · ${texCount} 貼圖` : ''}
                        {tile.missingTextureRefs && tile.missingTextureRefs.length > 0
                          ? ` · 缺 ${tile.missingTextureRefs.length} 貼圖`
                          : ''}
                      </div>

                      {quickStats && (
                        <div
                          data-testid={`tile-preview-stats-${idx}`}
                          className="mt-0.5 text-[11px] font-mono-tabular text-emerald-300/90"
                        >
                          預覽：v {quickStats.vertexCount.toLocaleString()} · f {quickStats.faceCount.toLocaleString()}
                        </div>
                      )}
                      {!isLoaded && !quickStats && isLargeObj && (
                        <div className="mt-0.5 text-[11px] text-amber-300/90">
                          大型檔案 · 可快速預覽（只讀 v/f）
                        </div>
                      )}
                      {isPreviewing && (
                        <div className="mt-0.5 text-[11px] text-sky-300">
                          快速預覽統計中…
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {!isLoaded && onQuickPreviewTile && (
                        <button
                          type="button"
                          onClick={() => onQuickPreviewTile(tile)}
                          disabled={isLoading || isPreviewing}
                          data-testid={`quick-preview-btn-${idx}`}
                          aria-label={`快速預覽 ${tile.objName}`}
                          title="快速預覽（只讀 v/f 頂點面數）"
                          className={`min-h-[34px] min-w-[34px] flex items-center justify-center rounded-md border disabled:opacity-40 cursor-pointer ${
                            isLargeObj
                              ? 'border-amber-500/45 bg-amber-950/40 hover:bg-amber-950/60 text-amber-200'
                              : 'border-white/10 bg-slate-800 hover:bg-slate-700 text-slate-200'
                          }`}
                        >
                          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onJumpToTile(tile)}
                        disabled={isLoading}
                        aria-label={`跳轉至 ${tile.objName}`}
                        title="跳轉視角"
                        className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-md border border-white/10 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 cursor-pointer"
                      >
                        <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      {isLoaded ? (
                        <button
                          type="button"
                          onClick={() => onUnloadTile(tile)}
                          aria-label={`卸載 ${tile.objName}`}
                          title="卸載並釋放記憶體"
                          className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-md border border-red-500/30 bg-red-950/30 hover:bg-red-950/50 text-red-200 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onLoadTile(tile)}
                          disabled={isLoading}
                          aria-label={`載入 ${tile.objName}`}
                          title={status === 'error' ? '重試載入' : '完整載入 Tile'}
                          className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-md border border-sky-500/40 bg-sky-500/20 hover:bg-sky-500/30 disabled:opacity-40 text-sky-200 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Companion .mtl / .jpg / .png Group List & Tile Diagnostics */}
                  {isExpanded && (
                    <div className="mt-2 ml-7 pl-2.5 border-l border-white/10 space-y-2">
                      <div className="space-y-1">
                        {tile.companions.length === 0 ? (
                          <div className="text-[11px] text-slate-500">未找到對應的 .mtl 或貼圖檔案</div>
                        ) : (
                          tile.companions.map((comp) => (
                            <div
                              key={comp.path}
                              className="flex items-center justify-between gap-2 text-[11px] text-slate-300 font-mono-tabular"
                            >
                              <div className="flex items-center gap-1.5 min-w-0">
                                {comp.type === 'mtl' ? (
                                  <FileCode2 className="w-3 h-3 text-amber-300 shrink-0" aria-hidden="true" />
                                ) : (
                                  <ImageIcon className="w-3 h-3 text-sky-300 shrink-0" aria-hidden="true" />
                                )}
                                <span className="truncate" title={comp.path}>
                                  {comp.name}
                                </span>
                              </div>
                              <span className="text-slate-500 shrink-0">{formatBytes(comp.sizeBytes)}</span>
                            </div>
                          ))
                        )}
                      </div>

                      {tileIssues.length > 0 && (
                        <div className="space-y-1.5 pt-1 border-t border-white/10">
                          {tileIssues.map((iss) => (
                            <div
                              key={iss.id}
                              className={`rounded-md px-2 py-1.5 text-[11px] leading-relaxed border ${
                                iss.severity === 'error'
                                  ? 'bg-red-950/40 border-red-500/30 text-red-100'
                                  : 'bg-amber-950/35 border-amber-500/30 text-amber-100'
                              }`}
                            >
                              <div className="font-semibold">{iss.title}</div>
                              <div className="text-slate-200/90">原因：{iss.reason}</div>
                              <div className="text-slate-300/90">建議：{iss.suggestion}</div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      ) : (
        /* Error & Anomaly Log View */
        <div className="flex-1 flex flex-col min-h-0" data-testid="error-log-panel">
          <div className="px-3.5 py-2.5 border-b border-white/10 bg-slate-950/50 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'all', label: `全部 (${issues.length})` },
                  { id: 'error', label: `錯誤 (${errorCount})` },
                  { id: 'warning', label: `警告 (${warningCount})` },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setSeverityFilter(f.id)}
                  className={`min-h-[30px] px-2 rounded-md text-[11px] font-medium cursor-pointer transition-colors ${
                    severityFilter === f.id
                      ? 'bg-sky-500/20 text-sky-200 border border-sky-500/40'
                      : 'bg-slate-800 text-slate-400 border border-white/5 hover:text-slate-200'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => void handleCopyLog()}
                disabled={issues.length === 0}
                title="複製錯誤記錄"
                aria-label="複製錯誤記錄"
                className="min-h-[30px] px-2 rounded-md border border-white/10 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-[11px] font-medium text-slate-200 flex items-center gap-1 cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-300" aria-hidden="true" />
                    <span>已複製</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" aria-hidden="true" />
                    <span>複製</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={onClearIssues}
                disabled={issues.length === 0}
                title="清除記錄"
                aria-label="清除錯誤記錄"
                className="min-h-[30px] px-2 rounded-md border border-white/10 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-[11px] font-medium text-slate-300 cursor-pointer"
              >
                清除
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {filteredIssues.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400">
                {issues.length === 0 ? '暫無錯誤或異常記錄。' : '此篩選條件下沒有記錄。'}
              </div>
            ) : (
              filteredIssues.map((iss) => {
                const isErr = iss.severity === 'error';
                const isWarn = iss.severity === 'warning';
                return (
                  <div
                    key={iss.id}
                    data-testid="error-log-entry"
                    data-issue-code={iss.code}
                    className={`rounded-lg border p-2.5 text-xs space-y-1.5 ${
                      isErr
                        ? 'bg-red-950/35 border-red-500/35'
                        : isWarn
                          ? 'bg-amber-950/30 border-amber-500/30'
                          : 'bg-slate-800/70 border-white/10'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0 font-semibold text-slate-100">
                        {isErr ? (
                          <AlertCircle className="w-3.5 h-3.5 text-red-400 shrink-0" aria-hidden="true" />
                        ) : isWarn ? (
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
                        ) : (
                          <Info className="w-3.5 h-3.5 text-sky-400 shrink-0" aria-hidden="true" />
                        )}
                        <span className="truncate">{iss.title}</span>
                      </div>
                      <span className="text-[10px] text-slate-400 font-mono-tabular shrink-0">
                        {formatTime(iss.timestamp)}
                      </span>
                    </div>

                    <div className="text-[11px] font-mono-tabular text-sky-300 break-all">
                      對象：{iss.tileName}
                    </div>
                    <div className="text-[11px] text-slate-200 leading-relaxed">
                      <span className="text-slate-400">原因：</span>
                      {iss.reason}
                    </div>
                    <div className="text-[11px] text-slate-200 leading-relaxed">
                      <span className="text-slate-400">建議：</span>
                      {iss.suggestion}
                    </div>
                    {iss.detail && (
                      <div className="mt-1 rounded bg-slate-950/70 px-2 py-1 text-[10px] font-mono-tabular text-slate-400 break-all whitespace-pre-wrap">
                        {iss.detail}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </aside>
  );
}

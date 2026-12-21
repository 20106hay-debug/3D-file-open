import { useState } from 'react';
import {
  Database,
  Download,
  HardDrive,
  RefreshCw,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import type { SwCacheStatus } from '../hooks/usePwaStatus';
import { formatBytes } from '../utils/sceneMath';
import { formatSavedTimestamp } from '../utils/sessionPersistence';

interface PwaInstallButtonProps {
  isInstallable: boolean;
  isInstalled: boolean;
  isIOS: boolean;
  onInstall: () => Promise<boolean>;
}

export function PwaInstallButton({
  isInstallable,
  isInstalled,
  isIOS,
  onInstall,
}: PwaInstallButtonProps) {
  const [showIosGuide, setShowIosGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void onInstall()}
        data-testid="pwa-install-btn"
        className="min-h-[36px] sm:min-h-[38px] px-2.5 sm:px-3 rounded-lg border border-emerald-500/40 bg-emerald-950/40 hover:bg-emerald-900/50 text-xs font-medium text-emerald-200 whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer transition-colors"
      >
        <Download className="w-3.5 h-3.5" aria-hidden="true" />
        <span>安裝 App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIosGuide(true)}
          data-testid="pwa-ios-install-btn"
          className="min-h-[36px] sm:min-h-[38px] px-2.5 sm:px-3 rounded-lg border border-emerald-500/40 bg-emerald-950/40 hover:bg-emerald-900/50 text-xs font-medium text-emerald-200 whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer transition-colors"
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          <span>安裝到主畫面</span>
        </button>

        {showIosGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4">
            <div className="w-full max-w-sm rounded-2xl border border-white/15 bg-slate-900 p-5 text-left shadow-2xl space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-100">安裝至 iPhone / iPad</h3>
                <button
                  type="button"
                  onClick={() => setShowIosGuide(false)}
                  aria-label="關閉安裝指引"
                  className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              <ol className="text-xs text-slate-300 space-y-2 list-decimal list-inside leading-relaxed">
                <li>點擊 Safari 下方工具列的「分享」圖示。</li>
                <li>向下捲動並選擇「加入主畫面」。</li>
                <li>點擊右上角「新增」，即可離線開啟本檢視器。</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIosGuide(false)}
                className="w-full min-h-[38px] rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold cursor-pointer"
              >
                知道了
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}

interface OfflineBadgeProps {
  isOnline: boolean;
}

export function OfflineBadge({ isOnline }: OfflineBadgeProps) {
  if (isOnline) return null;
  return (
    <span
      data-testid="offline-badge"
      className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/45 bg-amber-950/70 px-2 py-0.5 text-[11px] font-medium text-amber-200 whitespace-nowrap"
    >
      <WifiOff className="w-3 h-3 text-amber-300 shrink-0" aria-hidden="true" />
      <span>離線模式（已快取）</span>
    </span>
  );
}

interface CacheStatusPopoverProps {
  isOnline: boolean;
  cacheStatus: SwCacheStatus;
  persistedBytes: number;
  persistedTabCount: number;
  lastSavedAt: number;
  onRefresh: () => Promise<void>;
  onClearCaches: () => Promise<boolean>;
  onClearSavedState: () => void;
  onCheckUpdates?: () => Promise<'updated' | 'up-to-date' | 'error'>;
  onApplyUpdate?: () => Promise<void>;
  onForceRefresh?: () => Promise<void>;
}

export function CacheStatusControl({
  isOnline,
  cacheStatus,
  persistedBytes,
  persistedTabCount,
  lastSavedAt,
  onRefresh,
  onClearCaches,
  onClearSavedState,
  onCheckUpdates,
  onApplyUpdate,
  onForceRefresh,
}: CacheStatusPopoverProps) {
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const handleToggle = () => {
    const next = !open;
    setOpen(next);
    setNotice(null);
    if (next) void onRefresh();
  };

  const handleClearCacheClick = async () => {
    const ok = await onClearCaches();
    setNotice(ok ? '已清除離線快取（重新整理後可重建）' : '無法清除快取');
  };

  const handleCheckUpdateClick = async () => {
    if (!onCheckUpdates) {
      await onRefresh();
      return;
    }
    const res = await onCheckUpdates();
    if (res === 'updated') {
      setNotice('發現新版本，可立即點選「套用新版本並重載」');
    } else if (res === 'up-to-date') {
      setNotice('目前已經是最新版本');
    } else {
      setNotice('無法檢查更新（目前可能處於離線或未啟用 SW）');
    }
  };

  const handleClearStateClick = () => {
    onClearSavedState();
    setNotice('已清除本地已存狀態與分頁記錄');
  };

  const swSummary = cacheStatus.registered
    ? cacheStatus.hasUpdateWaiting
      ? '有新版本'
      : cacheStatus.ready
        ? `已啟用 (${cacheStatus.totalCount})`
        : '註冊中'
    : '未啟用';

  return (
    <div className="relative shrink-0">
      <button
        type="button"
        onClick={handleToggle}
        data-testid="cache-status-btn"
        aria-expanded={open}
        className={`min-h-[28px] px-2 rounded-md border text-[11px] font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
          cacheStatus.hasUpdateWaiting
            ? 'border-sky-400/60 bg-sky-950/60 text-sky-200 hover:bg-sky-900/60'
            : 'border-white/10 bg-slate-800 hover:bg-slate-700 text-slate-200'
        }`}
      >
        <HardDrive className="w-3 h-3 text-sky-400 shrink-0" aria-hidden="true" />
        <span>快取狀態: {swSummary}</span>
      </button>

      {open && (
        <div
          data-testid="cache-status-panel"
          className="fixed inset-x-3 bottom-4 mx-auto sm:inset-auto sm:mx-0 sm:absolute sm:right-0 sm:top-full sm:mt-2 w-[min(340px,calc(100vw-1.5rem))] z-40 rounded-xl border border-white/15 bg-slate-900 p-3.5 shadow-2xl text-xs whitespace-normal space-y-3"
        >
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
            <div className="flex items-center gap-1.5 font-semibold text-slate-100">
              <Database className="w-3.5 h-3.5 text-sky-400 shrink-0" aria-hidden="true" />
              <span>離線快取與狀態持久化</span>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="關閉快取狀態面板"
              className="min-h-[28px] min-w-[28px] flex items-center justify-center rounded-md text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="space-y-1.5 text-[11px] font-mono-tabular">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400 shrink-0">連線狀態</span>
              <span className={isOnline ? 'text-emerald-300' : 'text-amber-300'}>
                {isOnline ? '線上' : '離線模式（已快取）'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400 shrink-0">Service Worker</span>
              <span className="text-slate-100">
                {cacheStatus.registered ? (cacheStatus.ready ? '已就緒' : '註冊中') : '未註冊'} · {cacheStatus.scope}
              </span>
            </div>
            <div className="flex items-start justify-between gap-2">
              <span className="text-slate-400 shrink-0">快取版本 / 項目</span>
              <span className="text-slate-100 text-right break-words min-w-0">
                {cacheStatus.version} · {cacheStatus.shellCount} shell / {cacheStatus.runtimeCount} runtime
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400 shrink-0">已存分頁狀態</span>
              <span className="text-slate-100">
                {persistedTabCount} 分頁 · {formatBytes(persistedBytes)}
              </span>
            </div>
            {lastSavedAt > 0 && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400 shrink-0">最後儲存</span>
                <span className="text-slate-300">{formatSavedTimestamp(lastSavedAt)}</span>
              </div>
            )}
            {cacheStatus.error && (
              <div className="rounded bg-red-950/50 border border-red-500/30 px-2 py-1 text-red-200 break-all">
                {cacheStatus.error}
              </div>
            )}
          </div>

          <p className="text-[11px] text-slate-400 leading-relaxed break-words">
            為免爆容量，大型 .zip 與貼圖唔會寫入 IndexedDB；系統只保存檔名、大小、路徑、相機位置、已載入 Tile 與錯誤記錄，重開後可一鍵重新授權掛載。
          </p>

          {notice && (
            <div
              data-testid="cache-status-notice"
              className="rounded-md bg-sky-950/60 border border-sky-500/35 px-2.5 py-1.5 text-[11px] text-sky-200"
            >
              {notice}
            </div>
          )}

          {cacheStatus.hasUpdateWaiting && onApplyUpdate && (
            <button
              type="button"
              onClick={() => void onApplyUpdate()}
              data-testid="apply-sw-update-btn"
              className="w-full min-h-[36px] px-3 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>套用新版本並重載</span>
            </button>
          )}

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => void handleCheckUpdateClick()}
              data-testid="check-sw-update-btn"
              className="min-h-[34px] px-2 rounded-lg border border-white/10 bg-slate-800 hover:bg-slate-700 text-[11px] font-medium text-slate-200 flex items-center justify-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" aria-hidden="true" />
              <span>檢查更新</span>
            </button>
            <button
              type="button"
              onClick={() => void handleClearCacheClick()}
              data-testid="clear-offline-cache-btn"
              className="min-h-[34px] px-2 rounded-lg border border-amber-500/35 bg-amber-950/35 hover:bg-amber-950/55 text-[11px] font-medium text-amber-200 flex items-center justify-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3 h-3" aria-hidden="true" />
              <span>清除快取</span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {onForceRefresh && (
              <button
                type="button"
                onClick={() => void onForceRefresh()}
                data-testid="force-refresh-btn"
                className="min-h-[36px] px-2 rounded-lg border border-sky-500/40 bg-sky-950/40 hover:bg-sky-900/50 text-[11px] font-semibold text-sky-200 flex items-center justify-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" aria-hidden="true" />
                <span>強制刷新版本</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleClearStateClick}
              data-testid="clear-saved-state-btn"
              className={`${onForceRefresh ? '' : 'col-span-2 '}min-h-[36px] px-2 rounded-lg border border-red-500/35 bg-red-950/35 hover:bg-red-950/55 text-[11px] font-medium text-red-200 flex items-center justify-center gap-1 cursor-pointer`}
            >
              <Trash2 className="w-3 h-3" aria-hidden="true" />
              <span>清除已存狀態</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

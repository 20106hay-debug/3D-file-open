import { Component, type ErrorInfo, type ReactNode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

declare global {
  interface Window {
    __CSDI_APP_MOUNTED?: boolean;
    __CSDI_FORCE_REFRESH__?: () => void;
  }
}

interface FatalErrorInfo {
  source: 'react-boundary' | 'window-error' | 'unhandled-rejection';
  title: string;
  message: string;
  stack?: string;
  timestamp: string;
}

function formatFatalError(err: unknown, fallbackMessage: string): { message: string; stack?: string } {
  if (err instanceof Error) {
    return {
      message: err.message || err.name || fallbackMessage,
      stack: err.stack,
    };
  }
  if (typeof err === 'string' && err.trim().length > 0) {
    return { message: err };
  }
  try {
    return { message: JSON.stringify(err) || fallbackMessage };
  } catch {
    return { message: fallbackMessage };
  }
}

export async function forceClearAndReload(): Promise<void> {
  if (typeof window.__CSDI_FORCE_REFRESH__ === 'function') {
    window.__CSDI_FORCE_REFRESH__();
    return;
  }
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }
  } catch {
    // Ignore SW unregister errors
  }
  try {
    if (typeof caches !== 'undefined') {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch {
    // Ignore cache clear errors
  }
  const sep = window.location.search ? '&' : '?';
  window.location.replace(`${window.location.pathname}${window.location.search}${sep}_r=${Date.now()}`);
}

function FatalErrorScreen({
  info,
  onReset,
  canDismiss,
  onDismiss,
}: {
  info: FatalErrorInfo;
  onReset?: () => void;
  canDismiss?: boolean;
  onDismiss?: () => void;
}) {
  const [copied, setCopied] = useState(false);

  const fullReport = [
    `[${info.title}] (${info.source})`,
    `Time: ${info.timestamp}`,
    `URL: ${typeof window !== 'undefined' ? window.location.href : ''}`,
    `Base: ${import.meta.env.BASE_URL}`,
    `Message: ${info.message}`,
    info.stack ? `Stack:\n${info.stack}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(fullReport);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      data-testid="fatal-error-screen"
      role="alert"
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/95 p-4 text-slate-100 overflow-y-auto"
    >
      <div className="w-full max-w-xl rounded-2xl border border-red-500/45 bg-slate-900 p-5 sm:p-6 shadow-2xl space-y-4">
        <div className="space-y-1.5">
          <p className="text-xs font-mono uppercase tracking-wider text-red-400">
            Startup / Runtime Recovery
          </p>
          <h1 className="text-lg font-bold text-red-200">{info.title}</h1>
          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
            應用程式偵測到未預期錯誤。若頁面剛完成部署更新，可能因瀏覽器仍保留舊版 Service Worker 快取而引致資源不匹配，建議先執行「強制刷新（清除快取並重載）」。
          </p>
        </div>

        <div className="rounded-xl border border-white/10 bg-slate-950 p-3.5 space-y-2">
          <div className="text-xs font-semibold text-rose-300 break-words">{info.message}</div>
          {info.stack && (
            <pre className="max-h-48 overflow-auto text-[11px] leading-relaxed text-slate-400 font-mono whitespace-pre-wrap break-all">
              {info.stack}
            </pre>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={() => void handleCopy()}
            data-testid="fatal-copy-btn"
            className="min-h-[40px] px-3.5 rounded-xl border border-white/15 bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
          >
            {copied ? '已複製錯誤詳情' : '複製錯誤詳情'}
          </button>
          {canDismiss && onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              className="min-h-[40px] px-3.5 rounded-xl border border-white/15 bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
            >
              繼續嘗試檢視
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (onReset) onReset();
              else window.location.reload();
            }}
            data-testid="fatal-retry-btn"
            className="min-h-[40px] px-3.5 rounded-xl border border-white/15 bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-100 cursor-pointer"
          >
            重新載入
          </button>
          <button
            type="button"
            onClick={() => void forceClearAndReload()}
            data-testid="fatal-force-refresh-btn"
            className="min-h-[40px] px-4 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold cursor-pointer"
          >
            強制刷新（清除快取並重載）
          </button>
        </div>
      </div>
    </div>
  );
}

interface AppErrorBoundaryProps {
  children: ReactNode;
  onReset?: () => void;
}

interface AppErrorBoundaryState {
  errorInfo: FatalErrorInfo | null;
}

export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = { errorInfo: null };

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    const parsed = formatFatalError(error, 'React 渲染發生異常');
    return {
      errorInfo: {
        source: 'react-boundary',
        title: '介面渲染發生錯誤（ErrorBoundary）',
        message: parsed.message,
        stack: parsed.stack,
        timestamp: new Date().toISOString(),
      },
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[CSDI AppErrorBoundary]', error, info.componentStack);
    if (info.componentStack) {
      this.setState((prev) =>
        prev.errorInfo
          ? {
              errorInfo: {
                ...prev.errorInfo,
                stack: [prev.errorInfo.stack, info.componentStack].filter(Boolean).join('\n\nComponent Stack:'),
              },
            }
          : prev,
      );
    }
  }

  render() {
    if (this.state.errorInfo) {
      return (
        <FatalErrorScreen
          info={this.state.errorInfo}
          onReset={() => {
            this.setState({ errorInfo: null });
            this.props.onReset?.();
          }}
        />
      );
    }
    return this.props.children;
  }
}

function RootBootGuard() {
  const [globalFatal, setGlobalFatal] = useState<FatalErrorInfo | null>(null);
  const [bootSettled, setBootSettled] = useState(false);
  const [renderKey, setRenderKey] = useState(0);

  useEffect(() => {
    window.__CSDI_APP_MOUNTED = true;
    setBootSettled(true);

    const onWindowError = (event: ErrorEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'SCRIPT' || target.tagName === 'LINK')) {
        const src =
          (target as HTMLScriptElement).src || (target as HTMLLinkElement).href || '(unknown)';
        setGlobalFatal({
          source: 'window-error',
          title: '腳本或樣式資源載入失敗',
          message: `無法載入資源：${src}`,
          stack: `頁面網址：${window.location.href}`,
          timestamp: new Date().toISOString(),
        });
        return;
      }

      const parsed = formatFatalError(event.error, event.message || '未捕捉的執行時期錯誤');
      setGlobalFatal({
        source: 'window-error',
        title: '應用程式發生執行時期錯誤',
        message: parsed.message,
        stack: parsed.stack || (event.filename ? `${event.filename}:${event.lineno}:${event.colno}` : undefined),
        timestamp: new Date().toISOString(),
      });
    };

    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      const parsed = formatFatalError(event.reason, '未處理的非同步 Promise 錯誤');
      setGlobalFatal({
        source: 'unhandled-rejection',
        title: '應用程式發生非同步錯誤',
        message: parsed.message,
        stack: parsed.stack,
        timestamp: new Date().toISOString(),
      });
    };

    window.addEventListener('error', onWindowError, true);
    window.addEventListener('unhandledrejection', onUnhandledRejection);
    return () => {
      window.removeEventListener('error', onWindowError, true);
      window.removeEventListener('unhandledrejection', onUnhandledRejection);
    };
  }, []);

  return (
    <>
      <AppErrorBoundary
        key={renderKey}
        onReset={() => {
          setGlobalFatal(null);
          setRenderKey((k) => k + 1);
        }}
      >
        <App />
      </AppErrorBoundary>
      {globalFatal && (
        <FatalErrorScreen
          info={globalFatal}
          canDismiss={bootSettled}
          onDismiss={() => setGlobalFatal(null)}
          onReset={() => {
            setGlobalFatal(null);
            setRenderKey((k) => k + 1);
          }}
        />
      )}
    </>
  );
}

window.__CSDI_APP_MOUNTED = true;
createRoot(document.getElementById('root')!).render(<RootBootGuard />);

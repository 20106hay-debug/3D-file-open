import { useCallback, useEffect, useState } from 'react';

export interface SwCacheStatus {
  registered: boolean;
  ready: boolean;
  hasUpdateWaiting: boolean;
  scope: string;
  version: string;
  shellCount: number;
  runtimeCount: number;
  totalCount: number;
  error: string | null;
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const DEFAULT_CACHE_STATUS: SwCacheStatus = {
  registered: false,
  ready: false,
  hasUpdateWaiting: false,
  scope: './',
  version: '-',
  shellCount: 0,
  runtimeCount: 0,
  totalCount: 0,
  error: null,
};

function resolveSwUrls(): { swUrl: string; swScope: string } {
  const baseEnv = import.meta.env.BASE_URL || './';
  const baseUrl =
    baseEnv === './'
      ? new URL('./', window.location.href)
      : new URL(baseEnv.endsWith('/') ? baseEnv : `${baseEnv}/`, window.location.origin);
  return {
    swUrl: new URL('sw.js', baseUrl).href,
    swScope: baseUrl.href,
  };
}

function sendSwMessage<T>(
  sw: ServiceWorker,
  message: Record<string, unknown>,
  timeoutMs = 1500,
): Promise<T | null> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = window.setTimeout(() => resolve(null), timeoutMs);
    channel.port1.onmessage = (ev) => {
      window.clearTimeout(timer);
      resolve(ev.data as T);
    };
    try {
      sw.postMessage(message, [channel.port2]);
    } catch {
      window.clearTimeout(timer);
      resolve(null);
    }
  });
}

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  return isOnline;
}

export function useServiceWorkerCache() {
  const [status, setStatus] = useState<SwCacheStatus>(DEFAULT_CACHE_STATUS);

  const refreshCacheStatus = useCallback(async () => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      setStatus({ ...DEFAULT_CACHE_STATUS, error: '瀏覽器不支援 Service Worker' });
      return;
    }
    try {
      const { swScope } = resolveSwUrls();
      const reg =
        (await navigator.serviceWorker.getRegistration(swScope)) ||
        (await navigator.serviceWorker.getRegistration());
      const sw = navigator.serviceWorker.controller || reg?.active || reg?.waiting || reg?.installing;
      if (!reg) {
        setStatus(DEFAULT_CACHE_STATUS);
        return;
      }
      const hasWaiting = Boolean(reg.waiting && navigator.serviceWorker.controller);
      if (sw) {
        const res = await sendSwMessage<{
          version: string;
          scope?: string;
          shellCount: number;
          runtimeCount: number;
          totalCount: number;
        }>(sw, { type: 'GET_CACHE_STATUS' });
        if (res) {
          setStatus({
            registered: true,
            ready: true,
            hasUpdateWaiting: hasWaiting,
            scope: res.scope || new URL(reg.scope).pathname,
            version: res.version,
            shellCount: res.shellCount,
            runtimeCount: res.runtimeCount,
            totalCount: res.totalCount,
            error: null,
          });
          return;
        }
      }
      // Fallback: inspect CacheStorage directly
      if (typeof caches !== 'undefined') {
        const keys = await caches.keys();
        let total = 0;
        for (const k of keys) {
          const c = await caches.open(k);
          const items = await c.keys();
          total += items.length;
        }
        setStatus({
          registered: true,
          ready: Boolean(reg.active),
          hasUpdateWaiting: hasWaiting,
          scope: new URL(reg.scope).pathname,
          version: keys[0] || 'active',
          shellCount: total,
          runtimeCount: 0,
          totalCount: total,
          error: null,
        });
        return;
      }
      setStatus({
        ...DEFAULT_CACHE_STATUS,
        registered: true,
        ready: Boolean(reg.active),
        hasUpdateWaiting: hasWaiting,
        scope: new URL(reg.scope).pathname,
      });
    } catch (err) {
      setStatus({
        ...DEFAULT_CACHE_STATUS,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }, []);

  const clearOfflineCaches = useCallback(async () => {
    try {
      const { swScope } = resolveSwUrls();
      const reg =
        (await navigator.serviceWorker?.getRegistration(swScope)) ||
        (await navigator.serviceWorker?.getRegistration());
      const sw = navigator.serviceWorker?.controller || reg?.active;
      if (sw) {
        await sendSwMessage(sw, { type: 'CLEAR_CACHES' });
      }
      if (typeof caches !== 'undefined') {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      await refreshCacheStatus();
      return true;
    } catch {
      return false;
    }
  }, [refreshCacheStatus]);

  const checkForUpdates = useCallback(async (): Promise<'updated' | 'up-to-date' | 'error'> => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return 'error';
    try {
      const { swScope } = resolveSwUrls();
      const reg =
        (await navigator.serviceWorker.getRegistration(swScope)) ||
        (await navigator.serviceWorker.getRegistration());
      if (!reg) return 'error';
      await reg.update();
      await refreshCacheStatus();
      return reg.waiting ? 'updated' : 'up-to-date';
    } catch {
      return 'error';
    }
  }, [refreshCacheStatus]);

  const applyUpdateAndReload = useCallback(async () => {
    try {
      const { swScope } = resolveSwUrls();
      const reg =
        (await navigator.serviceWorker?.getRegistration(swScope)) ||
        (await navigator.serviceWorker?.getRegistration());
      if (reg?.waiting) {
        reg.waiting.postMessage({ type: 'SKIP_WAITING' });
        window.setTimeout(() => window.location.reload(), 300);
        return;
      }
      window.location.reload();
    } catch {
      window.location.reload();
    }
  }, []);

  const forceRefreshApp = useCallback(async () => {
    try {
      const { swScope } = resolveSwUrls();
      const reg =
        (await navigator.serviceWorker?.getRegistration(swScope)) ||
        (await navigator.serviceWorker?.getRegistration());
      const sw = navigator.serviceWorker?.controller || reg?.active || reg?.waiting;
      if (sw) {
        await sendSwMessage(sw, { type: 'FORCE_REFRESH' }, 1000);
      }
      const regs = await navigator.serviceWorker?.getRegistrations();
      if (regs) {
        await Promise.all(regs.map((r) => r.unregister()));
      }
      if (typeof caches !== 'undefined') {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
    } catch {
      // Proceed to reload regardless
    }
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.set('_r', String(Date.now()));
    window.location.replace(nextUrl.toString());
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
    if (window.location.protocol !== 'http:' && window.location.protocol !== 'https:') return;
    if (!window.isSecureContext) {
      setStatus({
        ...DEFAULT_CACHE_STATUS,
        error: '目前非 HTTPS 安全連線環境，瀏覽器已停用 Service Worker',
      });
      return;
    }

    let cancelled = false;
    const watchWorker = (worker: ServiceWorker | null | undefined) => {
      if (!worker) return;
      worker.addEventListener('statechange', () => {
        if (!cancelled && (worker.state === 'installed' || worker.state === 'activated')) {
          void refreshCacheStatus();
        }
      });
    };

    const register = async () => {
      try {
        const { swUrl, swScope } = resolveSwUrls();
        const reg = await navigator.serviceWorker.register(swUrl, {
          scope: swScope,
          updateViaCache: 'none',
        });
        if (cancelled) return;
        void reg.update().catch(() => {});
        watchWorker(reg.installing);
        watchWorker(reg.waiting);
        reg.addEventListener('updatefound', () => {
          watchWorker(reg.installing);
        });
        await refreshCacheStatus();
        void navigator.serviceWorker.ready.then(() => {
          if (!cancelled) void refreshCacheStatus();
        });
      } catch (err) {
        if (!cancelled) {
          setStatus({
            ...DEFAULT_CACHE_STATUS,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
    };

    const onControllerChange = () => {
      if (!cancelled) void refreshCacheStatus();
    };
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
    void register();

    return () => {
      cancelled = true;
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
    };
  }, [refreshCacheStatus]);

  return {
    cacheStatus: status,
    refreshCacheStatus,
    clearOfflineCaches,
    checkForUpdates,
    applyUpdateAndReload,
    forceRefreshApp,
  };
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState<boolean>(false);
  const [isIOS, setIsIOS] = useState<boolean>(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = useCallback(async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  }, [deferredPrompt]);

  return { isInstallable: Boolean(deferredPrompt), isInstalled, isIOS, install };
}

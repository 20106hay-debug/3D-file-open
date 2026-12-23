import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Box,
  Check,
  ChevronDown,
  Copy,
  Download,
  EyeOff,
  FileArchive,
  FolderOpen,
  Layers,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  ViewportCanvas,
  detectSoftwareWebGL,
  type CameraSnapshot,
  type ViewportHandle,
} from './components/ViewportCanvas';
import { TileDrawer, type DrawerViewTab, type TileItemStatus } from './components/TileDrawer';
import {
  detectDeviceProfile,
  getThrottleConfig,
  readBrowserDeviceEnvironment,
  resolveEffectiveLoadingMode,
  type LoadingModeSetting,
} from './utils/deviceProfiler';
import { formatBytes, formatTileDisplayName } from './utils/sceneMath';
import { generateSampleCsdiZip, type SampleTilePreset } from './utils/sampleZipGenerator';
import { buildStandaloneSingleFileHtml } from './utils/standaloneHtmlGenerator';
import {
  classifyRuntimeError,
  createDiagnosticIssue,
  formatErrorLogForCopy,
  type IssueCode,
  type TileDiagnosticIssue,
} from './utils/tileDiagnostics';
import {
  sortTileGroups,
  type ParsedTileIdentifier,
  type TileGroup,
  type TileSortMode,
} from './utils/tileGrouping';
import { parseShareLaunchParams } from './utils/archiveSource';
import type { ObjQuickStats } from './utils/fastPipeline';
import {
  buildSourceMetaFromFile,
  buildSourceMetaFromFolder,
  buildTileBookmarks,
  clearPersistedSession,
  estimatePersistedBytes,
  formatSavedTimestamp,
  loadPersistedSession,
  savePersistedSession,
  type PersistedSourceMeta,
  type PersistedTabState,
  type PersistedTileBookmark,
} from './utils/sessionPersistence';
import { useOnlineStatus, usePWAInstall, useServiceWorkerCache } from './hooks/usePwaStatus';
import {
  CacheStatusControl,
  OfflineBadge,
  PwaInstallButton,
} from './components/PwaControls';
import {
  DEFAULT_MAX_RESIDENT_GPU_TABS,
  PROGRESS_THROTTLE_MS,
  ZIP64_BOUNDARY_BYTES,
  ZipConcurrencyQueue,
  applyAxisOrientationAndCenter,
  clearSessionTextureCache,
  computeTabsToEvictForGpuLimit,
  createMonotonicProgressReporter,
  createThrottledProgressReporter,
  disposeLoadedTile,
  disposeModelBundle,
  evictBundleGpuResources,
  getTileWorldBounds,
  loadCsdiFolderArchive,
  loadCsdiZipArchive,
  loadCsdiZipFromUrl,
  loadTileIntoBundle,
  quickPreviewTileInBundle,
  type AxisMode,
  type LoadedModelBundle,
  type MonotonicProgressReporter,
  type ThrottledProgressReporter,
} from './utils/zipSceneLoader';

const ZIP_INPUT_ID = 'csdi-zip-file-input';
const FOLDER_INPUT_ID = 'csdi-folder-file-input';

type FileSystemEntryLike = {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  fullPath?: string;
  file?: (cb: (file: File) => void, errCb?: (err: unknown) => void) => void;
  createReader?: () => {
    readEntries: (cb: (entries: FileSystemEntryLike[]) => void, errCb?: (err: unknown) => void) => void;
  };
};

async function collectFilesFromDataTransfer(dt: DataTransfer): Promise<{ files: File[]; isFolder: boolean; folderName?: string }> {
  const items = dt.items;
  if (items && items.length > 0 && typeof (items[0] as DataTransferItem & { webkitGetAsEntry?: () => FileSystemEntryLike | null }).webkitGetAsEntry === 'function') {
    const entries: FileSystemEntryLike[] = [];
    let hasDir = false;
    let firstDirName: string | undefined;
    for (let i = 0; i < items.length; i++) {
      const entry = (items[i] as DataTransferItem & { webkitGetAsEntry?: () => FileSystemEntryLike | null }).webkitGetAsEntry?.();
      if (entry) {
        entries.push(entry);
        if (entry.isDirectory) {
          hasDir = true;
          if (!firstDirName) firstDirName = entry.name;
        }
      }
    }

    if (hasDir || entries.length > 1) {
      const collected: File[] = [];
      const walk = async (entry: FileSystemEntryLike, prefix: string): Promise<void> => {
        if (entry.isFile && entry.file) {
          const f = await new Promise<File>((resolve, reject) => {
            entry.file!(resolve, reject);
          });
          const relPath = prefix ? `${prefix}/${entry.name}` : entry.name;
          try {
            Object.defineProperty(f, 'webkitRelativePath', { value: relPath, configurable: true });
          } catch {
            // Ignore read-only environments
          }
          collected.push(f);
          return;
        }
        if (entry.isDirectory && entry.createReader) {
          const reader = entry.createReader();
          const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
          while (true) {
            const batch = await new Promise<FileSystemEntryLike[]>((resolve, reject) => {
              reader.readEntries(resolve, reject);
            });
            if (!batch || batch.length === 0) break;
            for (const child of batch) {
              await walk(child, nextPrefix);
            }
          }
        }
      };

      for (const entry of entries) {
        await walk(entry, '');
      }
      return { files: collected, isFolder: true, folderName: firstDirName };
    }
  }

  const list = Array.from(dt.files || []);
  const looksLikeFolder =
    list.length > 1 ||
    list.some((f) => Boolean(f.webkitRelativePath) || !/\.zip$/i.test(f.name));
  return {
    files: list,
    isFolder: looksLikeFolder,
    folderName: list[0]?.webkitRelativePath?.split('/')[0],
  };
}

type TabStatus = 'empty' | 'queued' | 'loading' | 'ready' | 'error' | 'restored';

interface MapTab {
  id: string;
  title: string;
  fileName: string | null;
  sourceKind?: 'zip' | 'folder' | 'url';
  sourceMeta: PersistedSourceMeta | null;
  archiveBytes?: number;
  isZip64?: boolean;
  status: TabStatus;
  progress: number;
  step: string;
  errorMessage: string | null;
  fatalIssue: TileDiagnosticIssue | null;
  issues: TileDiagnosticIssue[];
  axisMode: AxisMode;
  wireframe: boolean;
  vertexCount: number;
  triangleCount: number;
  textureCount: number;
  estimatedMemoryBytes: number;
  archiveId: ParsedTileIdentifier | null;
  tiles: TileGroup[];
  sortMode: TileSortMode;
  tileStatuses: Record<string, TileItemStatus>;
  quickStatsByTileId: Record<string, ObjQuickStats>;
  previewingTileIds: Record<string, boolean>;
  tileBookmarks: PersistedTileBookmark[];
  loadedTileIds: string[];
  loadedTileNames: string[];
  savedCamera: CameraSnapshot | null;
  drawerOpen: boolean;
  drawerView: DrawerViewTab;
}

interface TabRuntime {
  bundle: LoadedModelBundle | null;
  camera: CameraSnapshot | null;
  abortController: AbortController | null;
}

function createEmptyTab(seq: number): MapTab {
  return {
    id: `tab-${seq}`,
    title: `Tile ${seq}`,
    fileName: null,
    sourceMeta: null,
    archiveBytes: 0,
    isZip64: false,
    status: 'empty',
    progress: 0,
    step: '',
    errorMessage: null,
    fatalIssue: null,
    issues: [],
    axisMode: 'z-up',
    wireframe: false,
    vertexCount: 0,
    triangleCount: 0,
    textureCount: 0,
    estimatedMemoryBytes: 0,
    archiveId: null,
    tiles: [],
    sortMode: 'id-asc',
    tileStatuses: {},
    quickStatsByTileId: {},
    previewingTileIds: {},
    tileBookmarks: [],
    loadedTileIds: [],
    loadedTileNames: [],
    savedCamera: null,
    drawerOpen: false,
    drawerView: 'tiles',
  };
}

function hydrateTabFromPersisted(pt: PersistedTabState): MapTab {
  const hasSource = Boolean(pt.fileName || pt.sourceMeta);
  const restoredStatus: TabStatus =
    pt.lastStatus === 'error'
      ? 'error'
      : hasSource
        ? 'restored'
        : 'empty';

  const syntheticTiles: TileGroup[] = pt.tileBookmarks.map((b) => ({
    id: b.id,
    objPath: b.objPath,
    objName: b.objName,
    folder: b.folder,
    objSizeBytes: b.objSizeBytes,
    parsedId: b.parsedId,
    mtlPaths: [],
    texturePaths: [],
    companions: [],
    totalSizeBytes: b.totalSizeBytes,
    missingTextureRefs: [],
  }));

  const restoredStatuses: Record<string, TileItemStatus> = {};
  for (const b of pt.tileBookmarks) {
    restoredStatuses[b.id] = b.wasLoaded ? 'loaded' : 'unloaded';
  }

  const restoredBytes = pt.sourceMeta?.sizeBytes ?? 0;
  return {
    id: pt.id,
    title: pt.title,
    fileName: pt.fileName,
    sourceKind: pt.sourceKind,
    sourceMeta: pt.sourceMeta,
    archiveBytes: restoredBytes,
    isZip64: pt.sourceKind !== 'folder' && restoredBytes >= ZIP64_BOUNDARY_BYTES,
    status: restoredStatus,
    progress: pt.progress,
    step: pt.step,
    errorMessage: pt.fatalIssue?.reason ?? null,
    fatalIssue: pt.fatalIssue,
    issues: pt.issues,
    axisMode: pt.axisMode,
    wireframe: pt.wireframe,
    vertexCount: 0,
    triangleCount: 0,
    textureCount: 0,
    estimatedMemoryBytes: 0,
    archiveId: pt.archiveId,
    tiles: syntheticTiles,
    sortMode: pt.sortMode,
    tileStatuses: restoredStatuses,
    quickStatsByTileId: pt.quickStatsByTileId || {},
    previewingTileIds: {},
    tileBookmarks: pt.tileBookmarks,
    loadedTileIds: pt.loadedTileIds,
    loadedTileNames: pt.loadedTileNames,
    savedCamera: pt.camera,
    drawerOpen: false,
    drawerView: pt.issues.length > 0 && pt.tileBookmarks.length === 0 ? 'log' : 'tiles',
  };
}

export default function App() {
  const isSoftwareGl = useMemo(() => detectSoftwareWebGL(), []);
  const deviceProfile = useMemo(
    () => detectDeviceProfile(readBrowserDeviceEnvironment(isSoftwareGl)),
    [isSoftwareGl],
  );
  const isOnline = useOnlineStatus();
  const {
    cacheStatus,
    refreshCacheStatus,
    clearOfflineCaches,
    checkForUpdates,
    applyUpdateAndReload,
    forceRefreshApp,
  } = useServiceWorkerCache();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  const initialSession = useMemo(() => loadPersistedSession(), []);

  const [tabs, setTabs] = useState<MapTab[]>(() => {
    if (initialSession && initialSession.tabs.length > 0) {
      return initialSession.tabs.map(hydrateTabFromPersisted);
    }
    return [createEmptyTab(1)];
  });
  const [activeTabId, setActiveTabId] = useState<string>(() =>
    initialSession?.activeTabId || 'tab-1',
  );
  const [modeSetting, setModeSetting] = useState<LoadingModeSetting>(
    () => initialSession?.modeSetting || 'auto',
  );
  const [fps, setFps] = useState<number>(60);
  const [ambientIntensity, setAmbientIntensity] = useState<number>(
    () => initialSession?.ambientIntensity ?? 0.95,
  );
  const [persistedBytes, setPersistedBytes] = useState<number>(() => estimatePersistedBytes());
  const [lastSavedAt, setLastSavedAt] = useState<number>(() => initialSession?.savedAt ?? 0);
  const [dockCollapsed, setDockCollapsed] = useState<boolean>(
    () => typeof window !== 'undefined' && window.innerWidth < 640,
  );
  const [emptyGuideCollapsed, setEmptyGuideCollapsed] = useState<boolean>(false);
  const [isDraggingOver, setIsDraggingOver] = useState<boolean>(false);
  const [isExtractingAny, setIsExtractingAny] = useState<boolean>(false);
  const [queuePending, setQueuePending] = useState<number>(0);
  const [copiedFatal, setCopiedFatal] = useState<boolean>(false);
  const [pickerFeedback, setPickerFeedback] = useState<{
    severity: 'info' | 'warning' | 'error';
    message: string;
    detail?: string;
  } | null>(null);

  const [tileLoadProgressByTab, setTileLoadProgressByTab] = useState<
    Record<string, { percent: number; step: string } | null>
  >({});

  const tabSeqRef = useRef<number>(initialSession?.tabSeq ?? 2);
  const runtimeMapRef = useRef<Map<string, TabRuntime>>(new Map());
  const viewportRef = useRef<ViewportHandle | null>(null);
  const queueRef = useRef<ZipConcurrencyQueue>(new ZipConcurrencyQueue());
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const startupLaunchConsumedRef = useRef<boolean>(false);
  const saveTimerRef = useRef<number | null>(null);
  const pendingRestoreCameraRef = useRef<Map<string, CameraSnapshot>>(new Map());
  const tileBatchAbortRef = useRef<Map<string, AbortController>>(new Map());
  const tileProgressReporterRef = useRef<Map<string, MonotonicProgressReporter>>(new Map());
  const tileThrottledProgressRef = useRef<Map<string, ThrottledProgressReporter>>(new Map());
  const tabLastActiveRef = useRef<Map<string, number>>(new Map());

  const effectiveMode = useMemo(
    () => resolveEffectiveLoadingMode(modeSetting, deviceProfile.tier, fps),
    [modeSetting, deviceProfile.tier, fps],
  );

  const throttleConfig = useMemo(
    () => getThrottleConfig(effectiveMode, deviceProfile.devicePixelRatio, isSoftwareGl),
    [effectiveMode, deviceProfile.devicePixelRatio, isSoftwareGl],
  );

  const throttleRef = useRef(throttleConfig);
  throttleRef.current = throttleConfig;

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) || tabs[0],
    [tabs, activeTabId],
  );

  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;

  // Dynamically adjust pixel ratio based on active loading state and FPS
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    vp.setPixelRatioCap(
      isExtractingAny ? throttleConfig.loadingPixelRatio : throttleConfig.idlePixelRatio,
    );
  }, [isExtractingAny, throttleConfig]);

  const getOrCreateRuntime = useCallback((tabId: string): TabRuntime => {
    let rt = runtimeMapRef.current.get(tabId);
    if (!rt) {
      rt = { bundle: null, camera: null, abortController: null };
      runtimeMapRef.current.set(tabId, rt);
    }
    return rt;
  }, []);

  const disposeTabRuntime = useCallback((tabId: string) => {
    const rt = runtimeMapRef.current.get(tabId);
    if (!rt) return;
    rt.abortController?.abort();
    tileThrottledProgressRef.current.get(tabId)?.reset();
    tileThrottledProgressRef.current.delete(tabId);
    disposeModelBundle(rt.bundle);
    runtimeMapRef.current.delete(tabId);
    tabLastActiveRef.current.delete(tabId);
  }, []);

  // Cleanup all scenes on app unmount
  useEffect(() => {
    const runtimes = runtimeMapRef.current;
    return () => {
      for (const rt of runtimes.values()) {
        rt.abortController?.abort();
        disposeModelBundle(rt.bundle);
      }
      runtimes.clear();
    };
  }, []);

  const syncViewportToTab = useCallback(
    (tab: MapTab) => {
      const vp = viewportRef.current;
      if (!vp) return;
      const rt = getOrCreateRuntime(tab.id);
      vp.setActiveModel(rt.bundle, tab.wireframe);
      if (rt.camera) {
        vp.restoreCameraSnapshot(rt.camera);
      } else if (rt.bundle) {
        vp.resetCamera(
          rt.bundle.alignmentDistance,
          rt.bundle.recommendedNear,
          rt.bundle.recommendedFar,
        );
        rt.camera = vp.getCameraSnapshot();
      }
    },
    [getOrCreateRuntime],
  );

  const handleViewportReady = useCallback(
    (handle: ViewportHandle) => {
      viewportRef.current = handle;
      const cur = activeTabRef.current;
      if (cur) {
        syncViewportToTab(cur);
      }
    },
    [syncViewportToTab],
  );

  const persistStateNow = useCallback(
    (
      tabList: MapTab[],
      currentActiveId: string,
      currentMode: LoadingModeSetting,
      currentAmbient: number,
    ) => {
      const payloadTabs: PersistedTabState[] = tabList.map((tab) => {
        const rt = runtimeMapRef.current.get(tab.id);
        const loadedIds = rt?.bundle
          ? Array.from(rt.bundle.loadedTiles.keys())
          : tab.loadedTileIds;
        const loadedNames = rt?.bundle
          ? tab.tiles.filter((t) => rt.bundle!.loadedTiles.has(t.id)).map((t) => t.objName)
          : tab.loadedTileNames;
        const bookmarks = rt?.bundle
          ? buildTileBookmarks(tab.tiles, loadedIds)
          : tab.tileBookmarks;

        return {
          id: tab.id,
          title: tab.title,
          fileName: tab.fileName,
          sourceKind: tab.sourceKind,
          sourceMeta: tab.sourceMeta,
          lastStatus: tab.status,
          progress: tab.progress,
          step: tab.step,
          axisMode: tab.axisMode,
          wireframe: tab.wireframe,
          sortMode: tab.sortMode,
          archiveId: tab.archiveId,
          camera: rt?.camera ?? tab.savedCamera ?? null,
          loadedTileIds: loadedIds,
          loadedTileNames: loadedNames,
          tileBookmarks: bookmarks,
          quickStatsByTileId: tab.quickStatsByTileId,
          issues: tab.issues,
          fatalIssue: tab.fatalIssue,
        };
      });

      const res = savePersistedSession({
        schemaVersion: 1,
        savedAt: Date.now(),
        activeTabId: currentActiveId,
        modeSetting: currentMode,
        ambientIntensity: currentAmbient,
        tabSeq: tabSeqRef.current,
        tabs: payloadTabs,
      });
      if (res.ok) {
        setPersistedBytes(res.bytes);
        setLastSavedAt(Date.now());
      }
    },
    [],
  );

  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const activeTabIdRef = useRef(activeTabId);
  activeTabIdRef.current = activeTabId;
  const modeSettingRef = useRef(modeSetting);
  modeSettingRef.current = modeSetting;
  const ambientRef = useRef(ambientIntensity);
  ambientRef.current = ambientIntensity;
  const skipAutoSaveOnceRef = useRef(false);

  const schedulePersist = useCallback(
    (delayMs = 280) => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null;
        persistStateNow(
          tabsRef.current,
          activeTabIdRef.current,
          modeSettingRef.current,
          ambientRef.current,
        );
      }, delayMs);
    },
    [persistStateNow],
  );

  useEffect(() => {
    if (skipAutoSaveOnceRef.current) {
      skipAutoSaveOnceRef.current = false;
      return;
    }
    schedulePersist(260);
  }, [tabs, activeTabId, modeSetting, ambientIntensity, schedulePersist]);

  useEffect(() => {
    const flushNow = () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      persistStateNow(
        tabsRef.current,
        activeTabIdRef.current,
        modeSettingRef.current,
        ambientRef.current,
      );
    };
    const onVisChange = () => {
      if (document.visibilityState === 'hidden') flushNow();
    };
    window.addEventListener('pagehide', flushNow);
    document.addEventListener('visibilitychange', onVisChange);
    return () => {
      window.removeEventListener('pagehide', flushNow);
      document.removeEventListener('visibilitychange', onVisChange);
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    };
  }, [persistStateNow]);

  const handleCameraMoved = useCallback(
    (tabId: string, snap: CameraSnapshot) => {
      const rt = getOrCreateRuntime(tabId);
      rt.camera = snap;
      schedulePersist(450);
    },
    [getOrCreateRuntime, schedulePersist],
  );

  const updateTab = useCallback(
    (tabId: string, patch: Partial<MapTab> & { resetProgress?: boolean }) => {
      const { resetProgress, ...restPatch } = patch;
      setTabs((prev) =>
        prev.map((t) => {
          if (t.id !== tabId) return t;

          let resolvedProgress = restPatch.progress;
          if (resolvedProgress !== undefined) {
            const isExplicitReset =
              resetProgress === true ||
              resolvedProgress === 0 ||
              restPatch.status === 'empty' ||
              restPatch.status === 'error' ||
              restPatch.status === 'restored';

            const clamped = Math.max(0, Math.min(100, Math.round(resolvedProgress)));
            if (isExplicitReset) {
              resolvedProgress = clamped;
            } else if (t.status === 'loading' || t.status === 'queued') {
              // Monotonically non-decreasing: only show highest progress achieved in current loading session
              resolvedProgress = Math.max(t.progress, clamped);
            } else {
              resolvedProgress = clamped;
            }
          }

          return {
            ...t,
            ...restPatch,
            ...(resolvedProgress !== undefined ? { progress: resolvedProgress } : {}),
          };
        }),
      );
    },
    [],
  );

  const enforceGpuTabWatermark = useCallback((keepTabId: string) => {
    const now = Date.now();
    tabLastActiveRef.current.set(keepTabId, now);
    const maxResident = throttleRef.current.mode === 'power-save' ? 1 : DEFAULT_MAX_RESIDENT_GPU_TABS;
    const candidates = Array.from(runtimeMapRef.current.entries()).map(([id, rt]) => ({
      tabId: id,
      lastActiveAt: tabLastActiveRef.current.get(id) ?? 0,
      loadedTileCount: rt.bundle?.loadedTiles.size ?? 0,
    }));
    const toEvict = computeTabsToEvictForGpuLimit(candidates, keepTabId, maxResident);
    if (toEvict.length === 0) return;

    const evictedSet = new Set(toEvict);
    for (const evId of toEvict) {
      const rt = runtimeMapRef.current.get(evId);
      if (rt?.bundle) {
        evictBundleGpuResources(rt.bundle);
      }
    }
    setTabs((prev) =>
      prev.map((t) => {
        if (!evictedSet.has(t.id)) return t;
        const rt = runtimeMapRef.current.get(t.id);
        const bundle = rt?.bundle;
        if (!bundle) return t;
        const nextStatuses: Record<string, TileItemStatus> = {};
        for (const tile of bundle.grouped.tiles) {
          nextStatuses[tile.id] = bundle.failedTileIds.has(tile.id) ? 'error' : 'unloaded';
        }
        return {
          ...t,
          vertexCount: 0,
          triangleCount: 0,
          textureCount: 0,
          estimatedMemoryBytes: 0,
          tileStatuses: nextStatuses,
          tileBookmarks: buildTileBookmarks(bundle.grouped.tiles, []),
          loadedTileIds: [],
          loadedTileNames: [],
        };
      }),
    );
  }, []);

  const handleSelectTab = useCallback(
    (nextTabId: string) => {
      if (nextTabId === activeTabId) return;
      // Save current tab camera before switching
      const vp = viewportRef.current;
      if (vp && activeTabId) {
        const curRt = getOrCreateRuntime(activeTabId);
        if (curRt.bundle) {
          curRt.camera = vp.getCameraSnapshot();
        }
      }
      tabLastActiveRef.current.set(nextTabId, Date.now());
      setActiveTabId(nextTabId);
      const target = tabs.find((t) => t.id === nextTabId);
      if (target) {
        syncViewportToTab(target);
      }
      enforceGpuTabWatermark(nextTabId);
    },
    [activeTabId, enforceGpuTabWatermark, getOrCreateRuntime, syncViewportToTab, tabs],
  );

  const handleAddTab = useCallback(() => {
    const seq = tabSeqRef.current++;
    const next = createEmptyTab(seq);
    setTabs((prev) => [...prev, next]);
    // Save current camera before switching to new empty tab
    const vp = viewportRef.current;
    if (vp && activeTabId) {
      const curRt = getOrCreateRuntime(activeTabId);
      if (curRt.bundle) {
        curRt.camera = vp.getCameraSnapshot();
      }
    }
    setActiveTabId(next.id);
    vp?.setActiveModel(null, false);
  }, [activeTabId, getOrCreateRuntime]);

  const handleCloseTab = useCallback(
    (tabId: string) => {
      disposeTabRuntime(tabId);
      setTabs((prev) => {
        const idx = prev.findIndex((t) => t.id === tabId);
        const remaining = prev.filter((t) => t.id !== tabId);
        if (remaining.length === 0) {
          const fresh = createEmptyTab(tabSeqRef.current++);
          setActiveTabId(fresh.id);
          viewportRef.current?.setActiveModel(null, false);
          return [fresh];
        }
        if (tabId === activeTabId) {
          const fallback = remaining[Math.max(0, idx - 1)];
          setActiveTabId(fallback.id);
          setTimeout(() => syncViewportToTab(fallback), 0);
        }
        return remaining;
      });
    },
    [activeTabId, disposeTabRuntime, syncViewportToTab],
  );

  const handleKeepCurrentOnly = useCallback(() => {
    setTabs((prev) => {
      for (const tab of prev) {
        if (tab.id !== activeTabId) {
          disposeTabRuntime(tab.id);
        }
      }
      return prev.filter((t) => t.id === activeTabId);
    });
  }, [activeTabId, disposeTabRuntime]);

  const handleReleaseAll = useCallback(() => {
    for (const id of Array.from(runtimeMapRef.current.keys())) {
      disposeTabRuntime(id);
    }
    tileProgressReporterRef.current.forEach((r) => r.reset());
    tileProgressReporterRef.current.clear();
    tileThrottledProgressRef.current.forEach((r) => r.reset());
    tileThrottledProgressRef.current.clear();
    tabLastActiveRef.current.clear();
    clearSessionTextureCache();
    const fresh = createEmptyTab(tabSeqRef.current++);
    setTabs([fresh]);
    setActiveTabId(fresh.id);
    viewportRef.current?.setActiveModel(null, false);
  }, [disposeTabRuntime]);

  const handleClearSavedState = useCallback(() => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    clearPersistedSession();
    for (const id of Array.from(runtimeMapRef.current.keys())) {
      disposeTabRuntime(id);
    }
    tileProgressReporterRef.current.forEach((r) => r.reset());
    tileProgressReporterRef.current.clear();
    tileThrottledProgressRef.current.forEach((r) => r.reset());
    tileThrottledProgressRef.current.clear();
    tabLastActiveRef.current.clear();
    clearSessionTextureCache();
    pendingRestoreCameraRef.current.clear();
    tabSeqRef.current = 2;
    const fresh = createEmptyTab(1);
    skipAutoSaveOnceRef.current = true;
    setTabs([fresh]);
    setActiveTabId(fresh.id);
    setModeSetting('auto');
    setAmbientIntensity(0.95);
    setPersistedBytes(0);
    setLastSavedAt(0);
    viewportRef.current?.setActiveModel(null, false);
  }, [disposeTabRuntime]);

  const finalizeLoadedBundle = useCallback(
    (tabId: string, rt: TabRuntime, bundle: LoadedModelBundle, titleOverride?: string, fileNameOverride?: string) => {
      rt.bundle = bundle;
      const pendingCam = pendingRestoreCameraRef.current.get(tabId) || null;
      pendingRestoreCameraRef.current.delete(tabId);
      rt.camera = pendingCam;

      const initialStatuses: Record<string, TileItemStatus> = {};
      const loadedIds: string[] = [];
      const loadedNames: string[] = [];
      for (const t of bundle.grouped.tiles) {
        if (bundle.failedTileIds.has(t.id)) {
          initialStatuses[t.id] = 'error';
        } else if (bundle.loadedTiles.has(t.id)) {
          initialStatuses[t.id] = 'loaded';
          loadedIds.push(t.id);
          loadedNames.push(t.objName);
        } else {
          initialStatuses[t.id] = 'unloaded';
        }
      }

      const quickStatsObj: Record<string, ObjQuickStats> = {};
      for (const [k, v] of bundle.quickStatsByTileId.entries()) {
        quickStatsObj[k] = v;
      }

      updateTab(tabId, {
        ...(titleOverride ? { title: titleOverride } : {}),
        ...(fileNameOverride ? { fileName: fileNameOverride } : {}),
        archiveBytes: bundle.archiveBytes,
        isZip64: bundle.isZip64,
        status: 'ready',
        progress: 100,
        step: 'Ready',
        vertexCount: bundle.vertexCount,
        triangleCount: bundle.triangleCount,
        textureCount: bundle.textureCount,
        estimatedMemoryBytes: bundle.estimatedMemoryBytes,
        archiveId: bundle.grouped.archiveId,
        tiles: bundle.grouped.tiles,
        tileStatuses: initialStatuses,
        tileBookmarks: buildTileBookmarks(bundle.grouped.tiles, loadedIds),
        loadedTileIds: loadedIds,
        loadedTileNames: loadedNames,
        savedCamera: pendingCam,
        quickStatsByTileId: quickStatsObj,
        previewingTileIds: {},
        issues: [...bundle.issues],
        fatalIssue: null,
        drawerOpen: bundle.grouped.tiles.length > 1 && window.innerWidth >= 640,
        drawerView: 'tiles',
      });
      enforceGpuTabWatermark(tabId);

      if (activeTabRef.current?.id === tabId) {
        const vp = viewportRef.current;
        if (vp) {
          const wf = activeTabRef.current.wireframe;
          vp.setActiveModel(bundle, wf);
          if (pendingCam) {
            vp.restoreCameraSnapshot(pendingCam);
          } else {
            vp.resetCamera(
              bundle.alignmentDistance,
              bundle.recommendedNear,
              bundle.recommendedFar,
            );
          }
          rt.camera = vp.getCameraSnapshot();
        }
      }
    },
    [updateTab],
  );

  const loadZipIntoTab = useCallback(
    async (tabId: string, file: File, initialLoadLimit?: number) => {
      const existingTab = tabsRef.current.find((t) => t.id === tabId);
      if (existingTab?.status === 'restored' && existingTab.savedCamera) {
        pendingRestoreCameraRef.current.set(tabId, existingTab.savedCamera);
      }
      const rt = getOrCreateRuntime(tabId);
      rt.abortController?.abort();
      disposeModelBundle(rt.bundle);
      rt.bundle = null;
      rt.camera = null;

      const controller = new AbortController();
      rt.abortController = controller;

      const displayName = formatTileDisplayName(file.name);
      const isQueued = queueRef.current.getPendingCount() > 0;
      const sourceMeta = buildSourceMetaFromFile(file);

      const isLargeZip64 = file.size >= ZIP64_BOUNDARY_BYTES;
      updateTab(tabId, {
        title: displayName,
        fileName: file.name,
        sourceKind: 'zip',
        sourceMeta,
        archiveBytes: file.size,
        isZip64: isLargeZip64,
        status: isQueued ? 'queued' : 'loading',
        progress: 2,
        resetProgress: true,
        step: isQueued ? 'Queued behind active extraction...' : `Scanning Central Directory (${formatBytes(file.size)}${isLargeZip64 ? ' · ZIP64' : ''})...`,
        errorMessage: null,
        fatalIssue: null,
      });
      setQueuePending(queueRef.current.getPendingCount());

      const targetTabAxis = tabs.find((t) => t.id === tabId)?.axisMode ?? 'z-up';

      try {
        await queueRef.current.enqueue(async () => {
          if (controller.signal.aborted) return;
          setIsExtractingAny(true);
          setQueuePending(queueRef.current.getPendingCount());

          try {
            updateTab(tabId, { status: 'loading', progress: 4, step: 'Preparing ZIP reader...' });
            const maxAniso = viewportRef.current?.getMaxAnisotropy() ?? 2;

            const bundle = await loadCsdiZipArchive(
              file,
              () => throttleRef.current,
              targetTabAxis,
              maxAniso,
              (prog) => {
                updateTab(tabId, {
                  status: 'loading',
                  progress: prog.percent,
                  step: prog.step,
                });
              },
              controller.signal,
              initialLoadLimit,
            );

            if (controller.signal.aborted || !runtimeMapRef.current.has(tabId)) {
              disposeModelBundle(bundle);
              return;
            }
            finalizeLoadedBundle(tabId, rt, bundle);
          } finally {
            setIsExtractingAny(false);
            setQueuePending(Math.max(0, queueRef.current.getPendingCount() - 1));
          }
        });
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        const classified = classifyRuntimeError(err, file.name, 'file-read', {
          fileSizeBytes: file.size,
          isZip64: file.size >= ZIP64_BOUNDARY_BYTES,
          engine: 'zip.js',
        });
        setTabs((prev) =>
          prev.map((t) =>
            t.id === tabId
              ? {
                  ...t,
                  status: 'error',
                  errorMessage: classified.reason,
                  fatalIssue: classified,
                  issues: [...t.issues, classified],
                  progress: 0,
                  step: '',
                }
              : t,
          ),
        );
      }
    },
    [finalizeLoadedBundle, getOrCreateRuntime, tabs, updateTab],
  );

  const loadFolderIntoTab = useCallback(
    async (tabId: string, files: File[], folderLabel?: string) => {
      if (!files.length) return;
      const existingTab = tabsRef.current.find((t) => t.id === tabId);
      if (existingTab?.status === 'restored' && existingTab.savedCamera) {
        pendingRestoreCameraRef.current.set(tabId, existingTab.savedCamera);
      }
      const rt = getOrCreateRuntime(tabId);
      rt.abortController?.abort();
      disposeModelBundle(rt.bundle);
      rt.bundle = null;
      rt.camera = null;

      const controller = new AbortController();
      rt.abortController = controller;

      const inferredLabel =
        folderLabel ||
        files.find((f) => f.webkitRelativePath)?.webkitRelativePath.split('/')[0] ||
        'Local Folder';
      const isQueued = queueRef.current.getPendingCount() > 0;
      const sourceMeta = buildSourceMetaFromFolder(files, inferredLabel);

      updateTab(tabId, {
        title: inferredLabel,
        fileName: inferredLabel,
        sourceKind: 'folder',
        sourceMeta,
        status: isQueued ? 'queued' : 'loading',
        progress: 2,
        resetProgress: true,
        step: isQueued ? 'Queued behind active scan...' : 'Scanning folder...',
        errorMessage: null,
        fatalIssue: null,
      });
      setQueuePending(queueRef.current.getPendingCount());

      const targetTabAxis = tabs.find((t) => t.id === tabId)?.axisMode ?? 'z-up';

      try {
        await queueRef.current.enqueue(async () => {
          if (controller.signal.aborted) return;
          setIsExtractingAny(true);
          setQueuePending(queueRef.current.getPendingCount());

          try {
            updateTab(tabId, {
              status: 'loading',
              progress: 4,
              step: `Scanning ${files.length} file(s)...`,
            });
            const maxAniso = viewportRef.current?.getMaxAnisotropy() ?? 2;

            const bundle = await loadCsdiFolderArchive(
              files,
              () => throttleRef.current,
              targetTabAxis,
              maxAniso,
              (prog) => {
                updateTab(tabId, {
                  status: 'loading',
                  progress: prog.percent,
                  step: prog.step,
                });
              },
              controller.signal,
              1, // Auto-load only first valid tile; keep remaining sorted tiles on demand
              inferredLabel,
            );

            if (controller.signal.aborted || !runtimeMapRef.current.has(tabId)) {
              disposeModelBundle(bundle);
              return;
            }
            finalizeLoadedBundle(tabId, rt, bundle);
          } finally {
            setIsExtractingAny(false);
            setQueuePending(Math.max(0, queueRef.current.getPendingCount() - 1));
          }
        });
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        const classified = classifyRuntimeError(err, inferredLabel, 'file-read');
        setTabs((prev) =>
          prev.map((t) =>
            t.id === tabId
              ? {
                  ...t,
                  status: 'error',
                  errorMessage: classified.reason,
                  fatalIssue: classified,
                  issues: [...t.issues, classified],
                  progress: 0,
                  step: '',
                }
              : t,
          ),
        );
      }
    },
    [finalizeLoadedBundle, getOrCreateRuntime, tabs, updateTab],
  );

  const loadUrlIntoTab = useCallback(
    async (tabId: string, url: string, titleHint: string | null) => {
      const rt = getOrCreateRuntime(tabId);
      rt.abortController?.abort();
      disposeModelBundle(rt.bundle);
      rt.bundle = null;
      rt.camera = null;

      const controller = new AbortController();
      rt.abortController = controller;

      const fallbackName =
        titleHint || decodeURIComponent((url.split('?')[0].split('/').pop() || 'shared-map.zip').trim());
      const isQueued = queueRef.current.getPendingCount() > 0;

      updateTab(tabId, {
        title: formatTileDisplayName(fallbackName),
        fileName: fallbackName,
        sourceKind: 'url',
        status: isQueued ? 'queued' : 'loading',
        progress: 2,
        resetProgress: true,
        step: isQueued ? 'Queued shared link...' : 'Opening shared link...',
        errorMessage: null,
        fatalIssue: null,
      });
      setQueuePending(queueRef.current.getPendingCount());

      try {
        await queueRef.current.enqueue(async () => {
          if (controller.signal.aborted) return;
          setIsExtractingAny(true);
          setQueuePending(queueRef.current.getPendingCount());

          try {
            const maxAniso = viewportRef.current?.getMaxAnisotropy() ?? 2;
            const { bundle, archiveName } = await loadCsdiZipFromUrl(
              url,
              titleHint,
              () => throttleRef.current,
              'z-up',
              maxAniso,
              (prog) => {
                updateTab(tabId, {
                  status: 'loading',
                  progress: prog.percent,
                  step: prog.step,
                });
              },
              controller.signal,
            );

            if (controller.signal.aborted || !runtimeMapRef.current.has(tabId)) {
              disposeModelBundle(bundle);
              return;
            }
            finalizeLoadedBundle(
              tabId,
              rt,
              bundle,
              formatTileDisplayName(archiveName),
              archiveName,
            );
          } finally {
            setIsExtractingAny(false);
            setQueuePending(Math.max(0, queueRef.current.getPendingCount() - 1));
          }
        });
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        const classified = classifyRuntimeError(err, fallbackName, 'file-read');
        setTabs((prev) =>
          prev.map((t) =>
            t.id === tabId
              ? {
                  ...t,
                  status: 'error',
                  errorMessage: classified.reason,
                  fatalIssue: classified,
                  issues: [...t.issues, classified],
                  progress: 0,
                  step: '',
                }
              : t,
          ),
        );
      }
    },
    [finalizeLoadedBundle, getOrCreateRuntime, updateTab],
  );

  // Auto-queue URL params (?url=/..., ?zip=..., ?file=...) or Web Share Target / launchQueue files on open
  useEffect(() => {
    if (startupLaunchConsumedRef.current) return;
    startupLaunchConsumedRef.current = true;

    const launchParams = parseShareLaunchParams(window.location.search);
    if (launchParams.fileUrl) {
      void loadUrlIntoTab('tab-1', launchParams.fileUrl, launchParams.title);
    }

    const winWithLaunch = window as Window & {
      launchQueue?: {
        setConsumer: (
          consumer: (params: {
            files?: Array<{
              kind?: string;
              name?: string;
              getFile?: () => Promise<File>;
            }>;
          }) => void | Promise<void>,
        ) => void;
      };
    };

    if (winWithLaunch.launchQueue && typeof winWithLaunch.launchQueue.setConsumer === 'function') {
      winWithLaunch.launchQueue.setConsumer(async (params) => {
        const handles = params?.files;
        if (!handles || handles.length === 0) return;
        const resolvedFiles: File[] = [];
        for (const h of handles) {
          if (typeof h.getFile === 'function') {
            try {
              const f = await h.getFile();
              resolvedFiles.push(f);
            } catch {
              // Ignore unreadable handle here; fallback flow handles picked files
            }
          }
        }
        if (resolvedFiles.length === 0) return;
        const targetId = activeTabRef.current?.id || 'tab-1';
        if (resolvedFiles.length === 1 && /\.zip$/i.test(resolvedFiles[0].name)) {
          void loadZipIntoTab(targetId, resolvedFiles[0], 1);
        } else {
          void loadFolderIntoTab(targetId, resolvedFiles);
        }
      });
    }
  }, [loadFolderIntoTab, loadUrlIntoTab, loadZipIntoTab]);

  const handleFilePicked = useCallback(
    (file: File | undefined) => {
      if (!file || !activeTab) return;
      void loadZipIntoTab(activeTab.id, file);
    },
    [activeTab, loadZipIntoTab],
  );

  const handleFolderPicked = useCallback(
    (fileList: FileList | File[] | null | undefined, folderLabel?: string) => {
      if (!fileList || !activeTab) return;
      const arr = Array.from(fileList);
      if (arr.length === 0) return;
      void loadFolderIntoTab(activeTab.id, arr, folderLabel);
    },
    [activeTab, loadFolderIntoTab],
  );

  const handleLoadSample = useCallback(
    async (preset: SampleTilePreset) => {
      if (!activeTab) return;
      updateTab(activeTab.id, {
        status: 'loading',
        progress: 2,
        resetProgress: true,
        step: 'Generating sample HK CSDI tile archive...',
        errorMessage: null,
      });
      const { file } = await generateSampleCsdiZip(preset);
      void loadZipIntoTab(activeTab.id, file);
    },
    [activeTab, loadZipIntoTab, updateTab],
  );

  const handleToggleAxis = useCallback(() => {
    if (!activeTab) return;
    const nextAxis: AxisMode = activeTab.axisMode === 'z-up' ? 'y-up' : 'z-up';
    updateTab(activeTab.id, { axisMode: nextAxis });

    const rt = runtimeMapRef.current.get(activeTab.id);
    if (rt?.bundle) {
      const alignment = applyAxisOrientationAndCenter(
        rt.bundle.rootGroup,
        rt.bundle.modelObject,
        nextAxis,
      );
      rt.bundle.alignmentDistance = alignment.distance;
      rt.bundle.recommendedNear = alignment.near;
      rt.bundle.recommendedFar = alignment.far;
      viewportRef.current?.resetCamera(alignment.distance, alignment.near, alignment.far);
      if (viewportRef.current) {
        rt.camera = viewportRef.current.getCameraSnapshot();
      }
    }
  }, [activeTab, updateTab]);

  const handleToggleWireframe = useCallback(() => {
    if (!activeTab) return;
    const nextWf = !activeTab.wireframe;
    updateTab(activeTab.id, { wireframe: nextWf });
    const rt = runtimeMapRef.current.get(activeTab.id);
    if (rt?.bundle) {
      viewportRef.current?.setWireframe(rt.bundle, nextWf);
    }
  }, [activeTab, updateTab]);

  const handleResetView = useCallback(() => {
    if (!activeTab) return;
    const rt = runtimeMapRef.current.get(activeTab.id);
    if (rt?.bundle && viewportRef.current) {
      viewportRef.current.resetCamera(
        rt.bundle.alignmentDistance,
        rt.bundle.recommendedNear,
        rt.bundle.recommendedFar,
      );
      rt.camera = viewportRef.current.getCameraSnapshot();
    } else {
      viewportRef.current?.resetCamera();
    }
  }, [activeTab]);

  const syncStatsFromBundle = useCallback(
    (tabId: string, bundle: LoadedModelBundle) => {
      const nextStatuses: Record<string, TileItemStatus> = {};
      const loadedIds: string[] = [];
      const loadedNames: string[] = [];
      for (const t of bundle.grouped.tiles) {
        if (bundle.failedTileIds.has(t.id)) {
          nextStatuses[t.id] = 'error';
        } else if (bundle.loadedTiles.has(t.id)) {
          nextStatuses[t.id] = 'loaded';
          loadedIds.push(t.id);
          loadedNames.push(t.objName);
        } else {
          nextStatuses[t.id] = 'unloaded';
        }
      }
      updateTab(tabId, {
        vertexCount: bundle.vertexCount,
        triangleCount: bundle.triangleCount,
        textureCount: bundle.textureCount,
        estimatedMemoryBytes: bundle.estimatedMemoryBytes,
        tileStatuses: nextStatuses,
        tileBookmarks: buildTileBookmarks(bundle.grouped.tiles, loadedIds),
        loadedTileIds: loadedIds,
        loadedTileNames: loadedNames,
        issues: [...bundle.issues],
      });
    },
    [updateTab],
  );

  const handleCancelTileLoad = useCallback((tabId: string) => {
    tileBatchAbortRef.current.get(tabId)?.abort();
    tileBatchAbortRef.current.delete(tabId);
    tileThrottledProgressRef.current.get(tabId)?.reset();
    tileThrottledProgressRef.current.delete(tabId);
    tileProgressReporterRef.current.get(tabId)?.reset();
    tileProgressReporterRef.current.delete(tabId);
    setTileLoadProgressByTab((prev) => ({ ...prev, [tabId]: null }));
    setTabs((prev) =>
      prev.map((t) => {
        if (t.id !== tabId) return t;
        const nextStatuses = { ...t.tileStatuses };
        for (const [k, v] of Object.entries(nextStatuses)) {
          if (v === 'loading') nextStatuses[k] = 'unloaded';
        }
        return { ...t, tileStatuses: nextStatuses };
      }),
    );
  }, []);

  const handleLoadTile = useCallback(
    async (
      tile: TileGroup,
      batchMeta?: { index: number; total: number; signal?: AbortSignal },
    ) => {
      if (!activeTab) return;
      const tabId = activeTab.id;
      const rt = runtimeMapRef.current.get(tabId);
      if (!rt?.bundle) return;
      const bundle = rt.bundle;

      let reporter = tileProgressReporterRef.current.get(tabId);
      let throttled = tileThrottledProgressRef.current.get(tabId);
      if (!reporter || !throttled || !batchMeta) {
        throttled?.reset();
        const nextThrottled = createThrottledProgressReporter((upd) => {
          setTileLoadProgressByTab((prev) => ({ ...prev, [tabId]: upd }));
        }, PROGRESS_THROTTLE_MS);
        throttled = nextThrottled;
        reporter = createMonotonicProgressReporter((upd) => {
          nextThrottled.report(upd);
        });
        tileThrottledProgressRef.current.set(tabId, nextThrottled);
        tileProgressReporterRef.current.set(tabId, reporter);
      }
      const singleAbort = batchMeta?.signal ? null : new AbortController();
      if (singleAbort) {
        tileBatchAbortRef.current.set(tabId, singleAbort);
      }
      const activeSignal = batchMeta?.signal ?? singleAbort?.signal;

      setTabs((prev) =>
        prev.map((t) =>
          t.id === tabId
            ? { ...t, tileStatuses: { ...t.tileStatuses, [tile.id]: 'loading' } }
            : t,
        ),
      );

      try {
        await queueRef.current.enqueue(async () => {
          if (activeSignal?.aborted) {
            throw new DOMException('Loading cancelled', 'AbortError');
          }
          setIsExtractingAny(true);
          try {
            const maxAniso = viewportRef.current?.getMaxAnisotropy() ?? 2;
            const curTab = activeTabRef.current;
            const prefix = batchMeta ? `[${batchMeta.index}/${batchMeta.total}] ` : '';
            await loadTileIntoBundle(
              bundle,
              tile,
              () => throttleRef.current,
              curTab?.axisMode ?? 'z-up',
              maxAniso,
              curTab?.wireframe ?? false,
              (sub) => {
                if (batchMeta && batchMeta.total > 0) {
                  const base = ((batchMeta.index - 1) / batchMeta.total) * 100;
                  const span = 100 / batchMeta.total;
                  const pct = Math.min(99, Math.round(base + (sub.percent / 100) * span));
                  reporter?.report({ percent: pct, step: `${prefix}${sub.step}` });
                } else {
                  reporter?.report({ percent: sub.percent, step: sub.step });
                }
              },
              activeSignal,
            );
            syncStatsFromBundle(tabId, bundle);
            enforceGpuTabWatermark(tabId);
            viewportRef.current?.requestRender();
            if (!batchMeta) {
              throttled?.flush();
              throttled?.reset();
              tileThrottledProgressRef.current.delete(tabId);
              reporter?.reset();
              tileProgressReporterRef.current.delete(tabId);
              setTileLoadProgressByTab((prev) => ({ ...prev, [tabId]: null }));
            }
          } finally {
            setIsExtractingAny(false);
            if (singleAbort && tileBatchAbortRef.current.get(tabId) === singleAbort) {
              tileBatchAbortRef.current.delete(tabId);
            }
          }
        });
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') {
          setTabs((prev) =>
            prev.map((t) =>
              t.id === tabId
                ? { ...t, tileStatuses: { ...t.tileStatuses, [tile.id]: 'unloaded' } }
                : t,
            ),
          );
          return;
        }
        const classified = {
          ...classifyRuntimeError(err, tile.objName, 'tile-load', {
            fileSizeBytes: bundle.archiveBytes,
            isZip64: bundle.isZip64,
            engine: bundle.zipEngine,
          }),
          tileId: tile.id,
        };
        bundle.failedTileIds.add(tile.id);
        bundle.issues.push(classified);
        setTabs((prev) =>
          prev.map((t) =>
            t.id === tabId
              ? {
                  ...t,
                  tileStatuses: { ...t.tileStatuses, [tile.id]: 'error' },
                  issues: [...bundle.issues],
                }
              : t,
          ),
        );
        if (!batchMeta) {
          throttled?.reset();
          tileThrottledProgressRef.current.delete(tabId);
          reporter?.reset();
          tileProgressReporterRef.current.delete(tabId);
          setTileLoadProgressByTab((prev) => ({ ...prev, [tabId]: null }));
        }
      }
    },
    [activeTab, enforceGpuTabWatermark, syncStatsFromBundle],
  );

  const handleQuickPreviewTile = useCallback(
    async (tile: TileGroup) => {
      if (!activeTab) return;
      const tabId = activeTab.id;
      const rt = runtimeMapRef.current.get(tabId);
      if (!rt?.bundle) return;
      const bundle = rt.bundle;

      setTabs((prev) =>
        prev.map((t) =>
          t.id === tabId
            ? { ...t, previewingTileIds: { ...t.previewingTileIds, [tile.id]: true } }
            : t,
        ),
      );

      try {
        const stats = await quickPreviewTileInBundle(bundle, tile);
        setTabs((prev) =>
          prev.map((t) => {
            if (t.id !== tabId) return t;
            const nextPreviewing = { ...t.previewingTileIds };
            delete nextPreviewing[tile.id];
            return {
              ...t,
              previewingTileIds: nextPreviewing,
              quickStatsByTileId: { ...t.quickStatsByTileId, [tile.id]: stats },
            };
          }),
        );
      } catch (err) {
        const classified = {
          ...classifyRuntimeError(err, tile.objName, 'tile-load', {
            fileSizeBytes: bundle.archiveBytes,
            isZip64: bundle.isZip64,
            engine: bundle.zipEngine,
          }),
          tileId: tile.id,
        };
        bundle.issues.push(classified);
        setTabs((prev) =>
          prev.map((t) => {
            if (t.id !== tabId) return t;
            const nextPreviewing = { ...t.previewingTileIds };
            delete nextPreviewing[tile.id];
            return {
              ...t,
              previewingTileIds: nextPreviewing,
              issues: [...bundle.issues],
            };
          }),
        );
      }
    },
    [activeTab],
  );

  const handleUnloadTile = useCallback(
    (tile: TileGroup) => {
      if (!activeTab) return;
      const rt = runtimeMapRef.current.get(activeTab.id);
      if (!rt?.bundle) return;
      disposeLoadedTile(rt.bundle, tile.id);
      syncStatsFromBundle(activeTab.id, rt.bundle);
      viewportRef.current?.requestRender();
    },
    [activeTab, syncStatsFromBundle],
  );

  const handleJumpToTile = useCallback(
    async (tile: TileGroup) => {
      if (!activeTab) return;
      const rt = runtimeMapRef.current.get(activeTab.id);
      if (!rt?.bundle || !viewportRef.current) return;
      if (!rt.bundle.loadedTiles.has(tile.id)) {
        await handleLoadTile(tile);
      }
      const box = getTileWorldBounds(rt.bundle, tile.id);
      if (box) {
        viewportRef.current.focusOnBox(box);
        rt.camera = viewportRef.current.getCameraSnapshot();
      }
    },
    [activeTab, handleLoadTile],
  );

  const handleLoadAllTiles = useCallback(async () => {
    if (!activeTab) return;
    const tabId = activeTab.id;
    const rt = runtimeMapRef.current.get(tabId);
    if (!rt?.bundle) return;

    const pendingTiles = activeTab.tiles.filter((tile) => !rt.bundle!.loadedTiles.has(tile.id));
    if (pendingTiles.length === 0) return;

    tileBatchAbortRef.current.get(tabId)?.abort();
    const batchController = new AbortController();
    tileBatchAbortRef.current.set(tabId, batchController);

    const total = activeTab.tiles.length;
    const alreadyLoaded = total - pendingTiles.length;
    const reporter = createMonotonicProgressReporter((upd) => {
      setTileLoadProgressByTab((prev) => ({ ...prev, [tabId]: upd }));
    });
    tileProgressReporterRef.current.set(tabId, reporter);

    try {
      for (let i = 0; i < pendingTiles.length; i++) {
        if (batchController.signal.aborted) break;
        const tile = pendingTiles[i];
        await handleLoadTile(tile, {
          index: alreadyLoaded + i + 1,
          total,
          signal: batchController.signal,
        });
      }
      if (!batchController.signal.aborted) {
        reporter.report({
          percent: 99,
          step: `[${total}/${total}] [merge] Finalizing scene hierarchy & global bounding box...`,
        });
        reporter.report({
          percent: 100,
          step: `[${total}/${total}] [ready] Ready`,
        });
      }
    } finally {
      if (tileBatchAbortRef.current.get(tabId) === batchController) {
        tileBatchAbortRef.current.delete(tabId);
      }
      setTimeout(() => {
        setTileLoadProgressByTab((prev) =>
          prev[tabId]?.percent === 100 || batchController.signal.aborted
            ? { ...prev, [tabId]: null }
            : prev,
        );
      }, 600);
    }
  }, [activeTab, handleLoadTile]);

  const handleUnloadAllTiles = useCallback(() => {
    if (!activeTab) return;
    const rt = runtimeMapRef.current.get(activeTab.id);
    if (!rt?.bundle) return;
    for (const id of Array.from(rt.bundle.loadedTiles.keys())) {
      disposeLoadedTile(rt.bundle, id);
    }
    syncStatsFromBundle(activeTab.id, rt.bundle);
    viewportRef.current?.requestRender();
  }, [activeTab, syncStatsFromBundle]);

  const handleSortModeChange = useCallback(
    (mode: TileSortMode) => {
      if (!activeTab) return;
      updateTab(activeTab.id, { sortMode: mode });
    },
    [activeTab, updateTab],
  );

  const handleClearIssues = useCallback(() => {
    if (!activeTab) return;
    const rt = runtimeMapRef.current.get(activeTab.id);
    if (rt?.bundle) {
      rt.bundle.issues = [];
    }
    updateTab(activeTab.id, { issues: [] });
  }, [activeTab, updateTab]);

  const handleContextLost = useCallback((tabId: string) => {
    const issue = classifyRuntimeError(
      new Error('WebGL context lost'),
      activeTabRef.current?.fileName || '3D Viewport',
      'webgl',
    );
    const rt = runtimeMapRef.current.get(tabId);
    if (rt?.bundle) {
      rt.bundle.issues.push(issue);
    }
    setTabs((prev) =>
      prev.map((t) => (t.id === tabId ? { ...t, issues: [...t.issues, issue] } : t)),
    );
  }, []);

  const handleCopyFatalLog = useCallback(async () => {
    if (!activeTab) return;
    const text = formatErrorLogForCopy(
      activeTab.issues.length > 0
        ? activeTab.issues
        : activeTab.fatalIssue
          ? [activeTab.fatalIssue]
          : [],
      activeTab.fileName,
    );
    try {
      await navigator.clipboard.writeText(text);
      setCopiedFatal(true);
      setTimeout(() => setCopiedFatal(false), 1800);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        setCopiedFatal(true);
        setTimeout(() => setCopiedFatal(false), 1800);
      } finally {
        document.body.removeChild(ta);
      }
    }
  }, [activeTab]);

  const appendPickerIssue = useCallback(
    (
      severity: 'error' | 'warning',
      code: IssueCode,
      kind: 'zip' | 'folder',
      title: string,
      reason: string,
      suggestion: string,
      detail?: string,
    ) => {
      const issue = createDiagnosticIssue({
        severity,
        code,
        tileName: kind === 'folder' ? '資料夾選擇器' : 'ZIP 檔案選擇器',
        title,
        reason,
        suggestion,
        detail,
      });
      const current = activeTabRef.current;
      if (current) {
        const rt = runtimeMapRef.current.get(current.id);
        if (rt?.bundle) {
          rt.bundle.issues.push(issue);
        }
        setTabs((prev) =>
          prev.map((t) =>
            t.id === current.id ? { ...t, issues: [...t.issues, issue] } : t,
          ),
        );
      }
      setPickerFeedback({
        severity,
        message: `${title}：${reason}`,
        detail: detail || suggestion,
      });
    },
    [],
  );

  const validatePickerInput = useCallback(
    (kind: 'zip' | 'folder'): HTMLInputElement | null => {
      const input = kind === 'folder' ? folderInputRef.current : fileInputRef.current;
      if (!input || !input.isConnected) {
        appendPickerIssue(
          'error',
          'FILE_PICKER_UNAVAILABLE',
          kind,
          '無法開啟檔案選擇器',
          '檔案輸入元件尚未掛載或已遺失（ref 為空）。',
          '請重新整理頁面後再試，或直接將檔案／資料夾拖放至視窗內。',
        );
        return null;
      }
      if (input.disabled) {
        appendPickerIssue(
          'error',
          'FILE_PICKER_DISABLED',
          kind,
          '檔案選擇器目前被停用',
          '輸入元件目前處於 disabled 狀態，無法開啟系統揀檔視窗。',
          '請等待目前解壓完成後再試，或重新整理頁面。',
        );
        return null;
      }
      try {
        input.value = '';
      } catch (err) {
        const raw = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
        appendPickerIssue(
          'error',
          'FILE_PICKER_TRIGGER_FAILED',
          kind,
          '重設檔案選擇器失敗',
          '瀏覽器拒絕重設檔案輸入欄。',
          '請嘗試重新點擊按鈕或改用拖放匯入。',
          raw,
        );
        return null;
      }
      if (kind === 'folder') {
        const supportsDir =
          'webkitdirectory' in input ||
          'directory' in (input as HTMLInputElement & { directory?: unknown });
        if (!supportsDir) {
          appendPickerIssue(
            'warning',
            'FOLDER_PICKER_UNSUPPORTED',
            kind,
            '此瀏覽器未完整支援資料夾選擇',
            '偵測到目前瀏覽器缺乏 webkitdirectory 支援，撳「選擇資料夾」可能無反應或變成單檔選擇。',
            '建議於手機改選已壓縮嘅 .zip 檔，或使用 Android Chrome 桌面／最新瀏覽器。',
          );
          return input;
        }
      }
      setTimeout(() => {
        setPickerFeedback({
          severity: 'info',
          message:
            kind === 'folder'
              ? '已觸發資料夾選擇器，請於系統視窗揀選 CSDI 資料夾…'
              : '已觸發 .zip 檔案選擇器，請於系統視窗揀選壓縮檔…',
        });
      }, 0);
      return input;
    },
    [appendPickerIssue],
  );

  const handlePickerLabelClick = useCallback(
    (kind: 'zip' | 'folder', e: { preventDefault: () => void }) => {
      const input = validatePickerInput(kind);
      if (!input || !input.isConnected || input.disabled) {
        e.preventDefault();
      }
    },
    [validatePickerInput],
  );

  const triggerFilePickerProgrammatic = useCallback(
    (kind: 'zip' | 'folder') => {
      const input = validatePickerInput(kind);
      if (!input) return;
      try {
        input.click();
      } catch (err) {
        const raw = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
        appendPickerIssue(
          'error',
          'FILE_PICKER_TRIGGER_FAILED',
          kind,
          '無法彈出系統檔案選擇器',
          '瀏覽器阻止或拋出了檔案選擇器觸發例外。',
          '請改為直接點按「選擇 .zip／選擇資料夾」標籤按鈕，或使用拖放匯入。',
          raw,
        );
      }
    },
    [appendPickerIssue, validatePickerInput],
  );

  const handlePickerKeyDown = useCallback(
    (kind: 'zip' | 'folder', e: React.KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        triggerFilePickerProgrammatic(kind);
      }
    },
    [triggerFilePickerProgrammatic],
  );

  useEffect(() => {
    const zipEl = fileInputRef.current;
    const folderEl = folderInputRef.current;
    const onZipCancel = () => {
      setPickerFeedback({
        severity: 'info',
        message: '已取消選擇 .zip 檔案。',
      });
    };
    const onFolderCancel = () => {
      setPickerFeedback({
        severity: 'info',
        message: '已取消選擇資料夾。',
      });
    };
    zipEl?.addEventListener('cancel', onZipCancel);
    folderEl?.addEventListener('cancel', onFolderCancel);
    return () => {
      zipEl?.removeEventListener('cancel', onZipCancel);
      folderEl?.removeEventListener('cancel', onFolderCancel);
    };
  }, []);

  const sortedActiveTiles = useMemo(
    () => (activeTab ? sortTileGroups(activeTab.tiles, activeTab.sortMode) : []),
    [activeTab],
  );

  const activeErrorCount = useMemo(
    () => activeTab?.issues.filter((i) => i.severity === 'error').length ?? 0,
    [activeTab],
  );
  const activeWarningCount = useMemo(
    () => activeTab?.issues.filter((i) => i.severity === 'warning').length ?? 0,
    [activeTab],
  );

  const handleExportStandaloneHtml = useCallback(() => {
    const html = buildStandaloneSingleFileHtml();
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'csdi-3d-map-viewer.html';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, []);

  const currentBundle = activeTab ? runtimeMapRef.current.get(activeTab.id)?.bundle ?? null : null;

  return (
    <div
      className="flex flex-col h-full w-full bg-slate-950 text-slate-100 select-none"
      data-active-tab={activeTab?.id}
      data-tab-status={activeTab?.status}
      data-tab-count={tabs.length}
    >
      {/* Top Tab Bar & Telemetry Strip */}
      <header className="shrink-0 bg-slate-900 border-b border-white/10 z-20">
        <div className="flex flex-col md:flex-row md:items-center gap-1.5 px-2.5 sm:px-3 py-1.5">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <div
              className="flex items-center gap-1.5 overflow-x-auto tab-scrollbar min-w-0 flex-1"
              role="tablist"
              aria-label="Open 3D Map Tabs"
            >
              {tabs.map((tab) => {
                const isActive = tab.id === activeTab?.id;
                return (
                  <div
                    key={tab.id}
                    className={`flex items-center rounded-lg border transition-colors shrink-0 ${
                      isActive
                        ? 'bg-slate-800 border-sky-500/60 text-slate-50'
                        : 'bg-slate-900/60 border-white/5 text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                    }`}
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => handleSelectTab(tab.id)}
                      className="min-h-[38px] px-2.5 sm:px-3 text-xs font-medium whitespace-nowrap flex items-center gap-1.5 cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400 rounded-l-lg"
                    >
                      <Layers className="w-3.5 h-3.5 text-sky-400 shrink-0" aria-hidden="true" />
                      <span className="max-w-[110px] sm:max-w-[140px] truncate">{tab.title}</span>
                      {tab.status === 'loading' && (
                        <span className="font-mono-tabular text-[11px] text-sky-400">
                          {tab.progress}%
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCloseTab(tab.id)}
                      aria-label={`Close ${tab.title}`}
                      className="min-h-[38px] min-w-[32px] flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 rounded-r-lg cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              onClick={handleAddTab}
              className="min-h-[38px] px-2.5 sm:px-3 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold whitespace-nowrap shrink-0 flex items-center gap-1 cursor-pointer transition-colors"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>New Tab</span>
            </button>
          </div>

          <div className="flex items-center justify-between md:justify-end gap-1.5 shrink-0">
            <PwaInstallButton
              isInstallable={isInstallable}
              isInstalled={isInstalled}
              isIOS={isIOS}
              onInstall={install}
            />
            <button
              type="button"
              onClick={handleKeepCurrentOnly}
              disabled={tabs.length <= 1}
              className="min-h-[36px] sm:min-h-[38px] px-2.5 sm:px-3 rounded-lg border border-white/10 bg-slate-800/80 hover:bg-slate-800 disabled:opacity-40 text-xs font-medium text-slate-200 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              Keep Current
            </button>
            <button
              type="button"
              onClick={handleReleaseAll}
              className="min-h-[36px] sm:min-h-[38px] px-2.5 sm:px-3 rounded-lg border border-red-500/30 bg-red-950/30 hover:bg-red-950/50 text-xs font-medium text-red-200 whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Release All</span>
            </button>
            <button
              type="button"
              onClick={handleExportStandaloneHtml}
              aria-label="Export standalone HTML"
              className="min-h-[36px] sm:min-h-[38px] px-2.5 sm:px-3 rounded-lg border border-white/10 bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-100 whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Download className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
              <span>Export .html</span>
            </button>
          </div>
        </div>

        {/* Clean Tabular Telemetry & Loading Mode Strip */}
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-2.5 sm:px-3 py-1 border-t border-white/10 bg-slate-950/60 text-[11px] sm:text-xs text-slate-400 font-mono-tabular">
          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
            <OfflineBadge isOnline={isOnline} />
            <span className="text-slate-200 whitespace-nowrap">Tier: {deviceProfile.tier}</span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span data-testid="fps-readout" className="whitespace-nowrap">FPS: {fps}</span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <label htmlFor="loading-mode-select" className="sr-only">
              Loading Mode
            </label>
            <select
              id="loading-mode-select"
              value={modeSetting}
              onChange={(e) => setModeSetting(e.target.value as LoadingModeSetting)}
              className="bg-slate-800 text-slate-100 border border-white/10 rounded-md px-1.5 sm:px-2 py-0.5 text-[11px] sm:text-xs min-h-[28px] max-w-[175px] sm:max-w-none cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400"
            >
              <option value="auto">Auto ({throttleConfig.mode === 'power-save' ? 'Power Save' : throttleConfig.label})</option>
              <option value="power-save">Power Save (Anti-Crash)</option>
              <option value="balanced">Balanced</option>
              <option value="turbo">Turbo</option>
            </select>
            {queuePending > 0 && (
              <>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span className="text-sky-400 whitespace-nowrap">Queue: {queuePending}</span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 whitespace-nowrap" data-testid="model-stats">
            {activeTab?.status === 'ready' ? (
              <>
                {(activeTab.archiveBytes ?? 0) > 0 && (
                  <>
                    <span className="text-sky-300">
                      {formatBytes(activeTab.archiveBytes ?? 0)}
                      {activeTab.isZip64 ? ' · ZIP64' : ''}
                    </span>
                    <span aria-hidden="true" className="text-slate-600">·</span>
                  </>
                )}
                <span>Verts: {activeTab.vertexCount.toLocaleString()}</span>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span>Mem: {formatBytes(activeTab.estimatedMemoryBytes)}</span>
                <span aria-hidden="true" className="text-slate-600 hidden sm:inline">·</span>
                <span className="hidden sm:inline">Textures: {activeTab.textureCount}</span>
              </>
            ) : activeTab?.status === 'restored' ? (
              <span className="text-sky-300 hidden sm:inline">已還原上次書籤紀錄</span>
            ) : (
              <span className="hidden sm:inline">No tile loaded in active tab</span>
            )}
            <CacheStatusControl
              isOnline={isOnline}
              cacheStatus={cacheStatus}
              persistedBytes={persistedBytes}
              persistedTabCount={tabs.length}
              lastSavedAt={lastSavedAt}
              onRefresh={refreshCacheStatus}
              onClearCaches={clearOfflineCaches}
              onClearSavedState={handleClearSavedState}
              onCheckUpdates={checkForUpdates}
              onApplyUpdate={applyUpdateAndReload}
              onForceRefresh={forceRefreshApp}
            />
          </div>
        </div>
      </header>

      {/* Main 3D Stage */}
      <main
        className="relative flex-1 overflow-hidden bg-[#090d16]"
        onDragOver={(e) => {
          e.preventDefault();
          setIsDraggingOver(true);
        }}
        onDragLeave={() => setIsDraggingOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDraggingOver(false);
          const dt = e.dataTransfer;
          void (async () => {
            try {
              const result = await collectFilesFromDataTransfer(dt);
              if (result.files.length === 0) return;
              if (result.isFolder) {
                handleFolderPicked(result.files, result.folderName);
              } else {
                handleFilePicked(result.files[0]);
              }
            } catch (err) {
              if (activeTab) {
                const classified = classifyRuntimeError(err, 'Dropped Folder', 'file-read');
                setTabs((prev) =>
                  prev.map((t) =>
                    t.id === activeTab.id
                      ? {
                          ...t,
                          status: 'error',
                          sourceKind: 'folder',
                          errorMessage: classified.reason,
                          fatalIssue: classified,
                          issues: [...t.issues, classified],
                          progress: 0,
                          step: '',
                        }
                      : t,
                  ),
                );
              }
            }
          })();
        }}
      >
        <ViewportCanvas
          activeTabId={activeTab?.id ?? 'tab-1'}
          activeBundle={currentBundle}
          axisMode={activeTab?.axisMode ?? 'z-up'}
          wireframe={activeTab?.wireframe ?? false}
          ambientIntensity={ambientIntensity}
          isSoftwareGl={isSoftwareGl}
          onViewportReady={handleViewportReady}
          onFpsSample={setFps}
          onCameraMoved={handleCameraMoved}
          onContextLost={handleContextLost}
        />

        <input
          id={ZIP_INPUT_ID}
          ref={fileInputRef}
          type="file"
          accept=".zip,application/zip,application/x-zip-compressed"
          data-testid="zip-file-input"
          aria-hidden="true"
          tabIndex={-1}
          className="sr-only"
          style={{
            position: 'fixed',
            top: '-10000px',
            left: '-10000px',
            width: '1px',
            height: '1px',
            opacity: 0,
            overflow: 'hidden',
          }}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) {
              setPickerFeedback(null);
              handleFilePicked(file);
            } else {
              setPickerFeedback({
                severity: 'warning',
                message: '未選取任何 .zip 檔案，請再試一次。',
              });
            }
          }}
        />

        <input
          id={FOLDER_INPUT_ID}
          ref={folderInputRef}
          type="file"
          multiple
          data-testid="folder-file-input"
          aria-hidden="true"
          tabIndex={-1}
          {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
          className="sr-only"
          style={{
            position: 'fixed',
            top: '-10000px',
            left: '-10000px',
            width: '1px',
            height: '1px',
            opacity: 0,
            overflow: 'hidden',
          }}
          onChange={(e) => {
            const files = e.target.files ? Array.from(e.target.files) : [];
            e.target.value = '';
            if (files.length > 0) {
              setPickerFeedback(null);
              handleFolderPicked(files);
            } else {
              setPickerFeedback({
                severity: 'warning',
                message: '所選資料夾內沒有檔案，或瀏覽器未回傳資料夾內容。',
              });
            }
          }}
        />

        {/* Collapsed Guide Floating Bar (Allows full 3D viewport inspection and quick action) */}
        {activeTab?.status === 'empty' && emptyGuideCollapsed && !isDraggingOver && (
          <div
            data-testid="collapsed-guide-bar"
            className="absolute top-4 left-1/2 -translate-x-1/2 z-25 pointer-events-auto flex items-center gap-2 px-3.5 py-1.5 rounded-full border border-sky-500/40 bg-slate-900/95 shadow-2xl text-xs font-medium text-slate-200"
          >
            <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" aria-hidden="true" />
            <span className="text-slate-300">尚未載入圖塊</span>
            <span className="text-slate-600">|</span>
            <button
              type="button"
              onClick={() => setEmptyGuideCollapsed(false)}
              className="text-sky-400 hover:text-sky-300 flex items-center gap-1 cursor-pointer font-semibold transition-colors"
              title="展開引導卡以檢視詳細指引與範例"
              aria-label="展開引導卡"
              data-testid="expand-guide-btn"
            >
              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              <span>展開引導卡</span>
            </button>
            <span className="text-slate-600">|</span>
            <label
              htmlFor={ZIP_INPUT_ID}
              role="button"
              tabIndex={0}
              onClick={(e) => handlePickerLabelClick('zip', e)}
              onKeyDown={(e) => handlePickerKeyDown('zip', e)}
              className="text-sky-300 hover:text-sky-100 flex items-center gap-1 cursor-pointer transition-colors"
              title="選擇 .zip"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span>.zip</span>
            </label>
            <label
              htmlFor={FOLDER_INPUT_ID}
              role="button"
              tabIndex={0}
              onClick={(e) => handlePickerLabelClick('folder', e)}
              onKeyDown={(e) => handlePickerKeyDown('folder', e)}
              className="text-sky-300 hover:text-sky-100 flex items-center gap-1 cursor-pointer transition-colors"
              title="選擇資料夾"
            >
              <FolderOpen className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
              <span>資料夾</span>
            </label>
          </div>
        )}

        {/* Empty Tab Dropzone Card */}
        {activeTab?.status === 'empty' && (!emptyGuideCollapsed || isDraggingOver) && (
          <div className="absolute inset-0 z-20 pointer-events-none flex flex-col items-center justify-center p-4 pb-28 sm:pb-24 overflow-y-auto">
            {/* Non-blocking background tint */}
            <div className="absolute inset-0 bg-slate-950/70 pointer-events-none" />

            <div
              className={`relative z-10 pointer-events-auto w-full max-w-lg rounded-2xl border border-dashed p-6 sm:p-8 text-center transition-colors shadow-2xl ${
                isDraggingOver
                  ? 'border-sky-400 bg-sky-950/40'
                  : 'border-slate-700 bg-slate-900/95'
              }`}
            >
              {/* Collapse button on top-right */}
              <div className="absolute top-3.5 right-3.5 flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setEmptyGuideCollapsed(true)}
                  className="px-2.5 py-1 rounded-lg border border-white/10 bg-slate-800/80 hover:bg-slate-700 text-xs font-medium text-slate-300 hover:text-slate-100 flex items-center gap-1 cursor-pointer transition-colors"
                  title="收合引導卡以檢視 3D 視埠與網格"
                  aria-label="收合引導卡"
                  data-testid="collapse-guide-btn"
                >
                  <EyeOff className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  <span>收合引導卡</span>
                </button>
              </div>

              <div className="mx-auto mb-4 w-12 h-12 rounded-xl bg-slate-800 border border-white/10 flex items-center justify-center">
                <FileArchive className="w-6 h-6 text-sky-400" aria-hidden="true" />
              </div>
              <h1 className="text-lg sm:text-xl font-semibold text-slate-50 tracking-tight mb-2">
                開啟 HK CSDI 3D 地圖（.zip / 資料夾）
              </h1>
              <p className="text-sm text-slate-400 leading-relaxed mb-6">
                直接開啟 CSDI .zip 壓縮檔或已解壓多層資料夾（如 11-SE-20A/11-SE-20A-1/...）。自動略過快取與垃圾檔並按圖塊（Tile）編號排序。
              </p>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 mb-4">
                <label
                  htmlFor={ZIP_INPUT_ID}
                  role="button"
                  tabIndex={0}
                  onClick={(e) => handlePickerLabelClick('zip', e)}
                  onKeyDown={(e) => handlePickerKeyDown('zip', e)}
                  data-testid="pick-zip-btn"
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 active:bg-sky-300 text-slate-950 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer select-none touch-manipulation transition-colors"
                >
                  <Upload className="w-4 h-4" aria-hidden="true" />
                  <span>選擇 .zip</span>
                </label>
                <label
                  htmlFor={FOLDER_INPUT_ID}
                  role="button"
                  tabIndex={0}
                  onClick={(e) => handlePickerLabelClick('folder', e)}
                  onKeyDown={(e) => handlePickerKeyDown('folder', e)}
                  data-testid="pick-folder-btn"
                  className="min-h-[44px] px-5 py-2.5 rounded-xl border border-sky-500/50 bg-sky-950/40 hover:bg-sky-900/60 active:bg-sky-900 text-sky-100 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer select-none touch-manipulation transition-colors"
                >
                  <FolderOpen className="w-4 h-4 text-sky-400" aria-hidden="true" />
                  <span>選擇資料夾</span>
                </label>
              </div>

              {pickerFeedback && (
                <div
                  data-testid="picker-feedback-banner"
                  role="status"
                  className={`mb-5 rounded-xl border px-3.5 py-2.5 text-left text-xs leading-relaxed ${
                    pickerFeedback.severity === 'error'
                      ? 'border-red-500/45 bg-red-950/50 text-red-100'
                      : pickerFeedback.severity === 'warning'
                        ? 'border-amber-500/45 bg-amber-950/45 text-amber-100'
                        : 'border-sky-500/40 bg-sky-950/45 text-sky-100'
                  }`}
                >
                  <div className="font-medium">{pickerFeedback.message}</div>
                  {pickerFeedback.detail && (
                    <div className="mt-1 text-[11px] opacity-85 break-words">{pickerFeedback.detail}</div>
                  )}
                  {activeTab.issues.length > 0 && (
                    <button
                      type="button"
                      onClick={() => updateTab(activeTab.id, { drawerOpen: true, drawerView: 'log' })}
                      className="mt-1.5 underline text-[11px] font-semibold cursor-pointer"
                    >
                      查看異常／錯誤記錄 ({activeTab.issues.length})
                    </button>
                  )}
                </div>
              )}

              <div className="pt-4 border-t border-white/10">
                <p className="text-xs text-slate-400 mb-3">
                  Or inspect a built-in HK1980 coordinate sample tile:
                </p>
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleLoadSample('north-point')}
                    className="min-h-[44px] px-4 py-2 rounded-lg border border-white/10 bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer transition-colors"
                  >
                    Sample: North Point (11-SE-2C)
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleLoadSample('chai-wan')}
                    className="min-h-[44px] px-4 py-2 rounded-lg border border-white/10 bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer transition-colors"
                  >
                    Sample: Chai Wan (11-SE-24A)
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Loading / Queued Progress Overlay */}
        {(activeTab?.status === 'loading' || activeTab?.status === 'queued') && (
          <div className="absolute inset-0 z-45 flex items-center justify-center p-4 pb-[calc(11rem+env(safe-area-inset-bottom))] sm:pb-8 overflow-y-auto bg-slate-950/85">
            <div className="w-full max-w-md rounded-2xl border border-white/10 bg-slate-900 p-6 text-center shadow-2xl">
              <h2 className="text-base font-semibold text-slate-100 mb-1 truncate">
                {activeTab.title}
              </h2>
              <p className="text-xs text-slate-400 mb-4 break-words" data-testid="progress-step">
                {activeTab.step || 'Processing...'}
              </p>
              <div className="w-full h-2.5 rounded-full bg-slate-800 overflow-hidden mb-2">
                <div
                  className="h-full bg-sky-500 transition-all duration-150"
                  style={{ width: `${activeTab.progress}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-xs text-slate-400 font-mono-tabular mb-4">
                <span>{throttleConfig.label}</span>
                <span>{activeTab.progress}%</span>
              </div>
              <button
                type="button"
                data-testid="loading-cancel-btn"
                onClick={() => {
                  const rt = runtimeMapRef.current.get(activeTab.id);
                  rt?.abortController?.abort();
                  updateTab(activeTab.id, {
                    status: 'empty',
                    progress: 0,
                    resetProgress: true,
                    step: '',
                    errorMessage: null,
                  });
                }}
                className="min-h-[44px] px-5 rounded-lg border border-white/15 bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-100 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Error Overlay */}
        {activeTab?.status === 'error' && (
          <div className="absolute inset-0 z-25 flex items-center justify-center p-4 bg-slate-950/90 overflow-y-auto">
            <div
              data-testid="fatal-error-card"
              className="w-full max-w-lg rounded-2xl border border-red-500/40 bg-slate-900 p-6 text-left shadow-2xl space-y-4"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="min-w-0">
                  <h2 className="text-base font-semibold text-red-300">
                    {activeTab.fatalIssue?.title || '無法載入 ZIP 壓縮檔'}
                  </h2>
                  <p className="mt-0.5 text-xs font-mono-tabular text-sky-300 break-all">
                    對象：{activeTab.fatalIssue?.tileName || activeTab.fileName || activeTab.title}
                    {(activeTab.archiveBytes ?? activeTab.sourceMeta?.sizeBytes ?? 0) > 0
                      ? ` · ${formatBytes(activeTab.archiveBytes ?? activeTab.sourceMeta?.sizeBytes ?? 0)}`
                      : ''}
                    {activeTab.isZip64 ? ' · ZIP64' : ''}
                  </p>
                </div>
              </div>

              <div className="rounded-xl bg-slate-950/70 border border-white/10 p-3.5 space-y-2 text-xs leading-relaxed">
                <div className="text-slate-200">
                  <span className="font-semibold text-slate-400">原因：</span>
                  {activeTab.fatalIssue?.reason || activeTab.errorMessage}
                </div>
                {activeTab.fatalIssue?.suggestion && (
                  <div className="text-slate-200">
                    <span className="font-semibold text-slate-400">建議處理：</span>
                    {activeTab.fatalIssue.suggestion}
                  </div>
                )}
                {activeTab.fatalIssue?.detail && (
                  <div className="pt-1 border-t border-white/10 text-[11px] font-mono-tabular text-slate-400 break-all whitespace-pre-wrap">
                    {activeTab.fatalIssue.detail}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyFatalLog()}
                  data-testid="fatal-copy-log-btn"
                  className="min-h-[42px] px-3.5 rounded-xl border border-white/10 bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedFatal ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-300" aria-hidden="true" />
                      <span>已複製記錄</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>複製錯誤記錄 ({activeTab.issues.length})</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => updateTab(activeTab.id, { status: 'empty', errorMessage: null, fatalIssue: null })}
                  className="min-h-[42px] px-3.5 rounded-xl border border-white/10 bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
                >
                  返回
                </button>
                <label
                  htmlFor={activeTab.sourceKind === 'folder' ? FOLDER_INPUT_ID : ZIP_INPUT_ID}
                  role="button"
                  tabIndex={0}
                  onClick={(e) =>
                    handlePickerLabelClick(activeTab.sourceKind === 'folder' ? 'folder' : 'zip', e)
                  }
                  onKeyDown={(e) =>
                    handlePickerKeyDown(activeTab.sourceKind === 'folder' ? 'folder' : 'zip', e)
                  }
                  data-testid="fatal-repick-btn"
                  className="min-h-[42px] px-4 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold flex items-center justify-center cursor-pointer select-none touch-manipulation"
                >
                  {activeTab.fatalIssue?.code === 'FILE_PERMISSION_LOST' ||
                  activeTab.fatalIssue?.code === 'FILE_READ_ERROR'
                    ? '重新授權此資料夾／檔案'
                    : activeTab.sourceKind === 'folder'
                      ? '選擇其他資料夾'
                      : '選擇其他 .zip'}
                </label>
              </div>
            </div>
          </div>
        )}

        {/* Restored Session Bookmark Card (Re-authorize local file/folder without bloating IndexedDB) */}
        {activeTab?.status === 'restored' && (
          <div className="absolute inset-0 z-20 flex items-center justify-center p-4 bg-slate-950/88 overflow-y-auto">
            <div
              data-testid="restored-tab-card"
              className="w-full max-w-lg rounded-2xl border border-sky-500/40 bg-slate-900 p-6 text-left shadow-2xl space-y-4"
            >
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center shrink-0">
                  <FileArchive className="w-5 h-5 text-sky-400" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-base font-semibold text-slate-100">
                    已還原上次工作階段（請重新授權／掛載本機檔案）
                  </h2>
                  <p className="mt-0.5 text-xs font-mono-tabular text-sky-300 break-all">
                    {activeTab.sourceMeta?.name || activeTab.fileName || activeTab.title}
                  </p>
                </div>
              </div>

              <div className="rounded-xl bg-slate-950/75 border border-white/10 p-3.5 text-xs space-y-1.5 font-mono-tabular">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-400">類型 / 大小</span>
                  <span className="text-slate-200">
                    {activeTab.sourceKind === 'folder' ? '本機資料夾' : '本機 .zip'} ·{' '}
                    {formatBytes(activeTab.sourceMeta?.sizeBytes ?? 0)}
                    {activeTab.sourceMeta?.fileCount && activeTab.sourceMeta.fileCount > 1
                      ? ` (${activeTab.sourceMeta.fileCount} 檔)`
                      : ''}
                  </span>
                </div>
                {activeTab.sourceMeta?.relativePath && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-400 shrink-0">相對路徑</span>
                    <span className="text-slate-300 truncate">{activeTab.sourceMeta.relativePath}</span>
                  </div>
                )}
                {activeTab.sourceMeta?.lastModified ? (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-400">最後修改</span>
                    <span className="text-slate-300">
                      {formatSavedTimestamp(activeTab.sourceMeta.lastModified)}
                    </span>
                  </div>
                ) : null}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-400">上次設定</span>
                  <span className="text-slate-200">
                    {activeTab.axisMode === 'z-up' ? 'Z-Up' : 'Y-Up'} · {activeTab.sortMode}
                    {activeTab.savedCamera ? ' · 已存相機視角' : ''}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-400">已載入 Tile / 記錄</span>
                  <span className="text-emerald-300">
                    {activeTab.loadedTileIds.length}/{activeTab.tileBookmarks.length} Tile ·{' '}
                    {activeTab.issues.length} 則記錄
                  </span>
                </div>
                {activeTab.loadedTileNames.length > 0 && (
                  <div className="pt-1.5 border-t border-white/10 text-[11px] text-slate-400 truncate">
                    上次開啟：{activeTab.loadedTileNames.slice(0, 4).join(', ')}
                    {activeTab.loadedTileNames.length > 4 ? '…' : ''}
                  </div>
                )}
              </div>

              <p className="text-[11px] text-slate-400 leading-relaxed">
                為避免瀏覽器儲存爆容量，系統唔會將大型 .zip 或貼圖塞入 IndexedDB。重新揀選同一個本機檔案後，會自動還原相機視角、排序同軸向設定。
              </p>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => updateTab(activeTab.id, { status: 'empty', fileName: null, sourceMeta: null, tileBookmarks: [], loadedTileIds: [], loadedTileNames: [] })}
                  className="min-h-[42px] px-3.5 rounded-xl border border-white/10 bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
                >
                  清除此分頁
                </button>
                {(activeTab.tileBookmarks.length > 0 || activeTab.issues.length > 0) && (
                  <button
                    type="button"
                    data-testid="restored-view-log-btn"
                    onClick={() =>
                      updateTab(activeTab.id, {
                        drawerOpen: true,
                        drawerView: activeTab.issues.length > 0 ? 'log' : 'tiles',
                      })
                    }
                    className="min-h-[42px] px-3.5 rounded-xl border border-white/10 bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
                  >
                    查看上次記錄
                  </button>
                )}
                <label
                  htmlFor={activeTab.sourceKind === 'folder' ? FOLDER_INPUT_ID : ZIP_INPUT_ID}
                  role="button"
                  tabIndex={0}
                  data-testid="reauthorize-source-btn"
                  onClick={(e) =>
                    handlePickerLabelClick(activeTab.sourceKind === 'folder' ? 'folder' : 'zip', e)
                  }
                  onKeyDown={(e) =>
                    handlePickerKeyDown(activeTab.sourceKind === 'folder' ? 'folder' : 'zip', e)
                  }
                  className="min-h-[42px] px-4 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold flex items-center justify-center cursor-pointer select-none touch-manipulation"
                >
                  重新授權／掛載本機檔案
                </label>
              </div>
            </div>
          </div>
        )}

        {/* Per-Tab Sorted Tile List & Error Log Drawer */}
        {(activeTab?.status === 'ready' ||
          activeTab?.status === 'restored' ||
          Boolean(activeTab && activeTab.issues.length > 0 && activeTab.drawerOpen)) && (
          <TileDrawer
            open={activeTab.drawerOpen}
            activeView={activeTab.drawerView}
            onActiveViewChange={(view) => updateTab(activeTab.id, { drawerView: view })}
            onClose={() => updateTab(activeTab.id, { drawerOpen: false })}
            archiveFileName={activeTab.fileName}
            archiveId={activeTab.archiveId}
            archiveBytes={activeTab.archiveBytes ?? activeTab.sourceMeta?.sizeBytes}
            isZip64={activeTab.isZip64}
            tiles={sortedActiveTiles}
            sortMode={activeTab.sortMode}
            onSortModeChange={handleSortModeChange}
            tileStatuses={activeTab.tileStatuses}
            quickStatsByTileId={activeTab.quickStatsByTileId}
            previewingTileIds={activeTab.previewingTileIds}
            issues={activeTab.issues}
            onClearIssues={handleClearIssues}
            onJumpToTile={(t) => void handleJumpToTile(t)}
            onLoadTile={(t) => void handleLoadTile(t)}
            onQuickPreviewTile={activeTab.status === 'ready' ? (t) => void handleQuickPreviewTile(t) : undefined}
            onUnloadTile={handleUnloadTile}
            onLoadAll={() => void handleLoadAllTiles()}
            onUnloadAll={handleUnloadAllTiles}
            loadProgress={tileLoadProgressByTab[activeTab.id] ?? null}
            onCancelLoad={() => handleCancelTileLoad(activeTab.id)}
          />
        )}

        {/* Collapsible Bottom Control Dock (Zero Backdrop-Blur Over WebGL) */}
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-35 w-[min(860px,95vw)] flex flex-col items-center pointer-events-none">
          <button
            type="button"
            onClick={() => setDockCollapsed((v) => !v)}
            className="pointer-events-auto mb-1.5 min-h-[34px] px-3 rounded-lg border border-white/10 bg-slate-900/95 hover:bg-slate-800 text-xs font-medium text-slate-300 flex items-center gap-1.5 cursor-pointer transition-colors"
            aria-expanded={!dockCollapsed}
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
            <span>{dockCollapsed ? 'Show Controls' : 'Hide Controls'}</span>
          </button>

          {!dockCollapsed && (
            <div className="pointer-events-auto w-full rounded-xl border border-white/10 bg-slate-900/95 px-3 py-2 flex flex-wrap items-center justify-between gap-2 shadow-xl">
              <div className="flex flex-wrap items-center gap-1.5">
                {(activeTab?.status === 'ready' || activeTab?.status === 'restored') && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        updateTab(activeTab.id, {
                          drawerOpen: !(activeTab.drawerOpen && activeTab.drawerView === 'tiles'),
                          drawerView: 'tiles',
                        })
                      }
                      aria-pressed={activeTab.drawerOpen && activeTab.drawerView === 'tiles'}
                      data-testid="toggle-tiles-drawer-btn"
                      className={`min-h-[44px] px-3 rounded-lg border text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                        activeTab.drawerOpen && activeTab.drawerView === 'tiles'
                          ? 'bg-sky-500/20 border-sky-500/60 text-sky-200'
                          : 'bg-slate-800 border-white/10 text-slate-200 hover:bg-slate-700'
                      }`}
                    >
                      <Layers className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>
                        Tiles (
                        {
                          activeTab.tiles.filter((t) => activeTab.tileStatuses[t.id] === 'loaded')
                            .length
                        }
                        /{activeTab.tiles.length})
                      </span>
                    </button>

                    {(activeErrorCount > 0 || activeWarningCount > 0) && (
                      <button
                        type="button"
                        onClick={() =>
                          updateTab(activeTab.id, {
                            drawerOpen: !(activeTab.drawerOpen && activeTab.drawerView === 'log'),
                            drawerView: 'log',
                          })
                        }
                        data-testid="toggle-error-log-btn"
                        className={`min-h-[44px] px-3 rounded-lg border text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                          activeErrorCount > 0
                            ? 'bg-red-950/50 border-red-500/50 text-red-200 hover:bg-red-950/70'
                            : 'bg-amber-950/45 border-amber-500/45 text-amber-200 hover:bg-amber-950/65'
                        }`}
                      >
                        {activeErrorCount > 0 ? (
                          <AlertCircle className="w-3.5 h-3.5 text-red-400" aria-hidden="true" />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                        )}
                        <span>異常 ({activeTab.issues.length})</span>
                      </button>
                    )}
                  </>
                )}

                <button
                  type="button"
                  onClick={handleToggleAxis}
                  className={`min-h-[44px] px-3 rounded-lg border text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                    activeTab?.axisMode === 'z-up'
                      ? 'bg-sky-500/20 border-sky-500/60 text-sky-200'
                      : 'bg-slate-800 border-white/10 text-slate-200 hover:bg-slate-700'
                  }`}
                >
                  <Box className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Axis: {activeTab?.axisMode === 'z-up' ? 'Z-Up' : 'Y-Up'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleToggleWireframe}
                  aria-pressed={activeTab?.wireframe ?? false}
                  className={`min-h-[44px] px-3 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                    activeTab?.wireframe
                      ? 'bg-sky-500/20 border-sky-500/60 text-sky-200'
                      : 'bg-slate-800 border-white/10 text-slate-200 hover:bg-slate-700'
                  }`}
                >
                  Wireframe
                </button>

                <button
                  type="button"
                  onClick={handleResetView}
                  className="min-h-[44px] px-3 rounded-lg border border-white/10 bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Reset View</span>
                </button>
              </div>

              <div className="flex items-center gap-2.5 text-xs text-slate-300">
                <Sun className="w-4 h-4 text-amber-300 shrink-0" aria-hidden="true" />
                <label htmlFor="ambient-light-slider" className="whitespace-nowrap">
                  Light
                </label>
                <input
                  id="ambient-light-slider"
                  type="range"
                  min={0.2}
                  max={2.5}
                  step={0.05}
                  value={ambientIntensity}
                  onChange={(e) => setAmbientIntensity(parseFloat(e.target.value))}
                  className="w-24 accent-sky-400 cursor-pointer"
                />
                <span className="font-mono-tabular w-8 text-right text-slate-400">
                  {ambientIntensity.toFixed(2)}
                </span>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

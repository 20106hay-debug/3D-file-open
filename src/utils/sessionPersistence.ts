import type { LoadingModeSetting } from './deviceProfiler';
import type { ObjQuickStats } from './fastPipeline';
import type { TileDiagnosticIssue } from './tileDiagnostics';
import type { ParsedTileIdentifier, TileGroup, TileSortMode } from './tileGrouping';

export const SESSION_STORAGE_KEY = 'csdi_3d_viewer_session_v1';
export const SESSION_SCHEMA_VERSION = 1;
export const MAX_PERSISTED_TABS = 12;
export const MAX_PERSISTED_TILE_BOOKMARKS = 150;
export const MAX_PERSISTED_ISSUES = 80;

export interface PersistedCameraSnapshot {
  position: [number, number, number];
  target: [number, number, number];
  near: number;
  far: number;
}

export interface PersistedSourceMeta {
  name: string;
  sizeBytes: number;
  relativePath: string;
  lastModified: number;
  fileCount?: number;
}

export interface PersistedTileBookmark {
  id: string;
  objPath: string;
  objName: string;
  folder: string;
  objSizeBytes: number;
  totalSizeBytes: number;
  parsedId: ParsedTileIdentifier;
  wasLoaded: boolean;
}

export interface PersistedTabState {
  id: string;
  title: string;
  fileName: string | null;
  sourceKind?: 'zip' | 'folder' | 'url';
  sourceMeta: PersistedSourceMeta | null;
  lastStatus: 'empty' | 'queued' | 'loading' | 'ready' | 'error' | 'restored';
  progress: number;
  step: string;
  axisMode: 'z-up' | 'y-up';
  wireframe: boolean;
  sortMode: TileSortMode;
  archiveId: ParsedTileIdentifier | null;
  camera: PersistedCameraSnapshot | null;
  loadedTileIds: string[];
  loadedTileNames: string[];
  tileBookmarks: PersistedTileBookmark[];
  quickStatsByTileId: Record<string, ObjQuickStats>;
  issues: TileDiagnosticIssue[];
  fatalIssue: TileDiagnosticIssue | null;
}

export interface PersistedSessionState {
  schemaVersion: number;
  savedAt: number;
  activeTabId: string;
  modeSetting: LoadingModeSetting;
  ambientIntensity: number;
  tabSeq: number;
  tabs: PersistedTabState[];
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function buildSourceMetaFromFile(file: {
  name: string;
  size?: number;
  lastModified?: number;
  webkitRelativePath?: string;
}): PersistedSourceMeta {
  return {
    name: file.name || 'local-file.zip',
    sizeBytes: Number.isFinite(file.size) ? Math.max(0, Number(file.size)) : 0,
    relativePath: file.webkitRelativePath || file.name || '',
    lastModified: Number.isFinite(file.lastModified) ? Number(file.lastModified) : 0,
    fileCount: 1,
  };
}

export function buildSourceMetaFromFolder(
  files: ReadonlyArray<{ name: string; size?: number; lastModified?: number; webkitRelativePath?: string }>,
  folderLabel: string,
): PersistedSourceMeta {
  let totalSize = 0;
  let latestModified = 0;
  let firstRel = '';
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    totalSize += Number.isFinite(f.size) ? Math.max(0, Number(f.size)) : 0;
    if (Number.isFinite(f.lastModified) && Number(f.lastModified) > latestModified) {
      latestModified = Number(f.lastModified);
    }
    if (!firstRel && f.webkitRelativePath) {
      firstRel = f.webkitRelativePath;
    }
  }
  const rootPath = firstRel ? firstRel.split('/')[0] || folderLabel : folderLabel;
  return {
    name: folderLabel || rootPath || 'Local Folder',
    sizeBytes: totalSize,
    relativePath: rootPath,
    lastModified: latestModified,
    fileCount: files.length,
  };
}

export function buildTileBookmarks(
  tiles: ReadonlyArray<TileGroup>,
  loadedTileIds: ReadonlySet<string> | ReadonlyArray<string>,
): PersistedTileBookmark[] {
  const loadedSet = loadedTileIds instanceof Set ? loadedTileIds : new Set(loadedTileIds);
  const limit = Math.min(tiles.length, MAX_PERSISTED_TILE_BOOKMARKS);
  const out: PersistedTileBookmark[] = [];
  for (let i = 0; i < limit; i++) {
    const t = tiles[i];
    out.push({
      id: t.id,
      objPath: t.objPath,
      objName: t.objName,
      folder: t.folder || '',
      objSizeBytes: t.objSizeBytes,
      totalSizeBytes: t.totalSizeBytes,
      parsedId: t.parsedId,
      wasLoaded: loadedSet.has(t.id),
    });
  }
  return out;
}

export function sanitizePersistedSession(raw: unknown): PersistedSessionState | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (obj.schemaVersion !== SESSION_SCHEMA_VERSION) return null;
  if (!Array.isArray(obj.tabs) || obj.tabs.length === 0) return null;

  const tabs: PersistedTabState[] = [];
  for (const item of obj.tabs.slice(0, MAX_PERSISTED_TABS)) {
    if (!item || typeof item !== 'object') continue;
    const t = item as Record<string, unknown>;
    if (typeof t.id !== 'string' || !t.id) continue;

    const axisMode = t.axisMode === 'y-up' ? 'y-up' : 'z-up';
    const sortMode: TileSortMode =
      t.sortMode === 'id-desc' || t.sortMode === 'filename' || t.sortMode === 'size'
        ? t.sortMode
        : 'id-asc';
    const lastStatus =
      t.lastStatus === 'ready' ||
      t.lastStatus === 'error' ||
      t.lastStatus === 'loading' ||
      t.lastStatus === 'queued' ||
      t.lastStatus === 'restored'
        ? t.lastStatus
        : 'empty';

    const camRaw = t.camera as Record<string, unknown> | null | undefined;
    const camera: PersistedCameraSnapshot | null =
      camRaw &&
      Array.isArray(camRaw.position) &&
      camRaw.position.length === 3 &&
      Array.isArray(camRaw.target) &&
      camRaw.target.length === 3 &&
      camRaw.position.every((n) => typeof n === 'number' && Number.isFinite(n)) &&
      camRaw.target.every((n) => typeof n === 'number' && Number.isFinite(n))
        ? {
            position: [camRaw.position[0], camRaw.position[1], camRaw.position[2]],
            target: [camRaw.target[0], camRaw.target[1], camRaw.target[2]],
            near: typeof camRaw.near === 'number' && Number.isFinite(camRaw.near) ? camRaw.near : 0.5,
            far: typeof camRaw.far === 'number' && Number.isFinite(camRaw.far) ? camRaw.far : 100000,
          }
        : null;

    const srcRaw = t.sourceMeta as Record<string, unknown> | null | undefined;
    const sourceMeta: PersistedSourceMeta | null =
      srcRaw && typeof srcRaw.name === 'string' && srcRaw.name
        ? {
            name: srcRaw.name,
            sizeBytes: typeof srcRaw.sizeBytes === 'number' && Number.isFinite(srcRaw.sizeBytes) ? srcRaw.sizeBytes : 0,
            relativePath: typeof srcRaw.relativePath === 'string' ? srcRaw.relativePath : srcRaw.name,
            lastModified: typeof srcRaw.lastModified === 'number' && Number.isFinite(srcRaw.lastModified) ? srcRaw.lastModified : 0,
            fileCount: typeof srcRaw.fileCount === 'number' && Number.isFinite(srcRaw.fileCount) ? srcRaw.fileCount : undefined,
          }
        : null;

    tabs.push({
      id: t.id,
      title: typeof t.title === 'string' && t.title ? t.title : 'Tile',
      fileName: typeof t.fileName === 'string' ? t.fileName : null,
      sourceKind: t.sourceKind === 'folder' || t.sourceKind === 'url' || t.sourceKind === 'zip' ? t.sourceKind : undefined,
      sourceMeta,
      lastStatus,
      progress: typeof t.progress === 'number' && Number.isFinite(t.progress) ? Math.max(0, Math.min(100, t.progress)) : 0,
      step: typeof t.step === 'string' ? t.step : '',
      axisMode,
      wireframe: Boolean(t.wireframe),
      sortMode,
      archiveId: (t.archiveId as ParsedTileIdentifier) || null,
      camera,
      loadedTileIds: Array.isArray(t.loadedTileIds)
        ? t.loadedTileIds.filter((x): x is string => typeof x === 'string').slice(0, MAX_PERSISTED_TILE_BOOKMARKS)
        : [],
      loadedTileNames: Array.isArray(t.loadedTileNames)
        ? t.loadedTileNames.filter((x): x is string => typeof x === 'string').slice(0, MAX_PERSISTED_TILE_BOOKMARKS)
        : [],
      tileBookmarks: Array.isArray(t.tileBookmarks)
        ? (t.tileBookmarks as PersistedTileBookmark[]).slice(0, MAX_PERSISTED_TILE_BOOKMARKS)
        : [],
      quickStatsByTileId:
        t.quickStatsByTileId && typeof t.quickStatsByTileId === 'object'
          ? (t.quickStatsByTileId as Record<string, ObjQuickStats>)
          : {},
      issues: Array.isArray(t.issues)
        ? (t.issues as TileDiagnosticIssue[]).slice(-MAX_PERSISTED_ISSUES)
        : [],
      fatalIssue: (t.fatalIssue as TileDiagnosticIssue) || null,
    });
  }

  if (tabs.length === 0) return null;

  const modeRaw = obj.modeSetting;
  const modeSetting: LoadingModeSetting =
    modeRaw === 'power-save' || modeRaw === 'balanced' || modeRaw === 'turbo' || modeRaw === 'auto'
      ? modeRaw
      : 'auto';

  const activeTabId =
    typeof obj.activeTabId === 'string' && tabs.some((t) => t.id === obj.activeTabId)
      ? obj.activeTabId
      : tabs[0].id;

  return {
    schemaVersion: SESSION_SCHEMA_VERSION,
    savedAt: typeof obj.savedAt === 'number' && Number.isFinite(obj.savedAt) ? obj.savedAt : Date.now(),
    activeTabId,
    modeSetting,
    ambientIntensity:
      typeof obj.ambientIntensity === 'number' && Number.isFinite(obj.ambientIntensity)
        ? Math.max(0.2, Math.min(2.5, obj.ambientIntensity))
        : 0.95,
    tabSeq: typeof obj.tabSeq === 'number' && Number.isFinite(obj.tabSeq) ? Math.max(2, obj.tabSeq) : tabs.length + 1,
    tabs,
  };
}

export function loadPersistedSession(storage: StorageLike | null = getDefaultStorage()): PersistedSessionState | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    return sanitizePersistedSession(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function savePersistedSession(
  state: PersistedSessionState,
  storage: StorageLike | null = getDefaultStorage(),
): { ok: boolean; bytes: number; truncated?: boolean } {
  if (!storage) return { ok: false, bytes: 0 };
  const compact: PersistedSessionState = {
    ...state,
    schemaVersion: SESSION_SCHEMA_VERSION,
    savedAt: Date.now(),
    tabs: state.tabs.slice(0, MAX_PERSISTED_TABS).map((tab) => ({
      ...tab,
      tileBookmarks: tab.tileBookmarks.slice(0, MAX_PERSISTED_TILE_BOOKMARKS),
      loadedTileIds: tab.loadedTileIds.slice(0, MAX_PERSISTED_TILE_BOOKMARKS),
      loadedTileNames: tab.loadedTileNames.slice(0, MAX_PERSISTED_TILE_BOOKMARKS),
      issues: tab.issues.slice(-MAX_PERSISTED_ISSUES),
    })),
  };

  try {
    const serialized = JSON.stringify(compact);
    storage.setItem(SESSION_STORAGE_KEY, serialized);
    return { ok: true, bytes: serialized.length };
  } catch {
    // QuotaExceededError fallback: shrink bookmarks & error logs aggressively so prefs/tabs still survive
    try {
      const minimal: PersistedSessionState = {
        ...compact,
        tabs: compact.tabs.map((tab) => ({
          ...tab,
          tileBookmarks: tab.tileBookmarks.slice(0, 20),
          issues: tab.issues.slice(-10),
          quickStatsByTileId: {},
        })),
      };
      const serialized = JSON.stringify(minimal);
      storage.setItem(SESSION_STORAGE_KEY, serialized);
      return { ok: true, bytes: serialized.length, truncated: true };
    } catch {
      return { ok: false, bytes: 0 };
    }
  }
}

export function clearPersistedSession(storage: StorageLike | null = getDefaultStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // Ignore restricted storage environments
  }
}

export function estimatePersistedBytes(storage: StorageLike | null = getDefaultStorage()): number {
  if (!storage) return 0;
  try {
    const raw = storage.getItem(SESSION_STORAGE_KEY);
    return raw ? raw.length : 0;
  } catch {
    return 0;
  }
}

export function formatSavedTimestamp(ts: number): string {
  if (!ts || !Number.isFinite(ts)) return '未知時間';
  try {
    return new Date(ts).toLocaleString('zh-HK', {
      hour12: false,
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

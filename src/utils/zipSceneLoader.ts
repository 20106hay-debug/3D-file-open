import * as THREE from 'three';
import JSZip from 'jszip';
import {
  BlobReader,
  BlobWriter,
  TextWriter,
  ZipReader,
  configure as configureZipJs,
  type Entry,
  type FileEntry,
} from '@zip.js/zip.js';
import { MTLLoader } from 'three/examples/jsm/loaders/MTLLoader.js';
import { normalizeMtlTexturePaths, TextureUrlRegistry } from './mtlPathResolver';
import { computeAlignmentPlan, estimateMemoryBytes, formatBytes, type TextureDimension } from './sceneMath';
import {
  extractReferencedTexturesFromMtl,
  groupArchiveEntriesByTile,
  type ArchiveEntryMeta,
  type GroupedArchiveResult,
  type TileGroup,
} from './tileGrouping';
import {
  ZipStageError,
  classifyRuntimeError,
  createDiagnosticIssue,
  detectArchiveDiagnostics,
  extractErrorMessage,
  isFilePermissionError,
  isZip64OrOffsetLimitError,
  isZipSignatureOrCorruptionError,
  isZipTruncatedError,
  type RuntimeArchiveContext,
  type TileDiagnosticIssue,
} from './tileDiagnostics';
import type { ThrottleConfig } from './deviceProfiler';
import {
  filterFolderFiles,
  isJunkAssetPath,
  isSupportedAssetPath,
  type ArchiveDataSource,
  type FilteredFolderFile,
} from './archiveSource';
import {
  TimeSliceYielder,
  buildFlatAssetMaps,
  countUniqueObjFolders,
  indexEntriesInWorker,
  scanObjQuickStats,
  scanObjQuickStatsFromStream,
  type FlatAssetMaps,
  type ObjQuickStats,
} from './fastPipeline';
import {
  OBJ_PARSE_CHUNK_BYTES,
  extractMtllibFromBytes,
  parseObjFromBlobInChunks,
  type ObjParseProgress,
  type ParsedObjBinaryResult,
} from './objStreamingParser';
import type { ObjParserWorkerMessage, ObjParserWorkerRequest } from '../workers/objParser.worker';
import { getBaseName, normalizeZipPath } from './mtlPathResolver';

export type AxisMode = 'z-up' | 'y-up';

export interface LoadProgressUpdate {
  percent: number;
  step: string;
}

export interface MonotonicProgressReporter {
  report: (update: LoadProgressUpdate) => void;
  reset: () => void;
  getHighest: () => number;
}

/**
 * Ensures reported loading progress is monotonically non-decreasing within a session
 * (clamped to [0, 100]) until explicitly reset via Cancel/Reset or a new session.
 */
export function createMonotonicProgressReporter(
  onProgress: (update: LoadProgressUpdate) => void,
): MonotonicProgressReporter {
  let highest = 0;
  return {
    report(update: LoadProgressUpdate) {
      const raw = Number.isFinite(update.percent) ? Math.round(update.percent) : highest;
      const clamped = Math.max(0, Math.min(100, raw));
      highest = Math.max(highest, clamped);
      onProgress({ percent: highest, step: update.step });
    },
    reset() {
      highest = 0;
    },
    getHighest() {
      return highest;
    },
  };
}

export const PROGRESS_THROTTLE_MS = 150;
export const DEFAULT_MAX_RESIDENT_GPU_TABS = 2;
export const MAX_CACHEABLE_ENTRY_BYTES = 6 * 1024 * 1024; // 6 MB per entry ceiling (skip giant OBJs)
export const ZIP_ENTRY_CACHE_MAX_ITEMS = 24;
export const ZIP_ENTRY_CACHE_MAX_BYTES = 24 * 1024 * 1024;
export const SESSION_TEX_CACHE_MAX_ITEMS = 180;
export const SESSION_TEX_CACHE_MAX_BYTES = 96 * 1024 * 1024;

export interface ThrottledProgressReporter {
  report: (update: LoadProgressUpdate) => void;
  flush: () => void;
  reset: () => void;
}

/**
 * Throttles high-frequency progress updates (default 150ms) to cut main-thread
 * repaint overhead while flushing immediately on stage switches, warnings, or milestones.
 */
export function createThrottledProgressReporter(
  onProgress: (update: LoadProgressUpdate) => void,
  minIntervalMs = PROGRESS_THROTTLE_MS,
): ThrottledProgressReporter {
  let lastEmitAt = 0;
  let lastStageTag = '';
  let lastPercent = -1;
  let pending: LoadProgressUpdate | null = null;
  let flushTimer: ReturnType<typeof setTimeout> | null = null;

  const extractStageTag = (step: string): string => {
    const match = step.match(/\[(read|decode|parse|upload|mesh|merge|ready|warn)\]/i);
    return match ? match[1].toLowerCase() : '';
  };

  const clearTimer = () => {
    if (flushTimer !== null) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
  };

  const emitNow = (upd: LoadProgressUpdate) => {
    clearTimer();
    pending = null;
    lastEmitAt = Date.now();
    lastStageTag = extractStageTag(upd.step);
    lastPercent = upd.percent;
    onProgress(upd);
  };

  return {
    report(update: LoadProgressUpdate) {
      const stageTag = extractStageTag(update.step);
      const now = Date.now();
      const isMilestone =
        update.percent <= 0 ||
        update.percent >= 100 ||
        update.percent === 75 ||
        update.percent === 78 ||
        update.percent === 96 ||
        update.percent === 99 ||
        stageTag === 'warn' ||
        (stageTag !== '' && stageTag !== lastStageTag) ||
        lastEmitAt === 0 ||
        update.step.includes('handoff ->') ||
        update.step.includes('Finalizing / First frame render');

      if (isMilestone || now - lastEmitAt >= minIntervalMs) {
        if (update.percent === lastPercent && !isMilestone && now - lastEmitAt < minIntervalMs * 2) {
          pending = update;
          return;
        }
        emitNow(update);
        return;
      }

      pending = update;
      if (flushTimer === null) {
        const waitMs = Math.max(16, minIntervalMs - (now - lastEmitAt));
        flushTimer = setTimeout(() => {
          flushTimer = null;
          if (pending) emitNow(pending);
        }, waitMs);
      }
    },
    flush() {
      if (pending) {
        emitNow(pending);
      } else {
        clearTimer();
      }
    },
    reset() {
      clearTimer();
      pending = null;
      lastEmitAt = 0;
      lastStageTag = '';
      lastPercent = -1;
    },
  };
}

/**
 * Bounded LRU cache by both item count and estimated byte weight.
 * Used for short-lived ZIP64 entry reuse and session-scoped decoded textures.
 */
export class BoundedLruCache<T> {
  private map = new Map<string, { value: T; sizeBytes: number }>();
  private totalBytes = 0;
  private hits = 0;
  private misses = 0;

  constructor(
    private readonly maxItems: number,
    private readonly maxBytes: number,
  ) {}

  get(key: string): T | undefined {
    const hit = this.map.get(key);
    if (!hit) {
      this.misses += 1;
      return undefined;
    }
    this.hits += 1;
    // Refresh recency
    this.map.delete(key);
    this.map.set(key, hit);
    return hit.value;
  }

  set(key: string, value: T, sizeBytes: number): boolean {
    const safeSize = Math.max(0, Number.isFinite(sizeBytes) ? sizeBytes : 0);
    if (safeSize > this.maxBytes || this.maxItems <= 0) {
      return false;
    }
    const existing = this.map.get(key);
    if (existing) {
      this.totalBytes = Math.max(0, this.totalBytes - existing.sizeBytes);
      this.map.delete(key);
    }
    while (
      this.map.size > 0 &&
      (this.map.size >= this.maxItems || this.totalBytes + safeSize > this.maxBytes)
    ) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = this.map.get(oldestKey);
      if (oldest) {
        this.totalBytes = Math.max(0, this.totalBytes - oldest.sizeBytes);
      }
      this.map.delete(oldestKey);
    }
    this.map.set(key, { value, sizeBytes: safeSize });
    this.totalBytes += safeSize;
    return true;
  }

  clear(): void {
    this.map.clear();
    this.totalBytes = 0;
  }

  getStats(): { items: number; totalBytes: number; hits: number; misses: number } {
    return {
      items: this.map.size,
      totalBytes: this.totalBytes,
      hits: this.hits,
      misses: this.misses,
    };
  }
}

export interface DecodedTextureCacheEntry {
  blob: Blob;
  width: number;
  height: number;
}

const sessionTextureCache = new BoundedLruCache<DecodedTextureCacheEntry>(
  SESSION_TEX_CACHE_MAX_ITEMS,
  SESSION_TEX_CACHE_MAX_BYTES,
);

export function getSessionTextureCache(): BoundedLruCache<DecodedTextureCacheEntry> {
  return sessionTextureCache;
}

export function clearSessionTextureCache(): void {
  sessionTextureCache.clear();
}

export function getSessionTextureCacheStats(): {
  items: number;
  totalBytes: number;
  hits: number;
  misses: number;
} {
  return sessionTextureCache.getStats();
}

/**
 * Controlled small-batch decode concurrency tuned to device memory & mode.
 * Never allows unbounded Promise.all bursts across 100+ textures.
 */
export function resolveDecodeConcurrency(
  cfg: Pick<ThrottleConfig, 'mode'>,
  deviceMemoryGb?: number,
): number {
  if (cfg.mode === 'power-save') return 1;
  const mem = typeof deviceMemoryGb === 'number' && Number.isFinite(deviceMemoryGb) ? deviceMemoryGb : null;
  if (cfg.mode === 'balanced') {
    return mem !== null && mem <= 3 ? 1 : 2;
  }
  // turbo
  if (mem !== null && mem <= 3) return 1;
  if (mem !== null && mem >= 6) return 3;
  return 2;
}

export interface ResidentTabCandidate {
  tabId: string;
  lastActiveAt: number;
  loadedTileCount: number;
}

/**
 * Returns oldest inactive tab IDs to evict when GPU-resident tabs exceed maxResident.
 * Never evicts the currently active tab.
 */
export function computeTabsToEvictForGpuLimit(
  candidates: ReadonlyArray<ResidentTabCandidate>,
  activeTabId: string,
  maxResident = DEFAULT_MAX_RESIDENT_GPU_TABS,
): string[] {
  const safeMax = Math.max(1, Math.floor(maxResident));
  const resident = candidates.filter((c) => c.loadedTileCount > 0);
  if (resident.length <= safeMax) return [];

  const evictable = resident
    .filter((c) => c.tabId !== activeTabId)
    .sort((a, b) => a.lastActiveAt - b.lastActiveAt);

  const needEvict = resident.length - safeMax;
  return evictable.slice(0, Math.max(0, needEvict)).map((c) => c.tabId);
}

function yieldForPaint(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export const MTL_TEXTURE_TIMEOUT_MS = 8000;
export const MATERIAL_ASSIGN_TIMEOUT_MS = 3000;
export const POST_MTL_STAGE_TIMEOUT_MS = 15000;
export const SAFE_MAX_TEXTURE_PX = 2048;
export const HEAVY_TILE_TEXTURE_THRESHOLD = 100;

/**
 * Executes a single material creation call inside try/catch with a hard timeout
 * so a hanging or throwing material (e.g. material_112) can never deadlock loading.
 */
export function runMaterialCreateWithTimeout<T>(
  fn: () => T | Promise<T>,
  timeoutMs: number,
  matName: string,
  signal?: AbortSignal,
): Promise<T> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException('Loading cancelled', 'AbortError'));
  }
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    let onAbort: (() => void) | null = null;
    const cleanup = () => {
      clearTimeout(timer);
      if (signal && onAbort) {
        signal.removeEventListener('abort', onAbort);
        onAbort = null;
      }
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(`Material create timeout after ${timeoutMs}ms in createMaterial(${matName})`));
    }, timeoutMs);

    if (signal) {
      onAbort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new DOMException('Loading cancelled', 'AbortError'));
      };
      signal.addEventListener('abort', onAbort, { once: true });
    }

    try {
      const result = fn();
      if (result && typeof (result as PromiseLike<T>).then === 'function') {
        Promise.resolve(result).then(
          (val) => {
            if (settled) return;
            settled = true;
            cleanup();
            resolve(val);
          },
          (err) => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(err);
          },
        );
      } else {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(result as T);
      }
    } catch (syncErr) {
      if (settled) return;
      settled = true;
      cleanup();
      reject(syncErr);
    }
  });
}

/**
 * Guarantee a real paint opportunity (rAF) with a strict setTimeout fallback so
 * throttled mobile WebViews never hang waiting for a frame.
 */
function waitPaintSafe(fallbackMs = 60): Promise<void> {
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
      setTimeout(resolve, 0);
    };
    const timer = setTimeout(finish, fallbackMs);
    rafId = requestAnimationFrame(finish);
  });
}

/**
 * Batch size (strictly within 8-16) for incremental MTL material creation so
 * main thread & Cancel taps stay responsive even for 100+ material tiles.
 */
export function resolveMaterialAssignBatchSize(
  cfg: Pick<ThrottleConfig, 'mode'>,
): number {
  if (cfg.mode === 'power-save') return 8;
  return 12;
}

export interface TextureFilterPolicy {
  lightweight: boolean;
  generateMipmaps: boolean;
  minFilter: THREE.MinificationTextureFilter;
  magFilter: THREE.MagnificationTextureFilter;
  anisotropy: number;
}

/**
 * Use lightweight texture filtering (no mipmap pyramid generation, anisotropy = 1)
 * on power-save or heavy 100+ texture tiles to cut first-frame WebGL upload stalls.
 */
export function resolveLightweightTexturePolicy(opts: {
  textureCount: number;
  mode: ThrottleConfig['mode'];
  maxAnisotropy: number;
}): TextureFilterPolicy {
  const safeAniso = Math.max(1, Number.isFinite(opts.maxAnisotropy) ? Math.floor(opts.maxAnisotropy) : 1);
  if (opts.mode === 'power-save' || opts.textureCount >= HEAVY_TILE_TEXTURE_THRESHOLD) {
    return {
      lightweight: true,
      generateMipmaps: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      anisotropy: 1,
    };
  }
  if (opts.mode === 'balanced') {
    return {
      lightweight: false,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      anisotropy: Math.min(2, safeAniso),
    };
  }
  return {
    lightweight: false,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
    anisotropy: Math.min(4, safeAniso),
  };
}

/**
 * Deterministic signature key for MTL material deduplication so materials with
 * identical colors, scalar params, and resolved texture URLs share one THREE.Material.
 */
export function computeMaterialSignature(
  props: Record<string, unknown> | undefined,
  resolvedMapUrls: Record<string, string>,
): string {
  const parts: string[] = [];
  if (props) {
    const keys = Object.keys(props).sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
    for (const k of keys) {
      const lk = k.toLowerCase();
      if (lk === 'name' || MTL_MAP_PROP_NAMES.has(lk)) continue;
      const v = props[k];
      if (Array.isArray(v)) {
        parts.push(`${lk}=[${v.map((n) => (typeof n === 'number' ? n.toFixed(4) : String(n))).join(',')}]`);
      } else if (typeof v === 'number') {
        parts.push(`${lk}=${v.toFixed(4)}`);
      } else if (v !== undefined && v !== null && v !== '') {
        parts.push(`${lk}=${String(v).trim()}`);
      }
    }
  }
  const mapKeys = Object.keys(resolvedMapUrls).sort();
  for (const mk of mapKeys) {
    parts.push(`@${mk}=${resolvedMapUrls[mk]}`);
  }
  return parts.join('|');
}

export interface StageWatchdog {
  stage: (nextStage: string) => void;
  clear: () => void;
  hasTriggered: () => boolean;
}

/**
 * Fires a one-shot warning callback + console.warn if any single sub-stage remains
 * active beyond timeoutMs (default 15s), so loading never stalls silently at 74%.
 */
export function createStageWatchdog(
  initialStage: string,
  timeoutMs: number,
  onStall: (stage: string, elapsedMs: number) => void,
): StageWatchdog {
  let currentStage = initialStage;
  let stageStartMs = Date.now();
  let triggered = false;
  let cleared = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const arm = () => {
    if (timer !== null) clearTimeout(timer);
    if (cleared) return;
    timer = setTimeout(() => {
      timer = null;
      if (cleared) return;
      triggered = true;
      const elapsed = Date.now() - stageStartMs;
      try {
        console.warn(`[CSDI-3D] Stage watchdog (> ${timeoutMs}ms): "${currentStage}" (${Math.round(elapsed / 1000)}s)`);
      } catch {
        // Ignore console errors
      }
      onStall(currentStage, elapsed);
    }, timeoutMs);
  };

  arm();

  return {
    stage(nextStage: string) {
      if (cleared) return;
      currentStage = nextStage;
      stageStartMs = Date.now();
      triggered = false;
      arm();
    },
    clear() {
      cleared = true;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    },
    hasTriggered() {
      return triggered;
    },
  };
}

function raceWithAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(new DOMException('Loading cancelled', 'AbortError'));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(new DOMException('Loading cancelled', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (val) => {
        signal.removeEventListener('abort', onAbort);
        resolve(val);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      },
    );
  });
}

const MTL_MAP_PROP_NAMES = new Set([
  'map_ka',
  'map_kd',
  'map_ks',
  'map_ke',
  'map_ns',
  'map_d',
  'map_bump',
  'bump',
  'disp',
  'decal',
  'refl',
  'norm',
]);

/**
 * Clamp any texture dimension ceiling so WebGL drivers never stall on >2048px maps.
 */
export function resolveSafeTextureMaxSize(modeMaxSize: number): number {
  if (!Number.isFinite(modeMaxSize) || modeMaxSize <= 0) {
    return SAFE_MAX_TEXTURE_PX;
  }
  return Math.max(64, Math.min(SAFE_MAX_TEXTURE_PX, Math.round(modeMaxSize)));
}

/**
 * Cap MTL preload/upload concurrency to 1 (power-save) or at most 2 (balanced/turbo)
 * so mobile GPUs and main threads never stall from Promise.all bursts.
 */
export function resolveMtlUploadConcurrency(
  cfg: Pick<ThrottleConfig, 'mode' | 'textureBatchSize'>,
): number {
  if (cfg.mode === 'power-save') return 1;
  const raw = Number.isFinite(cfg.textureBatchSize) ? Math.floor(cfg.textureBatchSize) : 1;
  return Math.max(1, Math.min(2, raw));
}

/**
 * Compute aspect-preserving target dimensions capped within maxSize.
 */
export function computeDownscaledDimensions(
  width: number,
  height: number,
  maxSize: number,
): { width: number; height: number; scaled: boolean } {
  const safeMax = Math.max(1, Math.round(maxSize));
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  if (w <= safeMax && h <= safeMax) {
    return { width: w, height: h, scaled: false };
  }
  const scale = safeMax / Math.max(w, h);
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
    scaled: true,
  };
}

/**
 * Race a promise against a timeout (ms) and optional AbortSignal, cleaning up listeners/timers.
 */
export function raceWithTimeout<T>(
  task: Promise<T>,
  timeoutMs: number,
  label: string,
  signal?: AbortSignal,
): Promise<T> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException('Loading cancelled', 'AbortError'));
  }
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
      fn();
    };
    const onAbort = () => {
      finish(() => reject(new DOMException('Loading cancelled', 'AbortError')));
    };
    const timer = setTimeout(() => {
      finish(() => reject(new Error(`MTL texture timeout after ${timeoutMs}ms: ${label}`)));
    }, timeoutMs);
    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }
    task.then(
      (val) => finish(() => resolve(val)),
      (err) => finish(() => reject(err)),
    );
  });
}

function isTimeoutError(err: unknown): boolean {
  return err instanceof Error && /timeout/i.test(err.message);
}

/**
 * Decode an image URL into a THREE.Texture with a strict pixel ceiling (<= safeMax)
 * and per-texture timeout/abort cancellation. Uses HTMLImageElement so orientation
 * matches Three.js TextureLoader (flipY = true) across desktop and mobile browsers.
 */
async function loadTextureWithTimeoutAndCap(
  url: string,
  maxSize: number,
  timeoutMs: number,
  displayName: string,
  signal?: AbortSignal,
): Promise<THREE.Texture> {
  if (signal?.aborted) {
    throw new DOMException('Loading cancelled', 'AbortError');
  }
  const safeMax = resolveSafeTextureMaxSize(maxSize);
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.decoding = 'async';

  const decodePromise = new Promise<HTMLImageElement>((resolve, reject) => {
    img.onload = () => {
      img.onload = null;
      img.onerror = null;
      resolve(img);
    };
    img.onerror = () => {
      img.onload = null;
      img.onerror = null;
      reject(new Error(`Failed to decode MTL texture image: ${displayName}`));
    };
    img.src = url;
  });

  let loadedImg: HTMLImageElement;
  try {
    loadedImg = await raceWithTimeout(decodePromise, timeoutMs, displayName, signal);
  } catch (err) {
    img.onload = null;
    img.onerror = null;
    try {
      img.src = '';
    } catch {
      // Ignore browser quirks when resetting cancelled image src
    }
    throw err;
  }

  const origW = loadedImg.naturalWidth || loadedImg.width || 0;
  const origH = loadedImg.naturalHeight || loadedImg.height || 0;
  const dims = computeDownscaledDimensions(origW || 1, origH || 1, safeMax);

  if (dims.scaled && origW > 0 && origH > 0) {
    const canvas = document.createElement('canvas');
    canvas.width = dims.width;
    canvas.height = dims.height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(loadedImg, 0, 0, dims.width, dims.height);
    }
    try {
      loadedImg.src = '';
    } catch {
      // Ignore
    }
    const texture = new THREE.Texture(canvas);
    texture.flipY = true;
    texture.needsUpdate = true;
    return texture;
  }

  const texture = new THREE.Texture(loadedImg);
  texture.flipY = true;
  texture.needsUpdate = true;
  return texture;
}

export interface MtlPreloadOptions {
  materials: MTLLoader.MaterialCreator;
  registry: TextureUrlRegistry;
  urlLabelMap: Map<string, string>;
  tileId: string;
  tileName: string;
  getThrottle: () => ThrottleConfig;
  onProgress?: (update: LoadProgressUpdate) => void;
  tileIssues: TileDiagnosticIssue[];
  signal?: AbortSignal;
  timeoutMs?: number;
  materialTimeoutMs?: number;
  maxTexturePx?: number;
  maxAnisotropy?: number;
  totalTextureCountHint?: number;
  onStage?: (fnName: string, pctHint: number) => void;
  createMaterialFn?: (matName: string) => THREE.Material | Promise<THREE.Material>;
  loadTextureFn?: (
    url: string,
    maxSize: number,
    timeoutMs: number,
    displayName: string,
    signal?: AbortSignal,
  ) => Promise<THREE.Texture>;
}

/**
 * Batched streaming replacement for synchronous MTLLoader.MaterialCreator.preload().
 * - Limits concurrency to 1 (power-save) or 2 (balanced/turbo).
 * - Enforces <= 2048px downsample ceiling before building THREE.Texture.
 * - Applies lightweight texture filtering (no mipmap generation / aniso 1) for 100+ textures or power-save.
 * - Deduplicates identical materials via canonical signature to cut WebGL program/uniform switches.
 * - Wraps every material creation in try/catch + per-material timeout (default 3s) with shared Lambert fallback.
 * - Guarantees a handoff progress event after the last material finishes so UI moves past 74%.
 * - Times out individual slow/hung textures (default 8s) and skips them cleanly.
 */
export async function preloadMtlMaterialsBatched(opts: MtlPreloadOptions): Promise<{
  loadedCount: number;
  skippedCount: number;
  totalUnique: number;
  createdMaterialCount: number;
  reusedMaterialCount: number;
  fallbackMaterialCount: number;
  stalledMaterials: string[];
  lightweightTextures: boolean;
  disposeTextures: () => void;
}> {
  const {
    materials,
    registry,
    urlLabelMap,
    tileId,
    tileName,
    getThrottle,
    onProgress,
    tileIssues,
    signal,
    timeoutMs = MTL_TEXTURE_TIMEOUT_MS,
    materialTimeoutMs = MATERIAL_ASSIGN_TIMEOUT_MS,
    maxTexturePx,
    maxAnisotropy = 1,
    totalTextureCountHint = 0,
    onStage,
    createMaterialFn,
    loadTextureFn = loadTextureWithTimeoutAndCap,
  } = opts;

  const checkAborted = () => {
    if (signal?.aborted) {
      throw new DOMException('Loading cancelled', 'AbortError');
    }
  };

  type MatEntryRef = { matName: string; prop: string; resolvedUrl: string };
  const matInfo = (materials as unknown as {
    materialsInfo?: Record<string, Record<string, string>>;
  }).materialsInfo || {};
  const matNames = Object.keys(matInfo);
  const refs: MatEntryRef[] = [];
  const uniqueMap = new Map<string, string>(); // resolvedUrl -> displayName

  for (const matName of matNames) {
    const props = matInfo[matName];
    if (!props) continue;
    for (const prop of Object.keys(props)) {
      if (!MTL_MAP_PROP_NAMES.has(prop.toLowerCase())) continue;
      const rawVal = props[prop];
      if (!rawVal || typeof rawVal !== 'string') continue;
      const texParams = materials.getTextureParams(rawVal, {});
      const rawUrl = texParams.url ? texParams.url.trim() : '';
      if (!rawUrl) continue;
      const resolvedUrl = registry.resolve(rawUrl);
      refs.push({ matName, prop, resolvedUrl });
      if (!uniqueMap.has(resolvedUrl)) {
        const displayName = urlLabelMap.get(resolvedUrl) || getBaseName(rawUrl) || rawUrl;
        uniqueMap.set(resolvedUrl, displayName);
      }
    }
  }

  const queue = Array.from(uniqueMap.entries()).map(([resolvedUrl, displayName]) => ({
    resolvedUrl,
    displayName,
  }));
  const totalUnique = queue.length;
  const loadedTextures = new Map<string, THREE.Texture>();
  const failedUrls = new Set<string>();
  let settledCount = 0;
  let skippedCount = 0;
  let nextIdx = 0;

  let fallbackTex: THREE.Texture | null = null;
  let sharedFallbackMat: THREE.MeshLambertMaterial | null = null;
  let texturesDisposed = false;
  const disposeTextures = () => {
    if (texturesDisposed) return;
    texturesDisposed = true;
    loadedTextures.forEach((tex) => {
      try {
        tex.dispose();
      } catch {
        // Ignore dispose error
      }
    });
    loadedTextures.clear();
    if (fallbackTex) {
      try {
        fallbackTex.dispose();
      } catch {
        // Ignore dispose error
      }
      fallbackTex = null;
    }
    if (sharedFallbackMat) {
      try {
        sharedFallbackMat.dispose();
      } catch {
        // Ignore dispose error
      }
      sharedFallbackMat = null;
    }
  };

  if (totalUnique > 0) {
    const cfgStart = getThrottle();
    const concurrency = resolveMtlUploadConcurrency(cfgStart);

    const runWorker = async () => {
      while (true) {
        checkAborted();
        const myIdx = nextIdx;
        if (myIdx >= totalUnique) break;
        nextIdx += 1;

        const item = queue[myIdx];
        const cfgNow = getThrottle();
        const safeMax = resolveSafeTextureMaxSize(
          maxTexturePx !== undefined ? maxTexturePx : cfgNow.maxTextureSize,
        );

        onProgress?.({
          percent: 72 + Math.round((settledCount / totalUnique) * 5),
          step: `[${tileName}] [upload] Preloading MTL texture (${Math.min(settledCount + 1, totalUnique)}/${totalUnique}) · ${item.displayName}`,
        });

        try {
          const tex = await loadTextureFn(
            item.resolvedUrl,
            safeMax,
            timeoutMs,
            item.displayName,
            signal,
          );
          checkAborted();
          loadedTextures.set(item.resolvedUrl, tex);
        } catch (texErr) {
          if ((texErr as Error)?.name === 'AbortError' || signal?.aborted) {
            throw new DOMException('Loading cancelled', 'AbortError');
          }
          failedUrls.add(item.resolvedUrl);
          skippedCount += 1;
          const detail = texErr instanceof Error ? texErr.message : String(texErr);
          const timedOut = isTimeoutError(texErr);
          tileIssues.push(
            createDiagnosticIssue({
              severity: 'warning',
              code: 'MISSING_TEXTURE',
              tileId,
              tileName,
              title: timedOut ? 'MTL 貼圖上傳逾時（已跳過）' : 'MTL 貼圖載入失敗（已跳過）',
              reason: timedOut
                ? `貼圖「${item.displayName}」超過 ${Math.round(timeoutMs / 1000)}s 仍未完成載入／解碼，已跳過並改用純色以免卡死。`
                : `貼圖「${item.displayName}」在建立 WebGL Texture 時發生錯誤，已跳過並改用純色。`,
              suggestion: '建議切換至「Power Save」降低貼圖尺寸上限，或檢查該貼圖檔是否過大／損毀。',
              detail,
            }),
          );
        }

        settledCount += 1;
        onProgress?.({
          percent: 72 + Math.round((settledCount / totalUnique) * 5),
          step: `[${tileName}] [upload] Preloaded MTL texture (${settledCount}/${totalUnique}) · ${item.displayName}`,
        });
        // Always yield one tick after each texture so Cancel clicks and repaints fire cleanly
        await yieldForPaint();
      }
    };

    try {
      const workers: Promise<void>[] = [];
      for (let w = 0; w < Math.min(concurrency, totalUnique); w++) {
        workers.push(runWorker());
      }
      await raceWithAbort(Promise.all(workers), signal);
    } catch (err) {
      disposeTextures();
      throw err;
    }
  }

  let createdMaterialCount = 0;
  let reusedMaterialCount = 0;
  let fallbackMaterialCount = 0;
  const stalledMaterials: string[] = [];
  const texPolicy = resolveLightweightTexturePolicy({
    textureCount: Math.max(totalUnique, totalTextureCountHint),
    mode: getThrottle().mode,
    maxAnisotropy,
  });

  try {
    checkAborted();
    // Apply lightweight/consistent filtering policy once per unique texture before material creation
    loadedTextures.forEach((tex) => {
      tex.generateMipmaps = texPolicy.generateMipmaps;
      tex.minFilter = texPolicy.minFilter;
      tex.magFilter = texPolicy.magFilter;
      tex.anisotropy = texPolicy.anisotropy;
    });

    // Strip failed/timed-out texture entries so MTLLoader falls back cleanly to solid colors
    for (const ref of refs) {
      if (failedUrls.has(ref.resolvedUrl) || !loadedTextures.has(ref.resolvedUrl)) {
        const props = matInfo[ref.matName];
        if (props && ref.prop in props) {
          delete props[ref.prop];
        }
      }
    }

    // Override loadTexture so materials.create() only consumes pre-warmed cached textures
    // and never fires unthrottled TextureLoader.load() bursts.
    (materials as unknown as {
      loadTexture: (url: string, mapping?: THREE.Mapping) => THREE.Texture;
    }).loadTexture = (url: string, mapping?: THREE.Mapping): THREE.Texture => {
      const resolved = loadedTextures.has(url) ? url : registry.resolve(url);
      const cached = loadedTextures.get(resolved);
      if (cached) {
        if (mapping !== undefined) cached.mapping = mapping;
        return cached;
      }
      if (!fallbackTex) {
        fallbackTex = new THREE.Texture();
      }
      return fallbackTex;
    };

    // Build signature map of valid resolved textures per material for deduplication
    const resolvedMapsByMat = new Map<string, Record<string, string>>();
    for (const ref of refs) {
      if (failedUrls.has(ref.resolvedUrl) || !loadedTextures.has(ref.resolvedUrl)) continue;
      let bucket = resolvedMapsByMat.get(ref.matName);
      if (!bucket) {
        bucket = {};
        resolvedMapsByMat.set(ref.matName, bucket);
      }
      bucket[ref.prop.toLowerCase()] = ref.resolvedUrl;
    }

    const sharedBySignature = new Map<string, THREE.Material>();
    const matsRecordHolder = materials as unknown as { materials?: Record<string, THREE.Material> };
    if (!matsRecordHolder.materials) {
      matsRecordHolder.materials = {};
    }
    const matsCache = matsRecordHolder.materials;
    const getFallbackLambert = (): THREE.MeshLambertMaterial => {
      if (!sharedFallbackMat) {
        sharedFallbackMat = new THREE.MeshLambertMaterial({
          name: 'csdi_fallback_lambert',
          color: 0xd1d5db,
          side: THREE.DoubleSide,
        });
      }
      return sharedFallbackMat;
    };

    // Pre-build cached/deduplicated materials in chunks of 8-12 with per-material try/catch + 3s timeout
    const totalMats = matNames.length;
    if (totalMats > 0) {
      onStage?.(`preloadMtlMaterialsBatched:assignMaterials(0/${totalMats})`, 77);
      onProgress?.({
        percent: 77,
        step: `[${tileName}] [upload] Assigning materials (0/${totalMats})${texPolicy.lightweight ? ' · light-tex' : ''}`,
      });
      await waitPaintSafe(40);
    }
    for (let i = 0; i < totalMats; i++) {
      checkAborted();
      const matName = matNames[i];
      const props = matInfo[matName] as Record<string, unknown> | undefined;
      const mapUrls = resolvedMapsByMat.get(matName) || {};
      const sig = computeMaterialSignature(props, mapUrls);
      const existing = sharedBySignature.get(sig);
      if (existing) {
        matsCache[matName] = existing;
        reusedMaterialCount += 1;
      } else {
        onStage?.(`preloadMtlMaterialsBatched:createMaterial(${matName})`, 77);
        try {
          const created = await runMaterialCreateWithTimeout(
            () => (createMaterialFn ? createMaterialFn(matName) : materials.create(matName)),
            materialTimeoutMs,
            matName,
            signal,
          );
          checkAborted();
          if (created) {
            matsCache[matName] = created;
            sharedBySignature.set(sig, created);
            createdMaterialCount += 1;
          } else {
            throw new Error(`createMaterial(${matName}) returned empty material`);
          }
        } catch (matErr) {
          if ((matErr as Error)?.name === 'AbortError' || signal?.aborted) {
            throw new DOMException('Loading cancelled', 'AbortError');
          }
          fallbackMaterialCount += 1;
          stalledMaterials.push(matName);
          matsCache[matName] = getFallbackLambert();
          const detail = matErr instanceof Error ? matErr.message : String(matErr);
          const timedOut = isTimeoutError(matErr);
          try {
            console.warn(
              `[CSDI-3D] Material fallback in preloadMtlMaterialsBatched:createMaterial(${matName}): ${detail}`,
            );
          } catch {
            // Ignore console errors
          }
          tileIssues.push(
            createDiagnosticIssue({
              severity: 'warning',
              code: 'TILE_LOAD_ERROR',
              tileId,
              tileName,
              title: timedOut ? '材質建構逾時（已改用備援材質）' : '材質掛載失敗（已改用備援材質）',
              reason: timedOut
                ? `材質「${matName}」於 preloadMtlMaterialsBatched:createMaterial 超過 ${Math.round(materialTimeoutMs / 1000)}s 未回應，已切換至共用 Lambert 備援材質以免卡死。`
                : `材質「${matName}」於 preloadMtlMaterialsBatched:createMaterial 發生例外，已切換至共用 Lambert 備援材質繼續載入。`,
              suggestion: '若出現大量備援材質，建議切換至「Power Save」或檢查對應 .mtl 項目格式。',
              detail,
            }),
          );
        }
      }

      const batchSize = resolveMaterialAssignBatchSize(getThrottle());
      if ((i + 1) % batchSize === 0 || i + 1 === totalMats) {
        const reusedTag = reusedMaterialCount > 0 ? ` · ${reusedMaterialCount} shared` : '';
        const fallbackTag = fallbackMaterialCount > 0 ? ` · ${fallbackMaterialCount} fallback` : '';
        onProgress?.({
          percent: 77,
          step: `[${tileName}] [upload] Assigning materials (${i + 1}/${totalMats}) · ${matName}${reusedTag}${fallbackTag}`,
        });
        await yieldForPaint();
      }
    }

    // Guaranteed post-material handoff so UI always advances past 74% into Web Worker OBJ streaming parse
    checkAborted();
    onStage?.('preloadMtlMaterialsBatched:handoff', 78);
    const finalReusedTag = reusedMaterialCount > 0 ? ` · ${reusedMaterialCount} shared` : '';
    const finalFallbackTag = fallbackMaterialCount > 0 ? ` · ${fallbackMaterialCount} fallback` : '';
    onProgress?.({
      percent: 78,
      step: `[${tileName}] [upload] Materials ready (${totalMats}/${totalMats}${finalReusedTag}${finalFallbackTag}) · handoff -> parseObjWorker`,
    });
    await waitPaintSafe(40);
  } catch (err) {
    disposeTextures();
    throw err;
  }

  return {
    loadedCount: loadedTextures.size,
    skippedCount,
    totalUnique,
    createdMaterialCount,
    reusedMaterialCount,
    fallbackMaterialCount,
    stalledMaterials,
    lightweightTextures: texPolicy.lightweight,
    disposeTextures,
  };
}

export interface LoadedTileAsset {
  tileId: string;
  object: THREE.Object3D;
  registry: TextureUrlRegistry;
  vertexCount: number;
  triangleCount: number;
  textureCount: number;
  estimatedMemoryBytes: number;
  rawBounds: THREE.Box3;
  issues: TileDiagnosticIssue[];
}

// Use native DecompressionStream / inline deflate without external worker scripts so
// subpath deployments, strict CSP, and standalone HTML work reliably out-of-the-box.
configureZipJs({ useWebWorkers: false });

export const JSZIP_LEGACY_FALLBACK_MAX_BYTES = 512 * 1024 * 1024; // 512 MB cap for legacy JSZip fallback
export const ZIP64_BOUNDARY_BYTES = 2 * 1024 * 1024 * 1024; // 2 GiB (32-bit signed offset limit)

export type ZipEngineKind = 'zip.js' | 'jszip' | 'folder' | 'url';

export interface LoadedModelBundle {
  rootGroup: THREE.Group;
  modelObject: THREE.Object3D;
  source: ArchiveDataSource;
  archiveKey: string;
  zip: JSZip | null;
  zipReader: ZipReader<unknown> | null;
  zipEngine: ZipEngineKind;
  archiveBytes: number;
  isZip64: boolean;
  grouped: GroupedArchiveResult;
  assetMaps: FlatAssetMaps;
  quickStatsByTileId: Map<string, ObjQuickStats>;
  usedWorker: boolean;
  skippedJunkCount: number;
  loadedTiles: Map<string, LoadedTileAsset>;
  failedTileIds: Set<string>;
  issues: TileDiagnosticIssue[];
  sharedOrigin: THREE.Vector3 | null;
  sharedMinElev: number | null;
  vertexCount: number;
  triangleCount: number;
  textureCount: number;
  estimatedMemoryBytes: number;
  alignmentDistance: number;
  recommendedNear: number;
  recommendedFar: number;
}

const sharedYielder = new TimeSliceYielder();

function yieldMainThread(pauseMs: number): Promise<void> {
  return sharedYielder.maybeYield(0, pauseMs).then(() => undefined);
}

function mimeTypeForPath(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.bmp')) return 'image/bmp';
  return 'image/jpeg';
}

function getZipEntryUncompressedSize(entry: JSZip.JSZipObject): number {
  const internal = entry as JSZip.JSZipObject & {
    _data?: { uncompressedSize?: number; compressedSize?: number };
  };
  if (typeof internal._data?.uncompressedSize === 'number' && internal._data.uncompressedSize >= 0) {
    return internal._data.uncompressedSize;
  }
  if (typeof internal._data?.compressedSize === 'number' && internal._data.compressedSize >= 0) {
    return internal._data.compressedSize;
  }
  return 0;
}

/**
 * Fast header-only image dimension parser (PNG, JPEG, WebP, GIF) reading at most 64KB.
 * Avoids decoding full pixel buffers just to check whether downscaling is needed.
 */
export async function readImageHeaderDimensions(
  blob: Blob,
): Promise<{ width: number; height: number } | null> {
  try {
    const slice = blob.slice(0, 65536);
    const buf = new Uint8Array(await slice.arrayBuffer());
    const len = buf.length;
    if (len < 10) return null;

    // PNG: 8-byte signature + IHDR chunk (width @ 16, height @ 20 uint32 BE)
    if (
      len >= 24 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    ) {
      const width =
        ((buf[16] << 24) | (buf[17] << 16) | (buf[18] << 8) | buf[19]) >>> 0;
      const height =
        ((buf[20] << 24) | (buf[21] << 16) | (buf[22] << 8) | buf[23]) >>> 0;
      return width > 0 && height > 0 ? { width, height } : null;
    }

    // GIF: GIF87a / GIF89a (width @ 6, height @ 8 uint16 LE)
    if (
      len >= 10 &&
      buf[0] === 0x47 &&
      buf[1] === 0x49 &&
      buf[2] === 0x46 &&
      buf[3] === 0x38
    ) {
      const width = buf[6] | (buf[7] << 8);
      const height = buf[8] | (buf[9] << 8);
      return width > 0 && height > 0 ? { width, height } : null;
    }

    // WebP: RIFF....WEBP (VP8X / VP8 / VP8L)
    if (
      len >= 30 &&
      buf[0] === 0x52 &&
      buf[1] === 0x49 &&
      buf[2] === 0x46 &&
      buf[3] === 0x46 &&
      buf[8] === 0x57 &&
      buf[9] === 0x45 &&
      buf[10] === 0x42 &&
      buf[11] === 0x50
    ) {
      const chunk =
        String.fromCharCode(buf[12], buf[13], buf[14], buf[15]);
      if (chunk === 'VP8X' && len >= 30) {
        const width = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
        const height = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
        return width > 0 && height > 0 ? { width, height } : null;
      }
      if (
        chunk === 'VP8 ' &&
        len >= 30 &&
        buf[23] === 0x9d &&
        buf[24] === 0x01 &&
        buf[25] === 0x2a
      ) {
        const width = (buf[26] | (buf[27] << 8)) & 0x3fff;
        const height = (buf[28] | (buf[29] << 8)) & 0x3fff;
        return width > 0 && height > 0 ? { width, height } : null;
      }
      if (chunk === 'VP8L' && len >= 25 && buf[20] === 0x2f) {
        const b1 = buf[21];
        const b2 = buf[22];
        const b3 = buf[23];
        const b4 = buf[24];
        const width = 1 + (((b2 & 0x3f) << 8) | b1);
        const height = 1 + (((b4 & 0x0f) << 10) | (b3 << 2) | ((b2 & 0xc0) >> 6));
        return width > 0 && height > 0 ? { width, height } : null;
      }
    }

    // JPEG: SOI (FF D8), scan markers until SOF0..SOF15 (excluding DHT/JPG/DAC)
    if (buf[0] === 0xff && buf[1] === 0xd8) {
      let i = 2;
      while (i + 9 < len) {
        if (buf[i] !== 0xff) {
          i += 1;
          continue;
        }
        while (i < len && buf[i] === 0xff) i += 1;
        if (i >= len) return null;
        const marker = buf[i];
        i += 1;
        if (marker === 0xd9 || marker === 0xda) return null; // EOI / SOS
        if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue; // standalone
        if (i + 2 > len) return null;
        const segLen = (buf[i] << 8) | buf[i + 1];
        if (segLen < 2 || i + segLen > len) return null;
        if (
          marker >= 0xc0 &&
          marker <= 0xcf &&
          marker !== 0xc4 &&
          marker !== 0xc8 &&
          marker !== 0xcc
        ) {
          if (segLen < 7 || i + 7 > len) return null;
          const height = (buf[i + 3] << 8) | buf[i + 4];
          const width = (buf[i + 5] << 8) | buf[i + 6];
          return width > 0 && height > 0 ? { width, height } : null;
        }
        i += segLen;
      }
    }
  } catch {
    return null;
  }
  return null;
}

function hasAlphaChannelFast(sourceCanvas: HTMLCanvasElement): boolean {
  try {
    const probe = document.createElement('canvas');
    probe.width = 32;
    probe.height = 32;
    const pctx = probe.getContext('2d', { willReadFrequently: true });
    if (!pctx) return true;
    pctx.drawImage(sourceCanvas, 0, 0, 32, 32);
    const data = pctx.getImageData(0, 0, 32, 32).data;
    probe.width = 0;
    probe.height = 0;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 250) return true;
    }
    return false;
  } catch {
    return true;
  }
}

async function maybeDownscaleBlob(
  blob: Blob,
  maxSize: number,
  mimeType: string,
): Promise<{ blob: Blob; width: number; height: number }> {
  const safeMax = resolveSafeTextureMaxSize(maxSize);

  // Fast path: inspect header bytes first so in-limit textures skip full pixel decode entirely
  const headerDims = await readImageHeaderDimensions(blob);
  if (headerDims) {
    const fastPlan = computeDownscaledDimensions(headerDims.width, headerDims.height, safeMax);
    if (!fastPlan.scaled) {
      return { blob, width: headerDims.width, height: headerDims.height };
    }
    if (typeof createImageBitmap !== 'function') {
      return { blob, width: headerDims.width, height: headerDims.height };
    }

    // Single-pass decode + resize (avoids double full-image decode)
    let drawSource: ImageBitmap | null = null;
    try {
      drawSource = await createImageBitmap(blob, {
        resizeWidth: fastPlan.width,
        resizeHeight: fastPlan.height,
        resizeQuality: 'medium',
        colorSpaceConversion: 'none',
        premultiplyAlpha: 'none',
      });
    } catch {
      try {
        drawSource = await createImageBitmap(blob);
      } catch {
        drawSource = null;
      }
    }
    if (!drawSource) {
      return { blob, width: headerDims.width, height: headerDims.height };
    }

    const canvas = document.createElement('canvas');
    canvas.width = fastPlan.width;
    canvas.height = fastPlan.height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'medium';
      ctx.drawImage(drawSource, 0, 0, fastPlan.width, fastPlan.height);
    }
    drawSource.close();

    const encodeType =
      mimeType === 'image/png' && hasAlphaChannelFast(canvas) ? 'image/png' : 'image/jpeg';
    const resizedBlob = await new Promise<Blob>((resolve) => {
      canvas.toBlob((out) => resolve(out || blob), encodeType, 0.86);
    });
    canvas.width = 0;
    canvas.height = 0;
    return { blob: resizedBlob, width: fastPlan.width, height: fastPlan.height };
  }

  // Fallback path (uncommon format or header beyond 64KB): decode AT MOST ONCE
  if (typeof createImageBitmap !== 'function') {
    return { blob, width: 512, height: 512 };
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob, {
      colorSpaceConversion: 'none',
      premultiplyAlpha: 'none',
    });
  } catch {
    bitmap = await createImageBitmap(blob);
  }
  const origW = bitmap.width;
  const origH = bitmap.height;
  const dims = computeDownscaledDimensions(origW, origH, safeMax);
  if (!dims.scaled) {
    bitmap.close();
    return { blob, width: origW, height: origH };
  }

  // Reuse already-decoded bitmap directly instead of decoding the blob a second time
  const canvas = document.createElement('canvas');
  canvas.width = dims.width;
  canvas.height = dims.height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'medium';
    ctx.drawImage(bitmap, 0, 0, dims.width, dims.height);
  }
  bitmap.close();

  const encodeType =
    mimeType === 'image/png' && hasAlphaChannelFast(canvas) ? 'image/png' : 'image/jpeg';
  const resizedBlob = await new Promise<Blob>((resolve) => {
    canvas.toBlob((out) => resolve(out || blob), encodeType, 0.86);
  });
  // Release backing store immediately on mobile WebKit/Chromium
  canvas.width = 0;
  canvas.height = 0;

  return { blob: resizedBlob, width: dims.width, height: dims.height };
}

/**
 * Strict single-concurrency queue so multiple tabs never unzip/parse simultaneously
 * and crash mobile browser memory.
 */
export class ZipConcurrencyQueue {
  private chain: Promise<void> = Promise.resolve();
  private pendingCount = 0;

  enqueue<T>(task: () => Promise<T>): Promise<T> {
    this.pendingCount += 1;
    const run = this.chain.then(
      () => task(),
      () => task(),
    );
    this.chain = run.then(
      () => {
        this.pendingCount = Math.max(0, this.pendingCount - 1);
      },
      () => {
        this.pendingCount = Math.max(0, this.pendingCount - 1);
      },
    );
    return run;
  }

  getPendingCount(): number {
    return this.pendingCount;
  }
}

export function recalcBundleTotals(bundle: LoadedModelBundle): void {
  let vertexCount = 0;
  let triangleCount = 0;
  let textureCount = 0;
  let estimatedMemoryBytes = 0;
  for (const tile of bundle.loadedTiles.values()) {
    vertexCount += tile.vertexCount;
    triangleCount += tile.triangleCount;
    textureCount += tile.textureCount;
    estimatedMemoryBytes += tile.estimatedMemoryBytes;
  }
  bundle.vertexCount = vertexCount;
  bundle.triangleCount = triangleCount;
  bundle.textureCount = textureCount;
  bundle.estimatedMemoryBytes = estimatedMemoryBytes;
}

export function applyAxisOrientationAndCenter(
  rootGroup: THREE.Group,
  modelObject: THREE.Object3D,
  axisMode: AxisMode,
): { distance: number; near: number; far: number } {
  modelObject.position.set(0, 0, 0);
  modelObject.rotation.set(0, 0, 0);
  modelObject.updateMatrixWorld(true);

  if (axisMode === 'z-up') {
    // Rotate -90 deg around X so architectural +Z becomes Three.js +Y
    modelObject.rotation.x = -Math.PI / 2;
  }
  modelObject.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(modelObject);
  if (box.isEmpty()) {
    return { distance: 180, near: 0.5, far: 100000 };
  }

  const center = box.getCenter(new THREE.Vector3());
  // Center horizontally at (0, 0) and rest bottom slightly above/at Y=0
  modelObject.position.set(-center.x, -box.min.y, -center.z);
  rootGroup.updateMatrixWorld(true);

  const centeredBox = new THREE.Box3().setFromObject(rootGroup);
  const plan = computeAlignmentPlan(centeredBox.min, centeredBox.max, 45);
  return {
    distance: plan.recommendedCameraDistance,
    near: plan.recommendedNear,
    far: plan.recommendedFar,
  };
}

function disposeObject3D(obj: THREE.Object3D): void {
  const disposedGeometries = new Set<THREE.BufferGeometry>();
  const disposedMaterials = new Set<THREE.Material>();
  const disposedTextures = new Set<THREE.Texture>();

  const textureProps = [
    'map',
    'normalMap',
    'roughnessMap',
    'metalnessMap',
    'aoMap',
    'emissiveMap',
    'bumpMap',
    'alphaMap',
    'specularMap',
    'lightMap',
    'displacementMap',
  ] as const;

  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry && !disposedGeometries.has(mesh.geometry)) {
      disposedGeometries.add(mesh.geometry);
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        if (!mat || disposedMaterials.has(mat)) continue;
        disposedMaterials.add(mat);
        const matRecord = mat as unknown as Record<string, unknown>;
        for (const prop of textureProps) {
          const tex = matRecord[prop];
          if (tex instanceof THREE.Texture && !disposedTextures.has(tex)) {
            disposedTextures.add(tex);
            tex.dispose();
          }
        }
        mat.dispose();
      }
    }
  });
}

export function disposeLoadedTile(bundle: LoadedModelBundle, tileId: string): boolean {
  const asset = bundle.loadedTiles.get(tileId);
  if (!asset) return false;
  bundle.modelObject.remove(asset.object);
  disposeObject3D(asset.object);
  asset.registry.revokeAll();
  bundle.loadedTiles.delete(tileId);
  recalcBundleTotals(bundle);
  return true;
}

/**
 * Evicts all GPU Geometry / Material / Texture / Blob URLs from a bundle and clears
 * its temporary ZIP entry cache while keeping lightweight tile metadata intact
 * so the tab can reload on demand when reactivated.
 */
export function evictBundleGpuResources(bundle: LoadedModelBundle | null | undefined): number {
  if (!bundle) return 0;
  let evicted = 0;
  for (const tileId of Array.from(bundle.loadedTiles.keys())) {
    if (disposeLoadedTile(bundle, tileId)) {
      evicted += 1;
    }
  }
  const extSource = bundle.source as ExtendedArchiveSource;
  extSource.clearCache?.();
  return evicted;
}

export function disposeModelBundle(bundle: LoadedModelBundle | null | undefined): void {
  if (!bundle) return;
  evictBundleGpuResources(bundle);
  if (bundle.zipReader) {
    bundle.zipReader.close().catch(() => {});
    bundle.zipReader = null;
  }
  bundle.zip = null;
  bundle.rootGroup.clear();
  bundle.modelObject.clear();
}

export function getTileWorldBounds(bundle: LoadedModelBundle, tileId: string): THREE.Box3 | null {
  const asset = bundle.loadedTiles.get(tileId);
  if (!asset) return null;
  bundle.rootGroup.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(asset.object);
  return box.isEmpty() ? null : box;
}

const CHUNK_READ_SIZE = 4 * 1024 * 1024; // 4 MB chunks for Android content:// fallback

function readWithFileReader(file: Blob): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(reader.result);
      } else {
        reject(new Error('FileReader did not return an ArrayBuffer.'));
      }
    };
    reader.onerror = () => {
      reject(reader.error || new Error('FileReader failed to read file.'));
    };
    reader.onabort = () => {
      reject(new DOMException('File reading aborted', 'AbortError'));
    };
    reader.readAsArrayBuffer(file);
  });
}

/**
 * Reads a local File into an ArrayBuffer using stream-first layered fallbacks for Android Chrome / Kiwi Browser:
 * 1) file.stream() (zero redundant full-string copy, pre-allocated Uint8Array when size is known)
 * 2) chunked file.slice().arrayBuffer() (4 MB chunks)
 * 3) file.arrayBuffer()
 * 4) FileReader.readAsArrayBuffer(file)
 *
 * Throws ZipStageError('file-read', originalError, attempts) so permission/read errors are
 * never misclassified as CORRUPT_ZIP.
 */
export async function readLocalFileBytesWithFallback(
  file: Pick<File, 'name' | 'size' | 'slice' | 'arrayBuffer'> & { stream?: () => ReadableStream<Uint8Array> },
  onProgress?: (update: LoadProgressUpdate) => void,
  signal?: AbortSignal,
  fileReaderFn: (blob: Blob) => Promise<ArrayBuffer> = readWithFileReader,
): Promise<ArrayBuffer> {
  const attempts: string[] = [];
  let permissionErr: unknown = null;
  let lastErr: unknown = null;

  const rememberError = (label: string, err: unknown) => {
    attempts.push(`${label} 失敗`);
    lastErr = err;
    if (!permissionErr && isFilePermissionError(err)) {
      permissionErr = err;
    }
  };

  if (file.size === 0) {
    throw new ZipStageError('file-read', new Error('Selected file is empty (0 bytes).'), ['size=0']);
  }

  // Attempt 1: Streaming read via file.stream() (minimal extra copies)
  if (typeof file.stream === 'function') {
    try {
      const reader = file.stream().getReader();
      try {
        const knownSize = file.size > 0 ? file.size : 0;
        let out = knownSize > 0 ? new Uint8Array(knownSize) : null;
        let offset = 0;
        const extraChunks: Uint8Array[] = [];
        let lastReport = 0;

        while (true) {
          if (signal?.aborted) {
            await reader.cancel().catch(() => {});
            throw new DOMException('Loading cancelled', 'AbortError');
          }
          const { value, done } = await reader.read();
          if (done) break;
          if (!value || value.byteLength === 0) continue;

          if (out && offset + value.byteLength <= out.byteLength) {
            out.set(value, offset);
            offset += value.byteLength;
          } else {
            if (out) {
              extraChunks.push(out.subarray(0, offset));
              out = null;
            }
            extraChunks.push(value);
            offset += value.byteLength;
          }

          if (onProgress && knownSize > 0) {
            const pct = Math.min(100, Math.round((offset / knownSize) * 100));
            if (pct - lastReport >= 5 || pct === 100) {
              lastReport = pct;
              onProgress({
                percent: 5 + Math.round((pct / 100) * 8),
                step: `Streaming file (${pct}%)`,
              });
            }
          }
        }

        if (out) {
          return offset === out.byteLength ? out.buffer : out.buffer.slice(0, offset);
        }
        const merged = new Uint8Array(offset);
        let pos = 0;
        for (let i = 0; i < extraChunks.length; i++) {
          merged.set(extraChunks[i], pos);
          pos += extraChunks[i].byteLength;
        }
        return merged.buffer;
      } finally {
        reader.releaseLock();
      }
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') throw err;
      rememberError('file.stream()', err);
    }
  }

  // Attempt 2: Chunked file.slice().arrayBuffer()
  if (typeof file.slice === 'function') {
    try {
      const merged = new Uint8Array(file.size);
      let offset = 0;
      while (offset < file.size) {
        if (signal?.aborted) {
          throw new DOMException('Loading cancelled', 'AbortError');
        }
        const end = Math.min(file.size, offset + CHUNK_READ_SIZE);
        const chunkBuf = await file.slice(offset, end).arrayBuffer();
        merged.set(new Uint8Array(chunkBuf), offset);
        offset = end;
        onProgress?.({
          percent: 5 + Math.round((offset / file.size) * 8),
          step: `Reading file chunks (${Math.round((offset / file.size) * 100)}%)`,
        });
      }
      return merged.buffer;
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') throw err;
      rememberError('file.slice()', err);
    }
  }

  // Attempt 3: Native arrayBuffer()
  if (typeof file.arrayBuffer === 'function') {
    try {
      return await file.arrayBuffer();
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') throw err;
      rememberError('arrayBuffer()', err);
    }
  }

  // Attempt 4: FileReader fallback
  if (typeof FileReader !== 'undefined' || fileReaderFn !== readWithFileReader) {
    try {
      onProgress?.({ percent: 8, step: 'Retrying read with FileReader...' });
      return await fileReaderFn(file as unknown as Blob);
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') throw err;
      rememberError('FileReader', err);
    }
  }

  throw new ZipStageError('file-read', permissionErr ?? lastErr ?? new Error('Unable to read local file.'), attempts);
}

type ExtendedArchiveSource = ArchiveDataSource & {
  getStream?: (path: string) => ReadableStream<Uint8Array> | null;
  getRawFile?: (path: string) => File | null;
  clearCache?: () => void;
};

function wrapZipEntryReadError(
  err: unknown,
  attemptLabel: string,
  ctx: RuntimeArchiveContext,
): Error {
  if ((err as Error)?.name === 'AbortError') return err as Error;
  if (isFilePermissionError(err)) {
    return new ZipStageError('file-read', err, [attemptLabel], ctx);
  }
  const msg = extractErrorMessage(err);
  if (isZip64OrOffsetLimitError(msg) || isZipSignatureOrCorruptionError(msg)) {
    return new ZipStageError('unzip', err, [attemptLabel], ctx);
  }
  return err instanceof Error ? err : new Error(msg);
}

/**
 * Wraps a @zip.js/zip.js entry map with:
 * - A serialized single-concurrency read queue (prevents overlapping seeks on large ZIP64 blobs).
 * - A bounded short-lived LRU entry cache (skips >6 MB OBJs so temp buffers free immediately).
 */
export function createZipJsArchiveSource(
  entriesMap: Map<string, FileEntry>,
  entries: ArchiveEntryMeta[],
  archiveCtx: RuntimeArchiveContext,
): ExtendedArchiveSource {
  const readQueue = new ZipConcurrencyQueue();
  const textCache = new BoundedLruCache<string>(12, 8 * 1024 * 1024);
  const blobCache = new BoundedLruCache<Blob>(ZIP_ENTRY_CACHE_MAX_ITEMS, ZIP_ENTRY_CACHE_MAX_BYTES);

  return {
    kind: 'zip',
    entries,
    hasFile: (path) => entriesMap.has(path),
    clearCache: () => {
      textCache.clear();
      blobCache.clear();
    },
    readText: async (path) => {
      const cached = textCache.get(path);
      if (cached !== undefined) return cached;
      const entry = entriesMap.get(path);
      if (!entry) throw new Error(`Entry not found in ZIP: ${path}`);
      return readQueue.enqueue(async () => {
        const cachedAgain = textCache.get(path);
        if (cachedAgain !== undefined) return cachedAgain;
        try {
          const text = await entry.getData(new TextWriter());
          // Only cache small/medium text entries (.mtl / small .obj) so giant OBJs release RAM immediately
          if (text.length <= MAX_CACHEABLE_ENTRY_BYTES) {
            textCache.set(path, text, text.length * 2);
          }
          return text;
        } catch (err) {
          throw wrapZipEntryReadError(err, 'zip.js entry.getData(TextWriter)', archiveCtx);
        }
      });
    },
    readBlob: async (path, fallbackMime) => {
      const cached = blobCache.get(path);
      if (cached) return cached;
      const entry = entriesMap.get(path);
      if (!entry) throw new Error(`Entry not found in ZIP: ${path}`);
      const mime = fallbackMime || mimeTypeForPath(path);
      return readQueue.enqueue(async () => {
        const cachedAgain = blobCache.get(path);
        if (cachedAgain) return cachedAgain;
        try {
          const rawBlob = await entry.getData(new BlobWriter(mime));
          const typed = rawBlob.type ? rawBlob : new Blob([rawBlob], { type: mime });
          if (typed.size <= MAX_CACHEABLE_ENTRY_BYTES) {
            blobCache.set(path, typed, typed.size);
          }
          return typed;
        } catch (err) {
          throw wrapZipEntryReadError(err, 'zip.js entry.getData(BlobWriter)', archiveCtx);
        }
      });
    },
  };
}

function createZipArchiveSource(zip: JSZip, entries: ArchiveEntryMeta[]): ExtendedArchiveSource {
  return {
    kind: 'zip',
    entries,
    hasFile: (path) => Boolean(zip.files[path] && !zip.files[path].dir),
    readText: async (path) => {
      const entry = zip.files[path];
      if (!entry) throw new Error(`Entry not found in ZIP: ${path}`);
      return entry.async('string');
    },
    readBlob: async (path, fallbackMime) => {
      const entry = zip.files[path];
      if (!entry) throw new Error(`Entry not found in ZIP: ${path}`);
      const raw = await entry.async('blob');
      return raw.type ? raw : new Blob([raw], { type: fallbackMime || mimeTypeForPath(path) });
    },
  };
}

function createFolderArchiveSource(
  validFiles: FilteredFolderFile<File>[],
  onProgress?: (update: LoadProgressUpdate) => void,
  signal?: AbortSignal,
): ExtendedArchiveSource {
  const fileMap = new Map<string, File>();
  const entries: ArchiveEntryMeta[] = new Array(validFiles.length);
  for (let i = 0; i < validFiles.length; i++) {
    const item = validFiles[i];
    fileMap.set(item.path, item.file);
    entries[i] = { path: item.path, sizeBytes: item.file.size || 0 };
  }
  const decoder = new TextDecoder('utf-8');
  return {
    kind: 'folder',
    entries,
    hasFile: (path) => fileMap.has(path),
    getStream: (path) => {
      const file = fileMap.get(path);
      return file && typeof file.stream === 'function' ? file.stream() : null;
    },
    getRawFile: (path) => fileMap.get(path) || null,
    readText: async (path) => {
      const file = fileMap.get(path);
      if (!file) throw new Error(`File not found in folder: ${path}`);
      const buf = await readLocalFileBytesWithFallback(file, onProgress, signal);
      return decoder.decode(buf);
    },
    readBlob: async (path, fallbackMime) => {
      const file = fileMap.get(path);
      if (!file) throw new Error(`File not found in folder: ${path}`);
      const buf = await readLocalFileBytesWithFallback(file, onProgress, signal);
      return new Blob([buf], { type: file.type || fallbackMime || mimeTypeForPath(path) });
    },
  };
}

interface BundleBuildMeta {
  zipReader?: ZipReader<unknown> | null;
  zipEngine: ZipEngineKind;
  archiveBytes: number;
  isZip64: boolean;
}

async function buildBundleFromSource(
  source: ArchiveDataSource,
  zip: JSZip | null,
  archiveName: string,
  skippedJunkCount: number,
  onProgress: (update: LoadProgressUpdate) => void,
  signal: AbortSignal | undefined,
  meta: BundleBuildMeta,
): Promise<LoadedModelBundle> {
  if (signal?.aborted) {
    throw new DOMException('Loading cancelled', 'AbortError');
  }

  onProgress({ percent: 20, step: 'Indexing & sorting tiles in background worker' });

  // Offload pre-filtering, flat O(1) basename Map matching, grouping & natural sorting to inline Blob Web Worker
  // WITHOUT eagerly decompressing/reading every .obj and .mtl payload across subfolders.
  const workerRes = await indexEntriesInWorker(source.entries, archiveName, signal);
  const grouped = workerRes.grouped;
  const totalSkipped = skippedJunkCount + workerRes.skippedCount;

  if (grouped.tiles.length === 0) {
    throw new Error('No .obj file found inside this archive or folder.');
  }

  const assetMaps = buildFlatAssetMaps(workerRes.validEntries);
  const totalUncompressedBytes = source.entries.reduce((sum, e) => sum + e.sizeBytes, 0);
  const deviceMemoryGb =
    typeof navigator !== 'undefined' && 'deviceMemory' in navigator
      ? Number((navigator as Navigator & { deviceMemory?: number }).deviceMemory) || undefined
      : undefined;

  const issues = detectArchiveDiagnostics(
    grouped,
    undefined,
    {
      totalUncompressedBytes,
      deviceMemoryGb,
      isStreamingZip: meta.zipEngine === 'zip.js',
      archiveFileBytes: meta.archiveBytes,
      isZip64: meta.isZip64,
    },
  );

  if (meta.zipEngine === 'zip.js' || meta.zipEngine === 'jszip') {
    issues.push(
      createDiagnosticIssue({
        severity: 'info',
        code: 'UNMATCHED_ASSET',
        tileName: archiveName,
        title: meta.isZip64
          ? '已啟用 ZIP64 串流按需索引（>2GB 安全模式）'
          : '已啟用串流按需索引（僅載入點擊之 Tile）',
        reason: `檔案大小：${formatBytes(meta.archiveBytes)}｜ZIP64：${
          meta.isZip64 ? '已啟用（64-bit 偏移量）' : '標準 32-bit'
        }｜引擎：${meta.zipEngine}。匯入時僅讀取 Central Directory 目錄，唔會一次過解壓全部檔案入 RAM。`,
        suggestion: '可於右側 Tiles 清單按需載入或卸載個別 Tile，節省裝置記憶體。',
      }),
    );
  }

  if (totalSkipped > 0) {
    issues.push(
      createDiagnosticIssue({
        severity: 'info',
        code: 'UNMATCHED_ASSET',
        tileName: archiveName,
        title: `已自動略過 ${totalSkipped} 個系統／快取檔`,
        reason: '掃描時已自動忽略 .trashed-*、__MACOSX/、._*、.DS_Store、縮圖快取或其他非 3D 資產檔案。',
        suggestion: '無需手動清理；只保留有效嘅 .obj、.mtl 及貼圖檔參與排序與載入。',
      }),
    );
  }

  const rootGroup = new THREE.Group();
  const modelObject = new THREE.Group();
  rootGroup.add(modelObject);

  return {
    rootGroup,
    modelObject,
    source,
    archiveKey: `${meta.zipEngine}:${archiveName}:${meta.archiveBytes}`,
    zip,
    zipReader: meta.zipReader ?? null,
    zipEngine: meta.zipEngine,
    archiveBytes: meta.archiveBytes,
    isZip64: meta.isZip64,
    grouped,
    assetMaps,
    quickStatsByTileId: new Map(),
    usedWorker: workerRes.usedWorker,
    skippedJunkCount: totalSkipped,
    loadedTiles: new Map(),
    failedTileIds: new Set(),
    issues,
    sharedOrigin: null,
    sharedMinElev: null,
    vertexCount: 0,
    triangleCount: 0,
    textureCount: 0,
    estimatedMemoryBytes: 0,
    alignmentDistance: 220,
    recommendedNear: 0.5,
    recommendedFar: 100000,
  };
}

async function indexCsdiZipFromBuffer(
  buffer: ArrayBuffer,
  archiveName: string,
  onProgress: (update: LoadProgressUpdate) => void,
  signal?: AbortSignal,
): Promise<LoadedModelBundle> {
  if (signal?.aborted) {
    throw new DOMException('Loading cancelled', 'AbortError');
  }

  const archiveCtx: RuntimeArchiveContext = {
    fileSizeBytes: buffer.byteLength,
    isZip64: buffer.byteLength >= ZIP64_BOUNDARY_BYTES,
    engine: 'jszip',
  };

  onProgress({ percent: 15, step: 'Indexing archive entries (JSZip fallback)' });
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err;
    throw new ZipStageError('unzip', err, ['JSZip.loadAsync'], archiveCtx);
  }
  if (signal?.aborted) {
    throw new DOMException('Loading cancelled', 'AbortError');
  }

  const entries: ArchiveEntryMeta[] = [];
  let skippedJunkCount = 0;

  for (const [path, obj] of Object.entries(zip.files)) {
    if (obj.dir) continue;
    if (isJunkAssetPath(path) || !isSupportedAssetPath(path)) {
      skippedJunkCount += 1;
      continue;
    }
    entries.push({ path, sizeBytes: getZipEntryUncompressedSize(obj) });
  }

  const source = createZipArchiveSource(zip, entries);
  return buildBundleFromSource(source, zip, archiveName, skippedJunkCount, onProgress, signal, {
    zipEngine: 'jszip',
    archiveBytes: buffer.byteLength,
    isZip64: buffer.byteLength >= ZIP64_BOUNDARY_BYTES,
  });
}

async function probeLocalFileAccess(file: Blob, fileSizeBytes: number): Promise<void> {
  if (typeof file.slice !== 'function' || fileSizeBytes <= 0) return;
  const headerSlice = file.slice(0, Math.min(4, fileSizeBytes));
  await headerSlice.arrayBuffer();
}

export async function indexCsdiZipWithBlobReader(
  blob: Blob,
  archiveName: string,
  onProgress: (update: LoadProgressUpdate) => void,
  signal?: AbortSignal,
  archiveEngineHint: ZipEngineKind = 'zip.js',
): Promise<LoadedModelBundle> {
  if (signal?.aborted) {
    throw new DOMException('Loading cancelled', 'AbortError');
  }

  const fileSizeBytes = Number.isFinite(blob.size) ? blob.size : 0;
  const likelyZip64 = fileSizeBytes >= ZIP64_BOUNDARY_BYTES;
  const baseCtx: RuntimeArchiveContext = {
    fileSizeBytes,
    isZip64: likelyZip64,
    engine: 'zip.js',
  };

  if (fileSizeBytes === 0) {
    throw new ZipStageError('file-read', new Error('Selected file is empty (0 bytes).'), ['size=0'], baseCtx);
  }

  onProgress({
    percent: 8,
    step: `Scanning Central Directory (${formatBytes(fileSizeBytes)}${likelyZip64 ? ' · ZIP64' : ''})`,
  });

  const reader = new ZipReader(new BlobReader(blob), { useWebWorkers: false });
  let rawEntries: Entry[];
  try {
    rawEntries = await reader.getEntries({ signal });
  } catch (err) {
    await reader.close().catch(() => {});
    if ((err as Error)?.name === 'AbortError') throw err;
    if (isFilePermissionError(err)) {
      throw new ZipStageError('file-read', err, ['zip.js BlobReader.getEntries (權限檢查)'], baseCtx);
    }
    const msg = extractErrorMessage(err);
    if (
      fileSizeBytes <= JSZIP_LEGACY_FALLBACK_MAX_BYTES &&
      !isZipTruncatedError(msg) &&
      !isZip64OrOffsetLimitError(msg)
    ) {
      // Small-file legacy fallback for uncommon non-ZIP64 quirks
      const buf = await blob.arrayBuffer();
      return indexCsdiZipFromBuffer(buf, archiveName, onProgress, signal);
    }
    throw new ZipStageError('unzip', err, ['zip.js BlobReader.getEntries (ZIP64)'], baseCtx);
  }

  if (signal?.aborted) {
    await reader.close().catch(() => {});
    throw new DOMException('Loading cancelled', 'AbortError');
  }

  let detectedZip64 = likelyZip64;
  const entriesMap = new Map<string, FileEntry>();
  const entries: ArchiveEntryMeta[] = [];
  let skippedJunkCount = 0;

  for (let i = 0; i < rawEntries.length; i++) {
    const entry = rawEntries[i];
    if (
      !detectedZip64 &&
      (entry.zip64 ||
        entry.offset >= 0xffffffff ||
        (entry.uncompressedSize ?? 0) >= 0xffffffff ||
        (entry.compressedSize ?? 0) >= 0xffffffff)
    ) {
      detectedZip64 = true;
    }
    if (entry.directory) continue;
    const p = entry.filename;
    if (isJunkAssetPath(p) || !isSupportedAssetPath(p)) {
      skippedJunkCount += 1;
      continue;
    }
    entriesMap.set(p, entry as FileEntry);
    const sz =
      typeof entry.uncompressedSize === 'number' && entry.uncompressedSize >= 0
        ? entry.uncompressedSize
        : typeof entry.compressedSize === 'number' && entry.compressedSize >= 0
          ? entry.compressedSize
          : 0;
    entries.push({ path: p, sizeBytes: sz });
  }

  const finalCtx: RuntimeArchiveContext = {
    fileSizeBytes,
    isZip64: detectedZip64,
    engine: 'zip.js',
  };
  const source = createZipJsArchiveSource(entriesMap, entries, finalCtx);

  try {
    return await buildBundleFromSource(source, null, archiveName, skippedJunkCount, onProgress, signal, {
      zipReader: reader,
      zipEngine: archiveEngineHint,
      archiveBytes: fileSizeBytes,
      isZip64: detectedZip64,
    });
  } catch (err) {
    await reader.close().catch(() => {});
    throw err;
  }
}

/**
 * Indexes a ZIP archive using @zip.js/zip.js BlobReader (streaming Central Directory only,
 * supporting >2GB ZIP64 with 64-bit BigInt offsets) and groups companion assets under each
 * parsed/sorted .obj tile entry without decompressing every tile upfront.
 */
export async function indexCsdiZipArchive(
  file: File,
  onProgress: (update: LoadProgressUpdate) => void,
  signal?: AbortSignal,
): Promise<LoadedModelBundle> {
  const fileSizeBytes = Number.isFinite(file.size) ? file.size : 0;
  const baseCtx: RuntimeArchiveContext = {
    fileSizeBytes,
    isZip64: fileSizeBytes >= ZIP64_BOUNDARY_BYTES,
    engine: 'zip.js',
  };

  if (fileSizeBytes === 0) {
    throw new ZipStageError('file-read', new Error('Selected file is empty (0 bytes).'), ['size=0'], baseCtx);
  }

  onProgress({ percent: 5, step: `Checking file access (${formatBytes(fileSizeBytes)})` });
  try {
    await probeLocalFileAccess(file, fileSizeBytes);
  } catch (probeErr) {
    if ((probeErr as Error)?.name === 'AbortError') throw probeErr;
    if (isFilePermissionError(probeErr)) {
      throw new ZipStageError('file-read', probeErr, ['file.slice() 權限檢查'], baseCtx);
    }
    // Only read full bytes via FileReader fallback for small files (<64 MB); large files must never load whole bytes into RAM
    if (fileSizeBytes <= 64 * 1024 * 1024) {
      const buffer = await readLocalFileBytesWithFallback(file, onProgress, signal);
      return indexCsdiZipFromBuffer(buffer, file.name, onProgress, signal);
    }
    throw new ZipStageError('file-read', probeErr, ['file.slice() 大檔分段讀取檢查'], baseCtx);
  }

  return indexCsdiZipWithBlobReader(file, file.name, onProgress, signal, 'zip.js');
}

/**
 * Indexes an extracted multi-level folder (e.g. 11-SE-20A/11-SE-20A-1/...) directly,
 * filtering out Android trash, macOS metadata, and thumbnail caches.
 */
export async function indexCsdiFolderArchive(
  files: ArrayLike<File>,
  onProgress: (update: LoadProgressUpdate) => void,
  signal?: AbortSignal,
  folderLabel?: string,
): Promise<LoadedModelBundle> {
  onProgress({ percent: 8, step: 'Scanning folder & skipping cache/junk files' });
  const { valid, skippedCount, rootFolderName } = filterFolderFiles(files);
  if (signal?.aborted) {
    throw new DOMException('Loading cancelled', 'AbortError');
  }
  const archiveName = folderLabel || rootFolderName || 'Local Folder';
  if (valid.length === 0) {
    throw new Error('No .obj file found inside this folder.');
  }
  const totalBytes = valid.reduce((sum, f) => sum + (f.file.size || 0), 0);
  const source = createFolderArchiveSource(valid, onProgress, signal);
  return buildBundleFromSource(source, null, archiveName, skippedCount, onProgress, signal, {
    zipEngine: 'folder',
    archiveBytes: totalBytes,
    isZip64: false,
  });
}

/**
 * Lightweight Quick Preview: reads ONLY v/vn/vt/f counts (streaming chunk-by-chunk from local
 * folder files when supported) without parsing textures or creating Three.js buffers.
 */
export async function quickPreviewTileInBundle(
  bundle: LoadedModelBundle,
  tile: TileGroup,
  signal?: AbortSignal,
): Promise<ObjQuickStats> {
  const cached = bundle.quickStatsByTileId.get(tile.id);
  if (cached) return cached;

  const extSource = bundle.source as ExtendedArchiveSource;
  const stream = extSource.getStream ? extSource.getStream(tile.objPath) : null;
  let stats: ObjQuickStats;
  if (stream) {
    stats = await scanObjQuickStatsFromStream(stream, signal);
  } else {
    const raw = await bundle.source.readText(tile.objPath);
    stats = scanObjQuickStats(raw);
  }
  bundle.quickStatsByTileId.set(tile.id, stats);
  return stats;
}

/**
 * Parses an OBJ Blob/File inside a dedicated module Web Worker using 2MB Uint8Array chunks
 * and returns Transferable Float32Array geometry buffers.
 * Pressing Cancel immediately calls `worker.terminate()`.
 */
export async function parseObjBlobInWorker(
  blob: Blob,
  onProgress?: (progress: ObjParseProgress) => void,
  signal?: AbortSignal,
): Promise<Omit<ParsedObjBinaryResult, 'transferables'>> {
  if (signal?.aborted) {
    throw new DOMException('Loading cancelled', 'AbortError');
  }

  const canUseWorker = typeof Worker === 'function';
  if (!canUseWorker) {
    console.warn(
      '[CSDI-3D] Web Worker unavailable in this environment; using chunked byte-level OBJ fallback (no whole-string preprocessing).',
    );
    const fallbackRes = await parseObjFromBlobInChunks(blob, {
      chunkBytes: OBJ_PARSE_CHUNK_BYTES,
      onProgress,
      progressIntervalMs: 120,
      signal,
    });
    const { transferables: _t, ...rest } = fallbackRes;
    return rest;
  }

  return new Promise<Omit<ParsedObjBinaryResult, 'transferables'>>((resolve, reject) => {
    let worker: Worker | null = null;
    let settled = false;

    const cleanup = () => {
      if (signal && onAbort) {
        signal.removeEventListener('abort', onAbort);
      }
      if (worker) {
        worker.onmessage = null;
        worker.onerror = null;
        try {
          worker.terminate();
        } catch {
          // Ignore terminate errors
        }
        worker = null;
      }
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new DOMException('Loading cancelled', 'AbortError'));
    };

    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }

    const fallbackWithoutWorker = (reason: string) => {
      if (settled) return;
      if (worker) {
        worker.onmessage = null;
        worker.onerror = null;
        try {
          worker.terminate();
        } catch {
          // Ignore
        }
        worker = null;
      }
      console.warn(
        `[CSDI-3D] OBJ parser Web Worker failed (${reason}); falling back to chunked byte-level parser (no whole-string preprocessing).`,
      );
      parseObjFromBlobInChunks(blob, {
        chunkBytes: OBJ_PARSE_CHUNK_BYTES,
        onProgress,
        progressIntervalMs: 120,
        signal,
      }).then(
        (res) => {
          if (settled) return;
          settled = true;
          cleanup();
          const { transferables: _t, ...rest } = res;
          resolve(rest);
        },
        (err) => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(err);
        },
      );
    };

    try {
      worker = new Worker(new URL('../workers/objParser.worker.ts', import.meta.url), {
        type: 'module',
      });
    } catch (spawnErr) {
      fallbackWithoutWorker(spawnErr instanceof Error ? spawnErr.message : String(spawnErr));
      return;
    }

    worker.onmessage = (event: MessageEvent<ObjParserWorkerMessage>) => {
      if (settled) return;
      const msg = event.data;
      if (!msg) return;
      if (msg.type === 'progress') {
        onProgress?.(msg);
      } else if (msg.type === 'done') {
        settled = true;
        cleanup();
        resolve(msg.result);
      } else if (msg.type === 'error') {
        settled = true;
        cleanup();
        reject(new Error(msg.message || 'OBJ Worker parse failed'));
      }
    };

    worker.onerror = (err) => {
      if (settled) return;
      fallbackWithoutWorker(err?.message || 'worker error');
    };

    const req: ObjParserWorkerRequest = {
      type: 'parse-blob',
      blob,
      chunkBytes: OBJ_PARSE_CHUNK_BYTES,
    };
    worker.postMessage(req);
  });
}

function buildThreeGroupFromParsedObj(
  parsed: Omit<ParsedObjBinaryResult, 'transferables'>,
  materials: MTLLoader.MaterialCreator | null,
  tileName: string,
): THREE.Group {
  const group = new THREE.Group();
  group.name = tileName;

  const matLookup = new Map<string, THREE.Material>();
  if (materials && materials.materials) {
    for (const [k, v] of Object.entries(materials.materials)) {
      if (v) {
        matLookup.set(k, v);
        matLookup.set(k.toLowerCase(), v);
      }
    }
  }
  let sharedDefaultMat: THREE.MeshLambertMaterial | null = null;
  const getDefaultMat = () => {
    if (!sharedDefaultMat) {
      sharedDefaultMat = new THREE.MeshLambertMaterial({
        color: 0x94a3b8,
        side: THREE.DoubleSide,
      });
      sharedDefaultMat.name = 'csdi_obj_default_lambert';
    }
    return sharedDefaultMat;
  };

  for (let i = 0; i < parsed.meshes.length; i++) {
    const mData = parsed.meshes[i];
    if (!mData.positions || mData.positions.length < 9) continue;

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(mData.positions, 3));
    if (mData.normals && mData.normals.length === mData.positions.length) {
      geom.setAttribute('normal', new THREE.BufferAttribute(mData.normals, 3));
    }
    if (mData.uvs && mData.uvs.length === mData.vertexCount * 2) {
      geom.setAttribute('uv', new THREE.BufferAttribute(mData.uvs, 2));
    }

    let mat: THREE.Material | undefined;
    if (mData.materialName) {
      mat =
        matLookup.get(mData.materialName) ??
        matLookup.get(mData.materialName.toLowerCase());
    }
    if (!mat) {
      mat = getDefaultMat();
    }

    const mesh = new THREE.Mesh(geom, mat);
    mesh.name = mData.materialName || `${tileName}_mesh_${i}`;
    group.add(mesh);
  }

  return group;
}

/**
 * Extracts and parses a single tile group (its .obj, companion .mtl, and companion textures)
 * lazily on demand using O(1) flat basename Maps and chunked Web Worker OBJ parsing.
 */
export async function loadTileIntoBundle(
  bundle: LoadedModelBundle,
  tile: TileGroup,
  getThrottle: () => ThrottleConfig,
  axisMode: AxisMode,
  maxAnisotropy: number,
  wireframe: boolean,
  onProgress?: (update: LoadProgressUpdate) => void,
  signal?: AbortSignal,
): Promise<LoadedTileAsset> {
  if (bundle.loadedTiles.has(tile.id)) {
    return bundle.loadedTiles.get(tile.id)!;
  }

  const registry = new TextureUrlRegistry();
  const urlLabelMap = new Map<string, string>();
  const checkAborted = () => {
    if (signal?.aborted) {
      registry.revokeAll();
      throw new DOMException('Loading cancelled', 'AbortError');
    }
  };

  try {
    const tileIssues: TileDiagnosticIssue[] = [];
    const textureDims: TextureDimension[] = [];
    const yielder = new TimeSliceYielder();

    // Acquire OBJ as Blob/File (never convert a 60MB+ OBJ into a giant UTF-16 JS string!)
    checkAborted();
    const extSource = bundle.source as ExtendedArchiveSource;
    const rawFile = extSource.getRawFile ? extSource.getRawFile(tile.objPath) : null;
    const objByteSizeHint = rawFile?.size ?? tile.objSizeBytes ?? 0;
    const objSizeMbHint = (objByteSizeHint / (1024 * 1024)).toFixed(1);
    onProgress?.({
      percent: 30,
      step: `[${tile.objName}] [read] Preparing OBJ stream (${objSizeMbHint} MB)`,
    });
    if (!bundle.source.hasFile(tile.objPath)) {
      throw new Error(`OBJ file not found: ${tile.objPath}`);
    }
    const objBlob: Blob = rawFile ?? (await bundle.source.readBlob(tile.objPath, 'application/octet-stream'));
    checkAborted();

    // Peek only the first 8KB header bytes for `mtllib` without decoding the whole OBJ
    let declaredMtl = tile.declaredMtlLib;
    if (!declaredMtl && tile.mtlPaths.length === 0) {
      const headBytes = new Uint8Array(await objBlob.slice(0, 8192).arrayBuffer());
      declaredMtl = extractMtllibFromBytes(headBytes) ?? undefined;
    }

    // Resolve MTL path lazily via O(1) flat basename Map when not already grouped
    let mtlPaths = tile.mtlPaths.length > 0 ? tile.mtlPaths : bundle.grouped.unassignedMtlPaths;
    if (declaredMtl && mtlPaths.length === 0) {
      const refNorm = normalizeZipPath(declaredMtl);
      const exactMtl = bundle.assetMaps.pathMap.get(refNorm);
      const baseMtl = !exactMtl ? bundle.assetMaps.baseNameMap.get(getBaseName(refNorm))?.[0] : undefined;
      const foundMtl = exactMtl || baseMtl;
      if (foundMtl) {
        mtlPaths = [foundMtl];
      }
    }

    // Lazily read ONLY this tile's MTL text and resolve referenced textures via O(1) flat basename Map
    let rawMtlText: string | null = null;
    const texPathSet = new Set<string>(
      tile.texturePaths.length > 0
        ? tile.texturePaths
        : bundle.grouped.unassignedTexturePaths,
    );
    if (mtlPaths.length > 0 && bundle.source.hasFile(mtlPaths[0])) {
      onProgress?.({ percent: 38, step: `[${tile.objName}] [read] Reading MTL definitions` });
      try {
        rawMtlText = await bundle.source.readText(mtlPaths[0]);
        const refs = extractReferencedTexturesFromMtl(rawMtlText);
        for (let r = 0; r < refs.length; r++) {
          const ref = refs[r];
          const exactTex = bundle.assetMaps.pathMap.get(ref);
          const baseTex = !exactTex ? bundle.assetMaps.baseNameMap.get(getBaseName(ref))?.[0] : undefined;
          const foundTex = exactTex || baseTex;
          if (foundTex) texPathSet.add(foundTex);
        }
      } catch (mtlReadErr) {
        if ((mtlReadErr as Error)?.name === 'AbortError') throw mtlReadErr;
        if (bundle.source.kind === 'folder' && isFilePermissionError(mtlReadErr)) {
          throw mtlReadErr;
        }
      }
    }

    const texPaths = Array.from(texPathSet);
    const totalTex = texPaths.length;

    if (totalTex > 0) {
      const deviceMemGb =
        typeof navigator !== 'undefined' && 'deviceMemory' in navigator
          ? Number((navigator as Navigator & { deviceMemory?: number }).deviceMemory) || undefined
          : undefined;
      const throttledDecodeProgress = onProgress
        ? createThrottledProgressReporter(onProgress, PROGRESS_THROTTLE_MS)
        : null;
      let processed = 0;
      let cacheHits = 0;
      const texDimsByIdx: Array<TextureDimension | null> = new Array(totalTex).fill(null);
      const texUrlsByIdx: Array<{ path: string; url: string; name: string } | null> = new Array(totalTex).fill(null);

      try {
        while (processed < totalTex) {
          checkAborted();
          const cfg = getThrottle();
          const concurrency = resolveDecodeConcurrency(cfg, deviceMemGb);
          const batchEnd = Math.min(totalTex, processed + concurrency);
          const indices: number[] = [];
          for (let i = processed; i < batchEnd; i++) indices.push(i);

          await Promise.all(
            indices.map(async (idx) => {
              checkAborted();
              const texPath = texPaths[idx];
              const texName = getBaseName(texPath);
              if (!bundle.source.hasFile(texPath)) {
                tileIssues.push(
                  createDiagnosticIssue({
                    severity: 'warning',
                    code: 'MISSING_TEXTURE',
                    tileId: tile.id,
                    tileName: tile.objName,
                    title: '找不到貼圖檔案',
                    reason: `${bundle.source.kind === 'folder' ? '資料夾' : 'ZIP'} 內無法讀取貼圖「${texPath}」。`,
                    suggestion: '請確認檔案完整且沒有遺失該貼圖檔。',
                  }),
                );
                return;
              }
              try {
                const mime = mimeTypeForPath(texPath);
                const safeMax = resolveSafeTextureMaxSize(cfg.maxTextureSize);
                const cacheKey = `${bundle.archiveKey}|${texPath}|${safeMax}`;
                let cached = sessionTextureCache.get(cacheKey);
                if (cached) {
                  cacheHits += 1;
                } else {
                  const typedBlob = await bundle.source.readBlob(texPath, mime);
                  const decoded = await maybeDownscaleBlob(typedBlob, safeMax, mime);
                  cached = decoded;
                  if (decoded.blob.size <= MAX_CACHEABLE_ENTRY_BYTES) {
                    sessionTextureCache.set(cacheKey, decoded, decoded.blob.size);
                  }
                }
                checkAborted();
                texDimsByIdx[idx] = { width: cached.width, height: cached.height };
                const blobUrl = URL.createObjectURL(cached.blob);
                texUrlsByIdx[idx] = { path: texPath, url: blobUrl, name: texName };
              } catch (texErr) {
                if ((texErr as Error)?.name === 'AbortError') throw texErr;
                if (bundle.source.kind === 'folder' && isFilePermissionError(texErr)) {
                  throw texErr;
                }
                const detail = texErr instanceof Error ? texErr.message : String(texErr);
                tileIssues.push(
                  createDiagnosticIssue({
                    severity: 'warning',
                    code: 'MISSING_TEXTURE',
                    tileId: tile.id,
                    tileName: tile.objName,
                    title: '貼圖解碼失敗',
                    reason: `無法解碼貼圖「${texPath}」，該表面將以純色顯示。`,
                    suggestion: '請確認影像格式為標準 JPG／PNG 且未損毀，或切換至「Power Save」降低貼圖負載。',
                    detail,
                  }),
                );
              }
            }),
          );

          // Register decoded Blob URLs in deterministic order
          for (const idx of indices) {
            const dim = texDimsByIdx[idx];
            if (dim) textureDims.push(dim);
            const entry = texUrlsByIdx[idx];
            if (entry) {
              registry.register(entry.path, entry.url);
              urlLabelMap.set(entry.url, entry.name);
            }
          }

          processed = batchEnd;
          const lastName = getBaseName(texPaths[batchEnd - 1]);
          const cacheTag = cacheHits > 0 ? ` · ${cacheHits} cached` : '';
          throttledDecodeProgress?.report({
            percent: 42 + Math.round((processed / totalTex) * 26),
            step: `[${tile.objName}] [decode] Texture (${processed}/${totalTex}) · ${lastName}${cacheTag}`,
          });
          await yielder.maybeYield(cfg.yieldBudgetMs, cfg.texturePauseMs);
        }
        throttledDecodeProgress?.flush();
      } catch (err) {
        // Ensure any Blob URLs produced by sibling workers in an aborted batch are revoked
        for (const entry of texUrlsByIdx) {
          if (entry && !registry.resolve(entry.path).startsWith('blob:')) {
            try {
              URL.revokeObjectURL(entry.url);
            } catch {
              // Ignore revoke errors
            }
          }
        }
        throttledDecodeProgress?.reset();
        throw err;
      }
    }

    checkAborted();
    const manager = new THREE.LoadingManager();
    manager.setURLModifier((url) => registry.resolve(url));

    let materials: MTLLoader.MaterialCreator | null = null;
    let disposeMtlTextures: (() => void) | null = null;
    let partialTileObj: THREE.Object3D | null = null;
    const stageWatchdogRef: { current: StageWatchdog | null } = { current: null };
    const startWatchdog = (label: string, pctHint: number) => {
      if (!stageWatchdogRef.current) {
        stageWatchdogRef.current = createStageWatchdog(label, POST_MTL_STAGE_TIMEOUT_MS, (stalledStage, elapsedMs) => {
          const secs = Math.round(elapsedMs / 1000);
          tileIssues.push(
            createDiagnosticIssue({
              severity: 'warning',
              code: 'TILE_LOAD_ERROR',
              tileId: tile.id,
              tileName: tile.objName,
              title: '子階段逾時警告 (>15s)',
              reason: `階段「${stalledStage}」已執行超過 ${secs}s，可能仍在建立大型 Mesh / BufferAttribute 或被瀏覽器節流。`,
              suggestion: '若畫面長時間無進展，可按「Cancel / 取消載入」立即中止並釋放貼圖記憶體，或切換至「Power Save」。',
            }),
          );
          onProgress?.({
            percent: pctHint,
            step: `[${tile.objName}] [warn] Slow (>15s) in ${stalledStage} · 可按 Cancel 中止`,
          });
        });
      } else {
        stageWatchdogRef.current.stage(label);
      }
    };

    try {
      if (rawMtlText !== null) {
        startWatchdog('loadTileIntoBundle:parseMtl', 72);
        onProgress?.({ percent: 72, step: `[${tile.objName}] [parse] Parsing MTL materials` });
        try {
          const cleanedMtl = normalizeMtlTexturePaths(rawMtlText)
            .split(/\r?\n/)
            .filter((line) => {
              const trimmed = line.trim();
              const m = trimmed.match(
                /^(?:map_ka|map_kd|map_ks|map_ke|map_ns|map_d|map_bump|bump|disp|decal|refl|norm)\s+(.+)$/i,
              );
              if (!m || !m[1]) return true;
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
              const resolved = registry.resolve(tokens.slice(idx).join(' '));
              return resolved.startsWith('blob:') || resolved.startsWith('data:');
            })
            .join('\n');
          const mtlLoader = new MTLLoader(manager);
          materials = mtlLoader.parse(cleanedMtl, '');
          startWatchdog('preloadMtlMaterialsBatched:init', 72);
          onProgress?.({
            percent: 72,
            step: `[${tile.objName}] [upload] Preloading MTL textures for WebGL`,
          });
          await yieldForPaint();
          const preloadRes = await preloadMtlMaterialsBatched({
            materials,
            registry,
            urlLabelMap,
            tileId: tile.id,
            tileName: tile.objName,
            getThrottle,
            onProgress,
            tileIssues,
            signal,
            maxAnisotropy,
            totalTextureCountHint: totalTex,
            onStage: startWatchdog,
          });
          disposeMtlTextures = preloadRes.disposeTextures;
        } catch (mtlErr) {
          if ((mtlErr as Error)?.name === 'AbortError') throw mtlErr;
          const detail = mtlErr instanceof Error ? mtlErr.message : String(mtlErr);
          console.error(`[CSDI-3D] MTL preload/assign failed for ${tile.objName}:`, mtlErr);
          tileIssues.push(
            createDiagnosticIssue({
              severity: 'warning',
              code: 'MISSING_MTL',
              tileId: tile.id,
              tileName: tile.objName,
              title: '.mtl 材質解析失敗',
              reason: `讀取「${mtlPaths[0]}」時發生錯誤，模型將以預設灰白色顯示。`,
              suggestion: '請確認 .mtl 檔案格式正確（UTF-8 文字編碼且未損毀）。',
              detail,
            }),
          );
        }
        checkAborted();
        await yieldForPaint();
      }

      checkAborted();
      const objSizeMb = (objBlob.size / (1024 * 1024)).toFixed(1);
      startWatchdog(`loadTileIntoBundle:parseObjInWorker (${objSizeMb} MB)`, 78);
      onProgress?.({
        percent: 78,
        step: `[${tile.objName}] [parse] Streaming OBJ in Worker (0.0 / ${objSizeMb} MB)`,
      });
      await waitPaintSafe(40);

      let parsedObj: Omit<ParsedObjBinaryResult, 'transferables'>;
      try {
        parsedObj = await parseObjBlobInWorker(
          objBlob,
          (prog) => {
            const readMb = (prog.bytesRead / (1024 * 1024)).toFixed(1);
            const totalMb = (prog.totalBytes / (1024 * 1024)).toFixed(1);
            const frac = prog.totalBytes > 0 ? Math.min(1, prog.bytesRead / prog.totalBytes) : 0;
            if (prog.phase === 'finalizing') {
              startWatchdog(`parseObjInWorker:finalizing (${objSizeMb} MB)`, 80);
              onProgress?.({
                percent: 80,
                step: `[${tile.objName}] [parse] Transferring geometry (${prog.vertices.toLocaleString()} v · ${prog.faces.toLocaleString()} f)`,
              });
            } else {
              startWatchdog(`parseObjInWorker:chunk (${readMb}/${totalMb} MB)`, 78);
              onProgress?.({
                percent: 78 + Math.round(frac * 2),
                step: `[${tile.objName}] [parse] Streaming OBJ (${readMb} / ${totalMb} MB · ${prog.faces.toLocaleString()} f)`,
              });
            }
          },
          signal,
        );
      } catch (parseErr) {
        if ((parseErr as Error)?.name === 'AbortError') throw parseErr;
        console.error(`[CSDI-3D] Web Worker OBJ parse failed for ${tile.objName}:`, parseErr);
        throw parseErr;
      }
      checkAborted();

      startWatchdog(`loadTileIntoBundle:buildBufferGeometries (${parsedObj.meshes.length} groups)`, 80);
      onProgress?.({
        percent: 80,
        step: `[${tile.objName}] [mesh] Building BufferGeometries (${parsedObj.meshes.length} groups · ${parsedObj.totalVertices.toLocaleString()} v)`,
      });
      await waitPaintSafe(20);
      const rawTileObj = buildThreeGroupFromParsedObj(parsedObj, materials, tile.objName);
      partialTileObj = rawTileObj;
      checkAborted();

      const meshes: THREE.Mesh[] = [];
      rawTileObj.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          meshes.push(child as THREE.Mesh);
        }
      });

      const texPolicy = resolveLightweightTexturePolicy({
        textureCount: totalTex,
        mode: getThrottle().mode,
        maxAnisotropy,
      });
      const configuredTextures = new Set<THREE.Texture>();
      const configuredMaterials = new Set<THREE.Material>();

      startWatchdog(`loadTileIntoBundle:configureMeshes (0/${meshes.length})`, 80);
      onProgress?.({
        percent: 80,
        step: `[${tile.objName}] [mesh] Assigning materials & bounds (0/${meshes.length})${texPolicy.lightweight ? ' · light-tex' : ''}`,
      });
      await yieldForPaint();

      let vertexCount = 0;
      let triangleCount = 0;
      for (let i = 0; i < meshes.length; i++) {
        checkAborted();
        const mesh = meshes[i];
        const geom = mesh.geometry;
        if (geom) {
          const pos = geom.getAttribute('position');
          if (pos) {
            vertexCount += pos.count;
            triangleCount += geom.index
              ? Math.floor(geom.index.count / 3)
              : Math.floor(pos.count / 3);
          }
          if (!geom.getAttribute('normal')) {
            geom.computeVertexNormals();
          }
          geom.computeBoundingBox();
          geom.computeBoundingSphere();
        }
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const mat of mats) {
          if (!mat || configuredMaterials.has(mat)) continue;
          configuredMaterials.add(mat);
          mat.side = THREE.DoubleSide;
          const stdMat = mat as THREE.MeshStandardMaterial & THREE.MeshPhongMaterial;
          if (stdMat.map && !configuredTextures.has(stdMat.map)) {
            configuredTextures.add(stdMat.map);
            stdMat.map.colorSpace = THREE.SRGBColorSpace;
            stdMat.map.generateMipmaps = texPolicy.generateMipmaps;
            stdMat.map.minFilter = texPolicy.minFilter;
            stdMat.map.magFilter = texPolicy.magFilter;
            stdMat.map.anisotropy = texPolicy.anisotropy;
            if (stdMat.color) {
              stdMat.color.setHex(0xffffff);
            }
            // Only flag needsUpdate once per unique texture if not already uploaded
            stdMat.map.needsUpdate = true;
          } else if (stdMat.map && stdMat.color) {
            stdMat.color.setHex(0xffffff);
          }
          if ('wireframe' in mat) {
            (mat as THREE.MeshStandardMaterial).wireframe = wireframe;
          }
          if (!texPolicy.lightweight) {
            mat.needsUpdate = true;
          }
        }
        const cfg = getThrottle();
        if ((i + 1) % cfg.meshChunkSize === 0 && i + 1 < meshes.length) {
          const pctNow = 80 + Math.round(((i + 1) / meshes.length) * 15);
          startWatchdog(`loadTileIntoBundle:configureMeshes (${i + 1}/${meshes.length})`, pctNow);
          onProgress?.({
            percent: pctNow,
            step: `[${tile.objName}] [mesh] Assigning materials & bounds (${i + 1}/${meshes.length})`,
          });
          await yielder.maybeYield(cfg.yieldBudgetMs, cfg.meshPauseMs);
        }
      }

      checkAborted();
      startWatchdog(`loadTileIntoBundle:firstFrameRender (${meshes.length} meshes)`, 96);
      onProgress?.({
        percent: 96,
        step: `[${tile.objName}] [upload] Finalizing / First frame render (${meshes.length} meshes · ${configuredTextures.size} tex)`,
      });
      await waitPaintSafe(60);

      checkAborted();
      startWatchdog('loadTileIntoBundle:finalizeAndAlign', 98);
      onProgress?.({
        percent: 98,
        step: `[${tile.objName}] [merge] Finalizing tile hierarchy & HK1980 bounds`,
      });
      await yieldForPaint();

      // Wrap tile inside a holder offset by the archive's shared origin to avoid FP32 jitter
      rawTileObj.updateMatrixWorld(true);
      const rawBounds = new THREE.Box3().setFromObject(rawTileObj);

      if (!bundle.sharedOrigin && !rawBounds.isEmpty()) {
        bundle.sharedOrigin = rawBounds.getCenter(new THREE.Vector3());
      }

      const holder = new THREE.Group();
      holder.name = `tile:${tile.id}`;
      if (bundle.sharedOrigin) {
        rawTileObj.position.set(
          -bundle.sharedOrigin.x,
          -bundle.sharedOrigin.y,
          -bundle.sharedOrigin.z,
        );
      }
      holder.add(rawTileObj);
      bundle.modelObject.add(holder);
      partialTileObj = null; // Ownership transferred to bundle.modelObject / asset

      const alignment = applyAxisOrientationAndCenter(
        bundle.rootGroup,
        bundle.modelObject,
        axisMode,
      );
      bundle.alignmentDistance = alignment.distance;
      bundle.recommendedNear = alignment.near;
      bundle.recommendedFar = alignment.far;

      const asset: LoadedTileAsset = {
        tileId: tile.id,
        object: holder,
        registry,
        vertexCount,
        triangleCount,
        textureCount: totalTex,
        estimatedMemoryBytes: estimateMemoryBytes(vertexCount, triangleCount, textureDims),
        rawBounds,
        issues: tileIssues,
      };

      if (tileIssues.length > 0) {
        bundle.issues.push(...tileIssues);
      }
      bundle.failedTileIds.delete(tile.id);
      bundle.loadedTiles.set(tile.id, asset);
      recalcBundleTotals(bundle);
      disposeMtlTextures = null; // Textures now owned by bundle.loadedTiles asset
      return asset;
    } catch (innerErr) {
      if (partialTileObj) {
        disposeObject3D(partialTileObj);
        partialTileObj = null;
      }
      if (disposeMtlTextures) {
        disposeMtlTextures();
        disposeMtlTextures = null;
      }
      throw innerErr;
    } finally {
      stageWatchdogRef.current?.clear();
    }
  } catch (err) {
    registry.revokeAll();
    throw err;
  }
}

async function loadInitialTiles(
  bundle: LoadedModelBundle,
  getThrottle: () => ThrottleConfig,
  axisMode: AxisMode,
  maxAnisotropy: number,
  onProgress: (update: LoadProgressUpdate) => void,
  signal: AbortSignal | undefined,
  initialLoadLimit: number,
): Promise<LoadedModelBundle> {
  const tiles = bundle.grouped.tiles;
  const targetCount = Math.min(tiles.length, Math.max(1, initialLoadLimit));
  let loadedCount = 0;

  for (let i = 0; i < tiles.length && loadedCount < targetCount; i++) {
    const t = tiles[i];
    const tileTag = `[${loadedCount + 1}/${targetCount}]`;
    try {
      await loadTileIntoBundle(
        bundle,
        t,
        getThrottle,
        axisMode,
        maxAnisotropy,
        false,
        (sub) => {
          const base = 30 + (loadedCount / targetCount) * 65;
          const span = 65 / targetCount;
          const pct = Math.round(base + ((sub.percent - 30) / 70) * span);
          onProgress({ percent: Math.max(30, Math.min(98, pct)), step: `${tileTag} ${sub.step}` });
        },
        signal,
      );
      loadedCount += 1;
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') throw err;
      if (isFilePermissionError(err) && loadedCount === 0) {
        disposeModelBundle(bundle);
        throw err;
      }
      bundle.failedTileIds.add(t.id);
      bundle.issues.push(
        classifyRuntimeError(err, t.objName, 'tile-load', {
          fileSizeBytes: bundle.archiveBytes,
          isZip64: bundle.isZip64,
          engine: bundle.zipEngine,
        }),
      );
      // When initialLoadLimit > 1, advance even on error; when === 1, keep trying next valid tile
      if (targetCount > 1) {
        loadedCount += 1;
      }
    }
  }

  onProgress({
    percent: 99,
    step: `[${targetCount}/${targetCount}] [merge] Finalizing / First frame render...`,
  });
  onProgress({
    percent: 100,
    step: `[${targetCount}/${targetCount}] [ready] Ready (${loadedCount} tile${loadedCount > 1 ? 's' : ''} loaded)`,
  });
  return bundle;
}

/**
 * Convenience loader that indexes the archive, groups & sorts all tiles by ID/coordinate,
 * and loads initial tiles (default 1 for multi-subfolder or >=512MB/ZIP64 archives, up to 8 for small single-folder ZIPs).
 */
export async function loadCsdiZipArchive(
  file: File,
  getThrottle: () => ThrottleConfig,
  axisMode: AxisMode,
  maxAnisotropy: number,
  onProgress: (update: LoadProgressUpdate) => void,
  signal?: AbortSignal,
  initialLoadLimit?: number,
): Promise<LoadedModelBundle> {
  const monotonic = createMonotonicProgressReporter(onProgress);
  const bundle = await indexCsdiZipArchive(file, monotonic.report, signal);
  // Multi-subfolder or large (>=512MB / ZIP64) archives: ONLY decompress the first/selected tile payload upfront
  // and keep all other entries as lightweight Central Directory metadata until clicked.
  const uniqueFolders = countUniqueObjFolders(bundle.grouped.tiles);
  const resolvedLimit =
    initialLoadLimit !== undefined
      ? initialLoadLimit
      : uniqueFolders > 1 || bundle.isZip64 || bundle.archiveBytes >= JSZIP_LEGACY_FALLBACK_MAX_BYTES
        ? 1
        : Math.min(bundle.grouped.tiles.length, 8);
  return loadInitialTiles(
    bundle,
    getThrottle,
    axisMode,
    maxAnisotropy,
    monotonic.report,
    signal,
    resolvedLimit,
  );
}

/**
 * Scans an extracted multi-level folder and auto-loads only the first valid tile by default,
 * leaving remaining sorted tiles in the drawer for on-demand loading.
 */
export async function loadCsdiFolderArchive(
  files: ArrayLike<File>,
  getThrottle: () => ThrottleConfig,
  axisMode: AxisMode,
  maxAnisotropy: number,
  onProgress: (update: LoadProgressUpdate) => void,
  signal?: AbortSignal,
  initialLoadLimit = 1,
  folderLabel?: string,
): Promise<LoadedModelBundle> {
  const monotonic = createMonotonicProgressReporter(onProgress);
  const bundle = await indexCsdiFolderArchive(files, monotonic.report, signal, folderLabel);
  return loadInitialTiles(
    bundle,
    getThrottle,
    axisMode,
    maxAnisotropy,
    monotonic.report,
    signal,
    initialLoadLimit,
  );
}

/**
 * Fetches a .zip archive from a URL (e.g. URL query param or Web Share Target link)
 * via BlobReader streaming and loads only the first valid tile, leaving remaining tiles queued in the drawer.
 */
export async function loadCsdiZipFromUrl(
  url: string,
  titleHint: string | null,
  getThrottle: () => ThrottleConfig,
  axisMode: AxisMode,
  maxAnisotropy: number,
  onProgress: (update: LoadProgressUpdate) => void,
  signal?: AbortSignal,
): Promise<{ bundle: LoadedModelBundle; archiveName: string }> {
  const monotonic = createMonotonicProgressReporter(onProgress);
  monotonic.report({ percent: 4, step: 'Downloading shared archive...' });
  const res = await fetch(url, { signal });
  if (!res.ok) {
    throw new ZipStageError(
      'file-read',
      new Error(`HTTP ${res.status} ${res.statusText || 'Fetch failed'} (${url})`),
      ['fetch()'],
      { engine: 'url' },
    );
  }
  const blob = await res.blob();
  const inferredName =
    titleHint ||
    decodeURIComponent((url.split('?')[0].split('/').pop() || 'shared-map.zip').trim()) ||
    'shared-map.zip';
  const bundle = await indexCsdiZipWithBlobReader(blob, inferredName, monotonic.report, signal, 'url');
  await loadInitialTiles(bundle, getThrottle, axisMode, maxAnisotropy, monotonic.report, signal, 1);
  return { bundle, archiveName: inferredName };
}

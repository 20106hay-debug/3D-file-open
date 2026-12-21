import { getFileExtension } from './mtlPathResolver';
import type { ArchiveEntryMeta } from './tileGrouping';

const SUPPORTED_ASSET_EXTS = new Set(['obj', 'mtl', 'jpg', 'jpeg', 'png', 'webp', 'bmp']);

/**
 * Returns true for OS/Android trash, macOS metadata, and thumbnail cache entries
 * that should be skipped when scanning extracted multi-level folders or ZIPs.
 */
export function isJunkAssetPath(rawPath: string): boolean {
  const norm = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!norm || norm.endsWith('/')) return true;

  const lower = norm.toLowerCase();
  const segments = lower.split('/').filter(Boolean);
  if (segments.length === 0) return true;

  for (const seg of segments) {
    if (
      seg === '__macosx' ||
      seg === '.thumbnails' ||
      seg === 'thumbnails' ||
      seg === '.trashed' ||
      seg === 'cache' ||
      seg === '.cache'
    ) {
      return true;
    }
    if (seg.startsWith('.trashed-')) return true;
    if (seg.startsWith('._')) return true;
    if (seg === '.ds_store' || seg === 'thumbs.db' || seg === 'desktop.ini') return true;
    if (seg.startsWith('thumbcache')) return true;
  }

  const base = segments[segments.length - 1];
  if (base.endsWith('.thm') || base.endsWith('.tmp') || base.endsWith('.part')) {
    return true;
  }

  return false;
}

export function isSupportedAssetPath(rawPath: string): boolean {
  if (isJunkAssetPath(rawPath)) return false;
  return SUPPORTED_ASSET_EXTS.has(getFileExtension(rawPath));
}

export interface FilteredFolderFile<T extends { name: string; webkitRelativePath?: string }> {
  path: string;
  file: T;
}

export interface FilterFolderResult<T extends { name: string; webkitRelativePath?: string }> {
  valid: FilteredFolderFile<T>[];
  skippedCount: number;
  rootFolderName: string;
}

/**
 * Filters a picked or dropped multi-level folder File list down to valid
 * .obj / .mtl / texture files while skipping Android trash, macOS metadata, and caches.
 */
export function filterFolderFiles<T extends { name: string; webkitRelativePath?: string }>(
  files: ArrayLike<T>,
): FilterFolderResult<T> {
  const valid: FilteredFolderFile<T>[] = [];
  let skippedCount = 0;
  let rootFolderName = '';

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const rawPath = (file.webkitRelativePath || file.name || '').replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
    if (!rootFolderName && rawPath.includes('/')) {
      rootFolderName = rawPath.split('/')[0] || '';
    }
    if (!isSupportedAssetPath(rawPath)) {
      skippedCount += 1;
      continue;
    }
    valid.push({ path: rawPath, file });
  }

  return { valid, skippedCount, rootFolderName };
}

export interface ArchiveDataSource {
  kind: 'zip' | 'folder';
  entries: ArchiveEntryMeta[];
  hasFile: (path: string) => boolean;
  readText: (path: string) => Promise<string>;
  readBlob: (path: string, fallbackMime?: string) => Promise<Blob>;
}

export interface ShareLaunchParams {
  fileUrl: string | null;
  title: string | null;
  sharedFlag: boolean;
}

/**
 * Validates and extracts archive URLs passed via query parameters or Web Share Target (GET).
 * Accepts https:, http:, blob:, or same-origin relative paths; rejects javascript:/data: schemes.
 */
export function parseShareLaunchParams(search: string): ShareLaunchParams {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const rawCandidate =
    params.get('file') ||
    params.get('zip') ||
    params.get('url') ||
    params.get('src') ||
    params.get('share_url') ||
    '';
  const title = params.get('title') || params.get('name') || null;
  const sharedFlag = params.get('share') === '1' || params.has('shared');

  const trimmed = rawCandidate.trim();
  if (!trimmed) {
    return { fileUrl: null, title, sharedFlag };
  }

  // Reject unsafe schemes
  if (/^(?:javascript|vbscript|data):/i.test(trimmed)) {
    return { fileUrl: null, title, sharedFlag };
  }

  const isSafeAbsolute = /^(?:https?|blob):/i.test(trimmed);
  const isSafeRelative = /^(\/|\.\/|\.\.\/|[A-Za-z0-9_\-.])/.test(trimmed) && !/^[a-zA-Z]+:/.test(trimmed);

  return {
    fileUrl: isSafeAbsolute || isSafeRelative ? trimmed : null,
    title,
    sharedFlag,
  };
}

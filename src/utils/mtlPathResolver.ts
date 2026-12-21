const TEXTURE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'bmp']);

const MTL_MAP_DIRECTIVES = new Set([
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

export function normalizeZipPath(rawPath: string): string {
  const cleaned = rawPath
    .replace(/\\/g, '/')
    .replace(/^blob:https?:\/\/[^/]+\//i, '')
    .replace(/^[a-zA-Z]:/, '')
    .trim();

  const parts: string[] = [];
  for (const segment of cleaned.split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      parts.pop();
    } else {
      parts.push(segment);
    }
  }
  return parts.join('/').toLowerCase();
}

export function getFileExtension(path: string): string {
  const base = path.split('/').pop() || '';
  const dot = base.lastIndexOf('.');
  return dot >= 0 ? base.slice(dot + 1).toLowerCase() : '';
}

export function getBaseName(path: string): string {
  const normalized = path.replace(/\\/g, '/');
  return (normalized.split('/').pop() || '').toLowerCase();
}

export interface DiscoveredArchiveAssets {
  objPath: string | null;
  mtlPaths: string[];
  texturePaths: string[];
}

export function discoverArchiveAssets(entryPaths: string[]): DiscoveredArchiveAssets {
  let objPath: string | null = null;
  const mtlPaths: string[] = [];
  const texturePaths: string[] = [];

  const sorted = [...entryPaths].sort((a, b) => a.localeCompare(b));
  for (const entry of sorted) {
    if (entry.endsWith('/') || entry.includes('__MACOSX/')) continue;
    const ext = getFileExtension(entry);
    if (ext === 'obj' && !objPath) {
      objPath = entry;
    } else if (ext === 'mtl') {
      mtlPaths.push(entry);
    } else if (TEXTURE_EXTENSIONS.has(ext)) {
      texturePaths.push(entry);
    }
  }

  return { objPath, mtlPaths, texturePaths };
}

export function selectMatchingMtlPath(
  objPath: string,
  objHeaderSnippet: string,
  mtlPaths: string[],
): string | null {
  if (mtlPaths.length === 0) return null;

  // 1. Check mtllib directive inside OBJ header
  const mtllibMatch = objHeaderSnippet.match(/^\s*mtllib\s+(.+)$/im);
  if (mtllibMatch && mtllibMatch[1]) {
    const referenced = normalizeZipPath(mtllibMatch[1].trim());
    const refBase = getBaseName(referenced);
    const byPath = mtlPaths.find((p) => normalizeZipPath(p) === referenced);
    if (byPath) return byPath;
    const byBase = mtlPaths.find((p) => getBaseName(p) === refBase);
    if (byBase) return byBase;
  }

  // 2. Match same stem as OBJ file
  const objStem = getBaseName(objPath).replace(/\.obj$/i, '');
  const stemMatch = mtlPaths.find((p) => getBaseName(p).replace(/\.mtl$/i, '') === objStem);
  if (stemMatch) return stemMatch;

  // 3. Fallback to first MTL in archive
  return mtlPaths[0];
}

/**
 * Normalizes texture references inside MTL text so Windows backslashes,
 * relative prefixes, and optional MTL texture flags remain intact while
 * stripping directory clutter that can confuse URL resolution.
 */
export function normalizeMtlTexturePaths(mtlText: string): string {
  const lines = mtlText.split(/\r?\n/);
  return lines
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) return line;
      const firstSpace = trimmed.search(/\s/);
      if (firstSpace < 0) return line;
      const directive = trimmed.slice(0, firstSpace).toLowerCase();
      if (!MTL_MAP_DIRECTIVES.has(directive)) return line;

      const rest = trimmed.slice(firstSpace).trim();
      // Preserve option flags like -bm 1.0 -s 1 1 1 before the filename
      const tokens = rest.split(/\s+/);
      let fileStartIndex = 0;
      while (fileStartIndex < tokens.length - 1) {
        const tok = tokens[fileStartIndex];
        if (tok === '-s' || tok === '-o' || tok === '-t') {
          fileStartIndex += 4;
        } else if (tok === '-mm') {
          fileStartIndex += 3;
        } else if (tok.startsWith('-')) {
          fileStartIndex += 2;
        } else {
          break;
        }
      }
      if (fileStartIndex >= tokens.length) {
        fileStartIndex = tokens.length - 1;
      }

      const prefixTokens = tokens.slice(0, fileStartIndex);
      const rawFilePath = tokens.slice(fileStartIndex).join(' ');
      const normalizedPath = normalizeZipPath(rawFilePath);
      const rebuiltPrefix = prefixTokens.length > 0 ? `${prefixTokens.join(' ')} ` : '';
      return `${trimmed.slice(0, firstSpace)} ${rebuiltPrefix}${normalizedPath}`;
    })
    .join('\n');
}

export class TextureUrlRegistry {
  private readonly pathMap = new Map<string, string>();
  private readonly baseNameMap = new Map<string, string>();
  private readonly blobUrls: string[] = [];

  register(zipEntryPath: string, blobUrl: string): void {
    const norm = normalizeZipPath(zipEntryPath);
    const base = getBaseName(zipEntryPath);
    this.pathMap.set(norm, blobUrl);
    if (!this.baseNameMap.has(base)) {
      this.baseNameMap.set(base, blobUrl);
    }
    this.blobUrls.push(blobUrl);
  }

  resolve(requestUrl: string): string {
    if (!requestUrl || requestUrl.startsWith('blob:') || requestUrl.startsWith('data:')) {
      return requestUrl;
    }

    const stripped = requestUrl.split('?')[0].split('#')[0];
    const norm = normalizeZipPath(stripped);
    if (this.pathMap.has(norm)) {
      return this.pathMap.get(norm)!;
    }

    // Try matching trailing path suffix (handles ResourcePath prefixes)
    for (const [key, url] of this.pathMap.entries()) {
      if (norm.endsWith(`/${key}`) || key.endsWith(`/${norm}`)) {
        return url;
      }
    }

    const base = getBaseName(stripped);
    if (this.baseNameMap.has(base)) {
      return this.baseNameMap.get(base)!;
    }

    return requestUrl;
  }

  getAllBlobUrls(): string[] {
    return [...this.blobUrls];
  }

  revokeAll(revokeFn: (url: string) => void = (u) => URL.revokeObjectURL(u)): void {
    for (const url of this.blobUrls) {
      try {
        revokeFn(url);
      } catch {
        // Ignore already revoked URLs
      }
    }
    this.blobUrls.length = 0;
    this.pathMap.clear();
    this.baseNameMap.clear();
  }
}

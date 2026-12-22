export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface AlignmentPlan {
  center: Vec3Like;
  size: Vec3Like;
  maxDimension: number;
  recommendedCameraDistance: number;
  recommendedNear: number;
  recommendedFar: number;
}

export function computeAlignmentPlan(min: Vec3Like, max: Vec3Like, fovDegrees = 45): AlignmentPlan {
  const center: Vec3Like = {
    x: (min.x + max.x) * 0.5,
    y: (min.y + max.y) * 0.5,
    z: (min.z + max.z) * 0.5,
  };

  const size: Vec3Like = {
    x: Math.max(0.001, Math.abs(max.x - min.x)),
    y: Math.max(0.001, Math.abs(max.y - min.y)),
    z: Math.max(0.001, Math.abs(max.z - min.z)),
  };

  const maxDimension = Math.max(size.x, size.y, size.z);
  const fovRad = (fovDegrees * Math.PI) / 180;
  const fitDistance = (maxDimension * 0.5) / Math.tan(fovRad * 0.5);
  const recommendedCameraDistance = Math.max(5, fitDistance * 1.45);

  const recommendedNear = Math.max(0.1, Math.min(2, maxDimension * 0.0005));
  const recommendedFar = Math.max(100000, maxDimension * 50);

  return {
    center,
    size,
    maxDimension,
    recommendedCameraDistance,
    recommendedNear,
    recommendedFar,
  };
}

export interface TextureDimension {
  width: number;
  height: number;
}

export function estimateMemoryBytes(
  vertexCount: number,
  triangleCount: number,
  textures: TextureDimension[],
): number {
  // Position (12B) + Normal (12B) + UV (8B) per vertex, plus indices (~12B/tri)
  const geometryBytes = vertexCount * 32 + triangleCount * 12;
  // RGBA 4 bytes per pixel + ~33% for mipmaps
  const textureBytes = textures.reduce((acc, tex) => {
    const w = Math.max(1, tex.width || 0);
    const h = Math.max(1, tex.height || 0);
    return acc + Math.round(w * h * 4 * 1.33);
  }, 0);
  return geometryBytes + textureBytes;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) {
    return `${gb.toFixed(gb >= 100 ? 0 : 2)} GB`;
  }
  const mb = bytes / (1024 * 1024);
  if (mb < 0.1) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${mb.toFixed(mb >= 100 ? 0 : 1)} MB`;
}

export function formatTileDisplayName(filename: string): string {
  const clean = filename.replace(/\.zip$/i, '').trim();
  if (!clean) return 'Untitled Tile';
  // Extract HK CSDI tile code if present (e.g. 11SE19C, 11SW12B, etc.)
  const hkTileMatch = clean.match(/(?:^|[^A-Za-z0-9])(\d{1,2}[NS][EW]\d{1,2}[A-D]?)(?:$|[^A-Za-z0-9])/i);
  if (hkTileMatch && hkTileMatch[1]) {
    return hkTileMatch[1].toUpperCase();
  }
  return clean.length > 24 ? `${clean.slice(0, 21)}...` : clean;
}

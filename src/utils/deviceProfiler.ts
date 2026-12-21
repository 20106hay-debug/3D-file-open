export type DeviceTier = 'Low' | 'Mid' | 'High';
export type LoadingModeSetting = 'auto' | 'power-save' | 'balanced' | 'turbo';
export type EffectiveLoadingMode = 'power-save' | 'balanced' | 'turbo';

export interface DeviceEnvironment {
  deviceMemory?: number;
  hardwareConcurrency?: number;
  devicePixelRatio: number;
  isMobile: boolean;
  isSoftwareGl: boolean;
}

export interface DeviceProfile {
  tier: DeviceTier;
  deviceMemory: number | null;
  hardwareConcurrency: number;
  devicePixelRatio: number;
  isMobile: boolean;
  isSoftwareGl: boolean;
}

export interface ThrottleConfig {
  mode: EffectiveLoadingMode;
  label: string;
  textureBatchSize: number;
  texturePauseMs: number;
  meshChunkSize: number;
  meshPauseMs: number;
  maxTextureSize: number;
  loadingPixelRatio: number;
  idlePixelRatio: number;
  yieldBudgetMs: number;
}

export function detectDeviceProfile(env: DeviceEnvironment): DeviceProfile {
  const mem =
    typeof env.deviceMemory === 'number' && Number.isFinite(env.deviceMemory) && env.deviceMemory > 0
      ? env.deviceMemory
      : null;
  const cores =
    typeof env.hardwareConcurrency === 'number' && Number.isFinite(env.hardwareConcurrency) && env.hardwareConcurrency > 0
      ? env.hardwareConcurrency
      : 4;
  const dpr = Math.max(1, Math.min(env.devicePixelRatio || 1, 3));

  let tier: DeviceTier = 'Mid';
  if (env.isSoftwareGl) {
    tier = 'Low';
  } else if ((mem !== null && mem <= 3) || cores <= 4) {
    tier = 'Low';
  } else if ((mem !== null && mem >= 8 && cores >= 8) || (mem === null && cores >= 8 && !env.isMobile)) {
    tier = 'High';
  }

  return {
    tier,
    deviceMemory: mem,
    hardwareConcurrency: cores,
    devicePixelRatio: dpr,
    isMobile: env.isMobile,
    isSoftwareGl: env.isSoftwareGl,
  };
}

export function resolveEffectiveLoadingMode(
  setting: LoadingModeSetting,
  tier: DeviceTier,
  currentFps: number,
): EffectiveLoadingMode {
  if (setting !== 'auto') {
    return setting;
  }

  // Drop down if live FPS degrades significantly
  if (currentFps > 0 && currentFps < 24) {
    return 'power-save';
  }
  if (tier === 'Low') {
    return 'power-save';
  }
  if ((currentFps > 0 && currentFps < 45) || tier === 'Mid') {
    return 'balanced';
  }
  return 'turbo';
}

export function getThrottleConfig(
  mode: EffectiveLoadingMode,
  nativeDpr: number,
  isSoftwareGl: boolean,
): ThrottleConfig {
  const cappedDpr = isSoftwareGl ? 1 : Math.min(Math.max(nativeDpr || 1, 1), 2);

  switch (mode) {
    case 'power-save':
      return {
        mode,
        label: 'Power Save (Anti-Crash)',
        textureBatchSize: 1,
        texturePauseMs: 40,
        meshChunkSize: 4,
        meshPauseMs: 18,
        maxTextureSize: 512,
        loadingPixelRatio: 1,
        idlePixelRatio: isSoftwareGl ? 1 : Math.min(cappedDpr, 1.25),
        yieldBudgetMs: 0,
      };
    case 'balanced':
      return {
        mode,
        label: 'Balanced',
        textureBatchSize: 3,
        texturePauseMs: 16,
        meshChunkSize: 12,
        meshPauseMs: 8,
        maxTextureSize: 1024,
        loadingPixelRatio: 1,
        idlePixelRatio: isSoftwareGl ? 1 : Math.min(cappedDpr, 1.75),
        yieldBudgetMs: 16,
      };
    case 'turbo':
      return {
        mode,
        label: 'Turbo',
        textureBatchSize: 8,
        texturePauseMs: 0,
        meshChunkSize: 32,
        meshPauseMs: 0,
        maxTextureSize: 2048,
        loadingPixelRatio: isSoftwareGl ? 1 : Math.min(cappedDpr, 1.5),
        idlePixelRatio: cappedDpr,
        yieldBudgetMs: 16,
      };
  }
}

export function readBrowserDeviceEnvironment(isSoftwareGl: boolean): DeviceEnvironment {
  const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { deviceMemory?: number }) : undefined;
  const ua = nav?.userAgent || '';
  const isMobile = /Android|iPhone|iPad|iPod|Mobile|Kiwi/i.test(ua);
  return {
    deviceMemory: nav?.deviceMemory,
    hardwareConcurrency: nav?.hardwareConcurrency,
    devicePixelRatio: typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
    isMobile,
    isSoftwareGl,
  };
}

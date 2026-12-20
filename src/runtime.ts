import { electronBridge } from './electron';
import { isCapacitorNative } from './capacitor';

export interface RuntimeProbe {
  isElectron: boolean;
  isCapacitorNative: boolean;
  buildPlatform?: string;
  hostname?: string;
  userAgent?: string;
}

export function detectWebsiteRuntime(probe: RuntimeProbe): boolean {
  if (probe.isElectron) return false;
  if (probe.isCapacitorNative) return false;
  if ((probe.buildPlatform || '').toLowerCase() === 'android') return false;

  const host = (probe.hostname || '').toLowerCase();
  const ua = probe.userAgent || '';
  if ((host === '127.0.0.1' || host === 'localhost') && /Android/i.test(ua)) {
    return false;
  }

  return true;
}

export function isWebsiteRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const buildPlatform = String(import.meta.env.VITE_PLATFORM || '').trim();
  return detectWebsiteRuntime({
    isElectron: Boolean(electronBridge()),
    isCapacitorNative: isCapacitorNative(),
    buildPlatform,
    hostname: window.location?.hostname || '',
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : ''
  });
}

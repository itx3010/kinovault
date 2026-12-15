export interface CaptureRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FilterStatus {
  available: boolean;
  state: 'missing' | 'ready' | 'error' | 'unsupported';
  message: string;
}

export interface ScanResult {
  flagged: boolean;
  score: number;
}

interface ElectronBridge {
  isElectron: true;
  platform: string;
  filterStatus: () => Promise<FilterStatus>;
  scanRect: (rect: CaptureRect) => Promise<ScanResult>;
  saveSkips: (json: string) => Promise<{ saved: boolean; filePath?: string }>;
}

declare global {
  interface Window {
    electronAPI?: ElectronBridge;
  }
}

export function electronBridge(): ElectronBridge | null {
  return typeof window !== 'undefined' && window.electronAPI?.isElectron ? window.electronAPI : null;
}

export const BROWSER_FILTER_STATUS: FilterStatus = {
  available: false,
  state: 'unsupported',
  message: 'Scene scanning runs in the KinoVault desktop app.'
};

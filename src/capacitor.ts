import { Capacitor } from '@capacitor/core';
import { electronBridge } from './electron';
import { isStaticMode } from './api';

interface CapacitorAppPlugin {
  addListener?: (
    eventName: 'backButton',
    listenerFunc: (event: { canGoBack?: boolean }) => void
  ) => Promise<{ remove: () => Promise<void> | void }> | { remove: () => Promise<void> | void };
  exitApp?: () => Promise<void> | void;
}

interface CapacitorStatusBarPlugin {
  hide?: () => Promise<void> | void;
  show?: () => Promise<void> | void;
}

interface CapacitorWindow extends Window {
  Capacitor?: {
    Plugins?: {
      App?: CapacitorAppPlugin;
      StatusBar?: CapacitorStatusBarPlugin;
    };
  };
}

function getCapacitorPlugins() {
  if (typeof window === 'undefined') return undefined;
  return (window as CapacitorWindow).Capacitor?.Plugins;
}

export function isCapacitorNative(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function isAndroidPlatform(): boolean {
  try {
    if (Capacitor.getPlatform() === 'android') return true;
  } catch {
    return false;
  }
  if (typeof navigator === 'undefined') return false;
  return /Android/i.test(navigator.userAgent);
}

export function getRuntimeModeLabel(): string {
  if (electronBridge()) return 'Desktop App';
  if (isCapacitorNative() || isAndroidPlatform()) return 'Android';
  return isStaticMode ? 'Static Web' : 'Local Server';
}

export function registerAndroidBackHandler(onBack: () => boolean): () => void {
  if (typeof window === 'undefined') return () => undefined;

  let active = true;
  let pluginHandle: { remove: () => Promise<void> | void } | null = null;

  const appPlugin = getCapacitorPlugins()?.App;
  if (appPlugin?.addListener) {
    Promise.resolve(
      appPlugin.addListener('backButton', () => {
        if (!active) return;
        const handled = onBack();
        if (!handled) {
          appPlugin.exitApp?.();
        }
      })
    )
      .then((handle) => {
        if (!active) {
          handle?.remove?.();
        } else {
          pluginHandle = handle;
        }
      })
      .catch(() => undefined);
  }

  const onDocumentBack = (event: Event) => {
    const handled = onBack();
    if (handled) {
      event.preventDefault();
    }
  };
  document.addEventListener('backbutton', onDocumentBack);

  return () => {
    active = false;
    document.removeEventListener('backbutton', onDocumentBack);
    try {
      pluginHandle?.remove?.();
    } catch {
      return;
    }
  };
}

interface WebkitFullscreenElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

interface WebkitDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}

export function isFullscreenActive(target?: HTMLElement | null): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as WebkitDocument;
  const activeEl = document.fullscreenElement || doc.webkitFullscreenElement || null;
  if (!activeEl) return false;
  return target ? activeEl === target : true;
}

export async function enterImmersiveFullscreen(target: HTMLElement | null): Promise<void> {
  if (typeof document === 'undefined' || !target) return;
  try {
    const el = target as WebkitFullscreenElement;
    if (el.requestFullscreen) {
      await el.requestFullscreen();
    } else if (el.webkitRequestFullscreen) {
      await el.webkitRequestFullscreen();
    }
  } catch {
    undefined;
  }

  if (isCapacitorNative() || isAndroidPlatform()) {
    try {
      await getCapacitorPlugins()?.StatusBar?.hide?.();
    } catch {
      undefined;
    }
    try {
      const orientation = screen.orientation as ScreenOrientation & {
        lock?: (orientation: string) => Promise<void>;
      };
      await orientation?.lock?.('landscape');
    } catch {
      undefined;
    }
  }
}

export async function exitImmersiveFullscreen(): Promise<void> {
  if (typeof document === 'undefined') return;
  try {
    const doc = document as WebkitDocument;
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else if (doc.webkitFullscreenElement && doc.webkitExitFullscreen) {
      await doc.webkitExitFullscreen();
    }
  } catch {
    undefined;
  }

  if (isCapacitorNative() || isAndroidPlatform()) {
    try {
      await getCapacitorPlugins()?.StatusBar?.show?.();
    } catch {
      undefined;
    }
    try {
      screen.orientation?.unlock?.();
    } catch {
      undefined;
    }
  }
}

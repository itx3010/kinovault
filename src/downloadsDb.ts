const DB_NAME = 'kinovault_downloads_v1';
const STORE_NAME = 'blobs';
const DB_VERSION = 1;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Offline storage is unavailable in this browser.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Failed to open offline storage.'));
  });
}

export async function putDownloadBlob(key: string, blob: Blob): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(blob, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to save offline media.'));
  });
  db.close();
}

export async function getDownloadBlob(key: string): Promise<Blob | null> {
  try {
    const db = await openDb();
    const blob = await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result instanceof Blob ? req.result : null);
      req.onerror = () => reject(req.error || new Error('Failed to read offline media.'));
    });
    db.close();
    return blob;
  } catch {
    return null;
  }
}

export async function deleteDownloadBlob(key: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Failed to remove offline media.'));
    });
    db.close();
  } catch {
    return;
  }
}

export async function downloadUrlToBlob(
  url: string,
  onProgress?: (percent: number, loadedBytes: number, totalBytes: number) => void,
  signal?: AbortSignal
): Promise<{ blob: Blob; mimeType: string; sizeBytes: number }> {
  const res = await fetch(url, { signal });
  if (!res.ok) {
    throw new Error(`Download failed with HTTP ${res.status}`);
  }
  const mimeType = res.headers.get('content-type') || 'video/mp4';
  const contentLength = Number(res.headers.get('content-length') || '0');

  if (!res.body) {
    const blob = await res.blob();
    onProgress?.(100, blob.size, blob.size);
    return { blob, mimeType: blob.type || mimeType, sizeBytes: blob.size };
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let loaded = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      const copy = new Uint8Array(value.byteLength);
      copy.set(value);
      chunks.push(copy);
      loaded += value.byteLength;
      const percent = contentLength > 0 ? Math.min(99, Math.round((loaded / contentLength) * 100)) : 50;
      onProgress?.(percent, loaded, contentLength || loaded);
    }
  }

  const blob = new Blob(chunks, { type: mimeType });
  onProgress?.(100, blob.size, blob.size);
  return { blob, mimeType: blob.type || mimeType, sizeBytes: blob.size };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unitIdx = 0;
  while (value >= 1024 && unitIdx < units.length - 1) {
    value /= 1024;
    unitIdx += 1;
  }
  return `${value >= 100 || unitIdx === 0 ? Math.round(value) : value.toFixed(1)} ${units[unitIdx]}`;
}

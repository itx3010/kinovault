const { app, BrowserWindow, dialog, ipcMain, session } = require('electron');
const { ElectronBlocker } = require('@ghostery/adblocker-electron');
const fetch = require('cross-fetch');
const { Worker } = require('node:worker_threads');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const APP_ROOT = path.join(__dirname, '..');
const MODEL_FILE = '320n.onnx';
const SCAN_TIMEOUT_MS = 15000;

let mainWindow = null;
let apiServer = null;
let scanWorker = null;
let scanWorkerError = null;
let nextScanId = 1;
const pendingScans = new Map();

function modelPath() {
  const base = app.isPackaged
    ? path.join(process.resourcesPath, 'models')
    : path.join(APP_ROOT, 'electron', 'models');
  return path.join(base, MODEL_FILE);
}

function prepareServerEnvironment() {
  if (!app.isPackaged) {
    process.chdir(APP_ROOT);
    return;
  }
  const dataDir = app.getPath('userData');
  fs.mkdirSync(path.join(dataDir, 'server'), { recursive: true });
  process.chdir(dataDir);
  process.env.KINOVAULT_DIST_DIR = path.join(APP_ROOT, 'dist');
}

async function startApiServer() {
  prepareServerEnvironment();
  const serverModule = await import(pathToFileURL(path.join(APP_ROOT, 'server', 'index.mjs')).href);
  apiServer = serverModule.createAppServer();
  await new Promise((resolve, reject) => {
    apiServer.once('error', reject);
    apiServer.listen(0, '127.0.0.1', resolve);
  });
  return `http://127.0.0.1:${apiServer.address().port}`;
}

async function enablePrivacyBlocker() {
  try {
    const blocker = await ElectronBlocker.fromPrebuiltAdsAndTracking(fetch);
    blocker.enableBlockingInSession(session.defaultSession);
  } catch {
    return;
  }
}

function rejectPendingScans(message) {
  for (const { reject, timer } of pendingScans.values()) {
    clearTimeout(timer);
    reject(new Error(message));
  }
  pendingScans.clear();
}

function ensureScanWorker() {
  if (scanWorker) return scanWorker;
  scanWorkerError = null;
  scanWorker = new Worker(path.join(__dirname, 'scanWorker.cjs'), {
    workerData: { modelPath: modelPath() }
  });
  scanWorker.on('message', (message) => {
    const pending = pendingScans.get(message.id);
    if (!pending) return;
    pendingScans.delete(message.id);
    clearTimeout(pending.timer);
    if (message.error) pending.reject(new Error(message.error));
    else pending.resolve(message.result);
  });
  scanWorker.on('error', (err) => {
    scanWorkerError = err.message;
    rejectPendingScans(err.message);
    scanWorker = null;
  });
  scanWorker.on('exit', () => {
    rejectPendingScans('Scan worker stopped.');
    scanWorker = null;
  });
  return scanWorker;
}

function runWorkerTask(payload) {
  const worker = ensureScanWorker();
  const id = nextScanId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingScans.delete(id);
      reject(new Error('Scan timed out.'));
    }, SCAN_TIMEOUT_MS);
    pendingScans.set(id, { resolve, reject, timer });
    worker.postMessage({ id, ...payload });
  });
}

function sanitizeRect(rect) {
  if (!rect || typeof rect !== 'object') return null;
  const values = ['x', 'y', 'width', 'height'].map((key) => Math.round(Number(rect[key])));
  if (values.some((v) => !Number.isFinite(v))) return null;
  const [x, y, width, height] = values;
  if (width < 8 || height < 8) return null;
  return { x: Math.max(0, x), y: Math.max(0, y), width, height };
}

function registerIpc() {
  ipcMain.handle('filter:status', async () => {
    const file = modelPath();
    if (!fs.existsSync(file)) {
      return {
        available: false,
        state: 'missing',
        message: `Model not found. Place ${MODEL_FILE} in electron/models/.`
      };
    }
    if (scanWorkerError) {
      return { available: false, state: 'error', message: scanWorkerError };
    }
    return {
      available: true,
      state: 'ready',
      message: 'Content filter ready (loads model on demand).'
    };
  });

  ipcMain.handle('filter:scan-rect', async (event, rawRect) => {
    const rect = sanitizeRect(rawRect);
    if (!rect) throw new Error('Invalid capture rectangle.');
    if (!fs.existsSync(modelPath())) throw new Error('Model missing.');
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) throw new Error('Window unavailable.');
    const image = await win.webContents.capturePage(rect);
    const png = image.toPNG();
    return runWorkerTask({ type: 'scan', png });
  });

  ipcMain.handle('audio:set-muted', async (event, muted) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return false;
    win.webContents.setAudioMuted(Boolean(muted));
    return win.webContents.isAudioMuted();
  });

  ipcMain.handle('skips:save', async (event, json) => {
    if (typeof json !== 'string' || json.length > 5_000_000) throw new Error('Invalid skip data.');
    JSON.parse(json);
    const win = BrowserWindow.fromWebContents(event.sender);
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: 'Export skip ranges',
      defaultPath: 'skips.json',
      filters: [{ name: 'JSON', extensions: ['json'] }]
    });
    if (canceled || !filePath) return { saved: false };
    await fs.promises.writeFile(filePath, json, 'utf8');
    return { saved: true, filePath };
  });
}

async function createWindow() {
  const devUrl = process.env.ELECTRON_START_URL || '';
  const distIndex = path.join(APP_ROOT, 'dist', 'index.html');
  let startUrl = devUrl;
  let loadLocalFile = false;

  if (!startUrl) {
    try {
      startUrl = await startApiServer();
    } catch {
      loadLocalFile = true;
      startUrl = pathToFileURL(distIndex).href;
    }
  }

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    backgroundColor: '#0b0b0f',
    title: 'KinoVault',
    icon: path.join(APP_ROOT, 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(startUrl)) event.preventDefault();
  });

  if (loadLocalFile) {
    await mainWindow.loadFile(distIndex);
  } else {
    await mainWindow.loadURL(startUrl);
  }
}

app.whenReady().then(async () => {
  await enablePrivacyBlocker();
  registerIpc();
  await createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  if (scanWorker) scanWorker.terminate();
  if (apiServer) apiServer.close();
});

const { contextBridge, ipcRenderer } = require('electron');

const getModelStatus = () => ipcRenderer.invoke('filter:status');
const captureAndScan = (rect) => ipcRenderer.invoke('filter:scan-rect', rect);
const saveSkips = (json) => ipcRenderer.invoke('skips:save', json);
const setMuted = (muted) => ipcRenderer.invoke('audio:set-muted', Boolean(muted));

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  platform: process.platform,
  getModelStatus,
  captureAndScan,
  filterStatus: getModelStatus,
  scanRect: captureAndScan,
  setMuted,
  saveSkips
});

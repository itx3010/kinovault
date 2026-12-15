const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  platform: process.platform,
  filterStatus: () => ipcRenderer.invoke('filter:status'),
  scanRect: (rect) => ipcRenderer.invoke('filter:scan-rect', rect),
  saveSkips: (json) => ipcRenderer.invoke('skips:save', json)
});

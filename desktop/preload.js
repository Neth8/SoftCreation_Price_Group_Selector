const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('SpgsDesktopUpdater', {
  platform: 'windows',
  getVersion: () => ipcRenderer.invoke('spgs-updater:get-version'),
  downloadAndInstall: (url, fileName) =>
    ipcRenderer.invoke('spgs-updater:download-and-install', { url, fileName }),
  onProgress: (cb) => {
    const handler = (_ev, data) => {
      try { cb(data); } catch (_) {}
    };
    ipcRenderer.on('spgs-updater:progress', handler);
    return () => ipcRenderer.removeListener('spgs-updater:progress', handler);
  },
});

contextBridge.exposeInMainWorld('SpgsDesktopPrinter', {
  platform: 'windows',
  listPrinters: () => ipcRenderer.invoke('spgs-printer:list'),
  sendRawBase64: (printerName, base64Data, docName) =>
    ipcRenderer.invoke('spgs-printer:send-raw', { printerName, base64Data, docName }),
});

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('earthdiveOverlay', {
  onHighlight: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('overlay:highlight', handler);
    return () => ipcRenderer.removeListener('overlay:highlight', handler);
  },
  onClear: (cb) => {
    const handler = () => cb();
    ipcRenderer.on('overlay:clear', handler);
    return () => ipcRenderer.removeListener('overlay:clear', handler);
  },
});

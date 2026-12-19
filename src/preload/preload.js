const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('earthdive', {
  setIgnoreMouse: (ignore) => ipcRenderer.send('ui:set-ignore-mouse', Boolean(ignore)),
  sendAudioChunk: (buffer) => ipcRenderer.send('stt:audio-chunk', buffer),
  notifyTtsEnded: () => ipcRenderer.send('tts:ended'),

  toggleVoice: () => ipcRenderer.invoke('voice:toggle'),
  stopAll: () => ipcRenderer.invoke('voice:stop'),
  setMinimized: (minimized) => ipcRenderer.invoke('ui:set-minimized', Boolean(minimized)),
  hideToTray: () => ipcRenderer.invoke('ui:hide-to-tray'),
  confirmAction: (approved) => ipcRenderer.invoke('brain:confirm', Boolean(approved)),
  removeQueuedTask: (id) => ipcRenderer.invoke('queue:remove', id),
  clearQueue: () => ipcRenderer.invoke('queue:clear'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (patch) => ipcRenderer.invoke('settings:save', patch),
  quitApp: () => ipcRenderer.invoke('app:quit'),

  onState: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('earthdive:state', handler);
    return () => ipcRenderer.removeListener('earthdive:state', handler);
  },
  onTranscript: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('earthdive:transcript', handler);
    return () => ipcRenderer.removeListener('earthdive:transcript', handler);
  },
  onAiSay: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('earthdive:ai-say', handler);
    return () => ipcRenderer.removeListener('earthdive:ai-say', handler);
  },
  onMicStart: (cb) => {
    const handler = (_e, opts) => cb(opts || {});
    ipcRenderer.on('earthdive:mic-start', handler);
    return () => ipcRenderer.removeListener('earthdive:mic-start', handler);
  },
  onMicStop: (cb) => {
    const handler = () => cb();
    ipcRenderer.on('earthdive:mic-stop', handler);
    return () => ipcRenderer.removeListener('earthdive:mic-stop', handler);
  },
  onTtsPlay: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('earthdive:tts-play', handler);
    return () => ipcRenderer.removeListener('earthdive:tts-play', handler);
  },
  onTtsStop: (cb) => {
    const handler = () => cb();
    ipcRenderer.on('earthdive:tts-stop', handler);
    return () => ipcRenderer.removeListener('earthdive:tts-stop', handler);
  },
  onQueue: (cb) => {
    const handler = (_e, items) => cb(items || []);
    ipcRenderer.on('earthdive:queue', handler);
    return () => ipcRenderer.removeListener('earthdive:queue', handler);
  },
});

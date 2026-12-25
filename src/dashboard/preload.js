const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('control', {
  init: () => ipcRenderer.invoke('dash-init'),
  onState: (fn) => ipcRenderer.on('state', (_e, state) => fn(state)),
  set: (patch) => ipcRenderer.send('dash-set', patch),
  action: (action, value) => ipcRenderer.send('dash-action', { action, value }),
});

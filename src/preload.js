const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('widget', {
  init: () => ipcRenderer.invoke('init'),
  send: (channel, value) => {
    if (['save-tasks', 'pin', 'dock', 'busy', 'expand', 'close', 'drag-start', 'drag-end', 'shape', 'alert-close', 'timer', 'dashboard', 'media'].includes(channel)) ipcRenderer.send(channel, value);
  },
  on: (channel, fn) => {
    if (['layout', 'expanded', 'tasks', 'focus-input', 'peek', 'alert', 'timer', 'settings', 'archive', 'media'].includes(channel)) ipcRenderer.on(channel, (_e, value) => fn(value));
  },
});

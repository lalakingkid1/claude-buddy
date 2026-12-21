const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('buddy', {
  dragMove: (dx, dy) => ipcRenderer.send('drag-move', { dx, dy }),
  dragEnd: () => ipcRenderer.send('drag-end'),
  toggle: () => ipcRenderer.send('toggle'),
  collapse: () => ipcRenderer.send('collapse'),
  sessions: () => ipcRenderer.invoke('sessions'),
  openFolder: (p) => ipcRenderer.send('open-folder', p),
  onLayout: (fn) => ipcRenderer.on('layout', (_e, data) => fn(data)),
});

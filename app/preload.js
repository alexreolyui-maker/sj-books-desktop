const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('sj', {
  invoke: (action, data) => ipcRenderer.invoke('books', action, data),
});

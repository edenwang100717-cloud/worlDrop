const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('sd', {
  skins: {
    list: () => ipcRenderer.invoke('sd:skins:list'),
    create: (payload) => ipcRenderer.invoke('sd:skins:create', payload),
    rename: (payload) => ipcRenderer.invoke('sd:skins:rename', payload),
    update: (payload) => ipcRenderer.invoke('sd:skins:update', payload),
    remove: (id) => ipcRenderer.invoke('sd:skins:remove', id),
  },
  settings: {
    get: () => ipcRenderer.invoke('sd:settings:get'),
    set: (patch) => ipcRenderer.invoke('sd:settings:set', patch),
  },
})

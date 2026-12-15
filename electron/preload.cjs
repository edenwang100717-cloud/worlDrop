const { contextBridge, ipcRenderer, webUtils } = require('electron')

contextBridge.exposeInMainWorld('wd', {
  platform: process.platform,
  pathForFile: (file) => webUtils.getPathForFile(file),
  identity: () => ipcRenderer.invoke('wd:identity'),
  modules: {
    list: () => ipcRenderer.invoke('wd:modules:list'),
    install: (payload) => ipcRenderer.invoke('wd:modules:install', payload),
    remove: (id) => ipcRenderer.invoke('wd:modules:remove', id),
  },
  readAsDataUrl: (p) => ipcRenderer.invoke('wd:readAsDataUrl', p),
  skin: {
    applyLocal: (payload) => ipcRenderer.invoke('wd:skin:applyLocal', payload),
    ensureCSL: (payload) => ipcRenderer.invoke('wd:skin:ensureCSL', payload),
    uploadPremium: (payload) => ipcRenderer.invoke('wd:skin:uploadPremium', payload),
  },
  worlds: {
    list: () => ipcRenderer.invoke('wd:worlds'),
    create: (payload) => ipcRenderer.invoke('wd:world:create', payload),
    remove: (id) => ipcRenderer.invoke('wd:world:remove', id),
    restore: (payload) => ipcRenderer.invoke('wd:world:restore', payload),
    install: (payload) => ipcRenderer.invoke('wd:world:install', payload),
    addProject: (payload) => ipcRenderer.invoke('wd:world:addProject', payload),
    launch: (id, opts) => ipcRenderer.invoke('wd:world:launch', id, opts),
    duplicate: (payload) => ipcRenderer.invoke('wd:world:duplicate', payload),
    stop: (id) => ipcRenderer.invoke('wd:world:stop', id),
    disableShaders: (id) => ipcRenderer.invoke('wd:world:disableShaders', id),
    recover: (payload) => ipcRenderer.invoke('wd:world:recover', payload),
    removeItem: (payload) => ipcRenderer.invoke('wd:world:removeItem', payload),
    restoreItem: (payload) => ipcRenderer.invoke('wd:world:restoreItem', payload),
    importSaveFolder: (payload) => ipcRenderer.invoke('wd:world:importSaveFolder', payload),
    createFromSave: (payload) => ipcRenderer.invoke('wd:world:createFromSave', payload),
    importBundle: (payload) => ipcRenderer.invoke('wd:world:importBundle', payload),
    changeVersion: (payload) => ipcRenderer.invoke('wd:world:changeVersion', payload),
    reorder: (payload) => ipcRenderer.invoke('wd:world:reorder', payload),
    toggleItem: (payload) => ipcRenderer.invoke('wd:world:toggleItem', payload),
    rename: (payload) => ipcRenderer.invoke('wd:world:rename', payload),
    importModpack: (payload) => ipcRenderer.invoke('wd:modpack:import', payload),
    moveItem: (payload) => ipcRenderer.invoke('wd:world:moveItem', payload),
  },
  sniff: (paths) => ipcRenderer.invoke('wd:sniff', paths),
  modrinth: {
    search: (payload) => ipcRenderer.invoke('wd:modrinth:search', payload),
  },
  meta: {
    versions: () => ipcRenderer.invoke('wd:meta:versions'),
  },
  reveal: (p) => ipcRenderer.invoke('wd:shell:reveal', p),
  net: {
    status: () => ipcRenderer.invoke('wd:net:status'),
    onStatus: (cb) => {
      const fn = (_e, payload) => cb(payload)
      ipcRenderer.on('wd:net', fn)
      return () => ipcRenderer.removeListener('wd:net', fn)
    },
  },
  pack: {
    create: (payload) => ipcRenderer.invoke('wd:pack:create', payload),
    pickOut: (payload) => ipcRenderer.invoke('wd:pack:pickOut', payload),
    defaultOut: (payload) => ipcRenderer.invoke('wd:pack:defaultOut', payload),
  },
  settings: {
    get: () => ipcRenderer.invoke('wd:settings:get'),
    set: (patch) => ipcRenderer.invoke('wd:settings:set', patch),
  },
  onboarding: {
    state: () => ipcRenderer.invoke('wd:onboarding:state'),
    done: () => ipcRenderer.invoke('wd:onboarding:done'),
  },
  java: {
    list: () => ipcRenderer.invoke('wd:java:list'),
    install: (major) => ipcRenderer.invoke('wd:java:install', major),
  },
  onJavaProgress: (cb) => {
    const handler = (_e, payload) => cb(payload)
    ipcRenderer.on('wd:java:progress', handler)
    return () => ipcRenderer.removeListener('wd:java:progress', handler)
  },
  openExternal: (url) => ipcRenderer.invoke('wd:open:external', url),
  saves: {
    scan: (payload) => ipcRenderer.invoke('wd:saves:scan', payload),
    pickDir: () => ipcRenderer.invoke('wd:saves:pickDir'),
    import: (payload) => ipcRenderer.invoke('wd:saves:import', payload),
  },
  crash: {
    copy: (payload) => ipcRenderer.invoke('wd:crash:copy', payload),
  },
  auth: {
    state: () => ipcRenderer.invoke('wd:auth:state'),
    setClientId: (v) => ipcRenderer.invoke('wd:auth:setClientId', v),
    start: (clientId) => ipcRenderer.invoke('wd:auth:start', clientId),
    cancel: () => ipcRenderer.invoke('wd:auth:cancel'),
    signout: () => ipcRenderer.invoke('wd:auth:signout'),
    refresh: () => ipcRenderer.invoke('wd:auth:refresh'),
    onSwipe: (cb) => {
    const handler = (_e, direction) => cb(direction)
    ipcRenderer.on('wd:swipe', handler)
    return () => ipcRenderer.removeListener('wd:swipe', handler)
  },
  onProgress: (cb) => {
      const handler = (_e, payload) => cb(payload)
      ipcRenderer.on('wd:auth:progress', handler)
      return () => ipcRenderer.removeListener('wd:auth:progress', handler)
    },
  },
  download: {
    stats: () => ipcRenderer.invoke('wd:download:stats'),
  },
  job: {
    cancel: (worldId) => ipcRenderer.invoke('wd:job:cancel', worldId),
  },
  onProgress: (cb) => {
    const handler = (_e, payload) => cb(payload)
    ipcRenderer.on('wd:progress', handler)
    return () => ipcRenderer.removeListener('wd:progress', handler)
  },
})

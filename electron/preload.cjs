'use strict'
// Chay's Photo Studio — Electron preload (context isolation ON).
// Exposes one minimal, audited surface to the web app.
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('chaysPhotoStudio', {
  isElectron: true,
  platform: process.platform,
  /** Set the native Windows title-bar colors for the selected app theme. */
  setTitleBarTheme(theme) {
    return ipcRenderer.invoke('chays:window-theme', theme)
  },
  /** Subscribe to image files launched from the OS. cb({name, type, data}). Returns unsubscribe. */
  onOpenFile(cb) {
    const listener = (_event, payload) => cb(payload)
    ipcRenderer.on('chays:open-file', listener)
    return () => ipcRenderer.removeListener('chays:open-file', listener)
  },
  /** App menu items the desktop shell adds (e.g. File > Open Image…). */
  onMenuCommand(cb) {
    const listener = (_event, payload) => cb(payload)
    ipcRenderer.on('chays:menu-command', listener)
    return () => ipcRenderer.removeListener('chays:menu-command', listener)
  },
  /** Audited automatic-update bridge backed by electron-updater in main. */
  updater: {
    status: () => ipcRenderer.invoke('chays:update:status'),
    check: () => ipcRenderer.invoke('chays:update:check'),
    install: () => ipcRenderer.invoke('chays:update:install'),
    getTier: () => ipcRenderer.invoke('chays:update:get-tier'),
    setTier: (tier) => ipcRenderer.invoke('chays:update:set-tier', tier),
    onState(cb) {
      const listener = (_event, payload) => cb(payload)
      ipcRenderer.on('chays:update-state', listener)
      return () => ipcRenderer.removeListener('chays:update-state', listener)
    },
  },
  // Desktop-only native image-processing bridge. The renderer never receives
  // process/child_process access; it can only invoke these audited commands.
  // GIMP is never probed at startup; these are explicit, on-demand IPC calls.
  gimpRuntime: {
    info: () => ipcRenderer.invoke('chays:gimp:info'),
    list: () => ipcRenderer.invoke('chays:gimp:list'),
    inspect: (name) => ipcRenderer.invoke('chays:gimp:inspect', name),
    run: (payload) => ipcRenderer.invoke('chays:gimp:run', payload),
    runScript: (payload) => ipcRenderer.invoke('chays:gimp:script', payload),
  },
  nativeTools: {
    info: (refresh = false) => ipcRenderer.invoke('chays:native-tools:info', refresh),
    listOperations: () => ipcRenderer.invoke('chays:native-tools:catalog', 'gegl'),
    inspectOperation: (kind, operation) => ipcRenderer.invoke('chays:native-tools:inspect', { kind, operation }),
    runGmic: (payload) => ipcRenderer.invoke('chays:native-tools:gmic', payload),
    runGegl: (payload) => ipcRenderer.invoke('chays:native-tools:gegl', payload),
  },
})

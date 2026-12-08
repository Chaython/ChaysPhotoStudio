'use client'
// ============================================================
// Native bridges — client glue between the web app and its
// distribution shells. Renders nothing.
//  1. PWA: registers the service worker (production only, so
//     `next dev` / HMR are never cached).
//  2. Electron desktop: relays "open image file" launches (file
//     associations / second-instance argv / macOS open-file) into
//     a DOM CustomEvent `chays:open-file` with a real File — the
//     editor app listens for it and runs the normal openFiles()
//     pipeline. The bridge is inert in a plain browser.
// ============================================================
import { useEffect } from 'react'
import { IMPORT_ACCEPT } from '@/editor/formats'
import { initializeUpdateManager } from '@/editor/update-check'
import { isChunkLoadError, reloadOnceForChunkError } from '@/editor/utils/chunk-recovery'

export function AppBridges() {
  useEffect(() => {
    // Connect the About/update UI to Electron's main-process updater or
    // Tauri's signed updater. Web/PWA and browser extensions keep their
    // browser-managed update behavior.
    const updateCleanup = initializeUpdateManager()

    const api = (window as unknown as {
      chaysPhotoStudio?: {
        onOpenFile?: (cb: (p: { name: string; type: string; data: ArrayBuffer | Uint8Array }) => void) => () => void
        onMenuCommand?: (cb: (cmd: string) => void) => () => void
      }
    }).chaysPhotoStudio

    // ---- 1. service worker (web/PWA only) ----
    // Desktop shells already ship every asset locally. A persistent service
    // worker there can retain HTML from an older release while the hashed
    // _next chunks changed, stranding the app on its loading fallback.
    const desktopShell = !!api || location.protocol === 'tauri:' || location.hostname === 'tauri.localhost'
    if ('serviceWorker' in navigator && desktopShell) {
      void navigator.serviceWorker.getRegistrations()
        .then(regs => Promise.all(regs.map(reg => reg.unregister())))
        .catch(() => {})
      if (typeof caches !== 'undefined') {
        void caches.keys()
          .then(keys => Promise.all(keys.filter(k => k.startsWith('chays-photo-studio-')).map(k => caches.delete(k))))
          .catch(() => {})
      }
    } else if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production'
        && /^https?:$/.test(location.protocol)) {
      // relative: resolves correctly on root hosting and sub-path
      // hosting (GitHub Pages) alike; the worker derives its own BASE.
      // `updateViaCache: 'none'` keeps the worker script itself out of the
      // HTTP cache, so a new deployment is picked up on the next launch.
      const register = () => {
        navigator.serviceWorker
          .register('sw.js', { updateViaCache: 'none' })
          .then(reg => { void reg.update() })
          .catch(() => {})
      }
      if (document.readyState === 'complete') register()
      else window.addEventListener('load', register, { once: true })
    }

    let tauriPollCleanup: (() => void) | undefined
    // ---- Tauri system-webview file association launches ----
    const tauri = (window as unknown as {
      __TAURI__?: { core?: { invoke?: (name: string) => Promise<[string, number[]][]> } }
    }).__TAURI__
    if (typeof tauri?.core?.invoke === 'function') {
      void tauri.core.invoke('take_associated_files').then(files => {
        for (const [name, data] of files) {
          if (!Array.isArray(data) || data.length === 0) continue
          const bytes = new Uint8Array(data)
          const file = new File([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], name, { type: 'application/octet-stream' })
          // The editor registers its file listener during hydration.
          let attempts = 0
          const deliver = () => {
            if ((window as unknown as { __chaysOpenFileReady?: boolean }).__chaysOpenFileReady) {
              window.dispatchEvent(new CustomEvent('chays:open-file', { detail: file }))
            } else if (++attempts < 300) window.setTimeout(deliver, 100)
          }
          deliver()
        }
      }).catch(error => console.warn('Unable to open associated files:', error))
      // Also collect launches forwarded after startup by the single-instance
      // plugin (Windows/Linux) or RunEvent::Opened (macOS).
      const poll = window.setInterval(() => {
        if (!(window as unknown as { __chaysOpenFileReady?: boolean }).__chaysOpenFileReady) return
        void tauri.core!.invoke!('take_associated_files').then(files => {
          for (const [name, data] of files) {
            if (!Array.isArray(data) || !data.length) continue
            const bytes = new Uint8Array(data)
            const file = new File([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer],
              name, { type: 'application/octet-stream' })
            window.dispatchEvent(new CustomEvent('chays:open-file', { detail: file }))
          }
        }).catch(() => {})
      }, 1500)
      // Cleanup registered with this React effect below.
      tauriPollCleanup = () => window.clearInterval(poll)
    }

    // ---- 2. Electron open-file bridge ----
    if (typeof api?.onOpenFile === 'function') {
      try {
        api.onOpenFile((payload) => {
          if (!payload?.data) return
          // normalize (Node Buffer | ArrayBuffer | TypedArray) → fresh Uint8Array
          const bytes = new Uint8Array(payload.data as Uint8Array | ArrayBuffer)
          const file = new File([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], payload.name || 'image.png', {
            type: payload.type || 'image/png',
          })
          window.dispatchEvent(new CustomEvent('chays:open-file', { detail: file }))
        })
      } catch {
        // bridge present but unavailable — ignore
      }
    }
    // Electron's own File > Open Image… → file picker → app open pipeline
    if (typeof api?.onMenuCommand === 'function') {
      try {
        api.onMenuCommand((cmd) => {
          if (cmd !== 'open') return
          const input = document.createElement('input')
          input.type = 'file'
          input.accept = IMPORT_ACCEPT
          input.multiple = true
          input.onchange = () => {
            const files = Array.from(input.files ?? [])
            if (files.length) window.dispatchEvent(new CustomEvent('chays:open-file', { detail: files }))
          }
          input.click()
        })
      } catch {
        // ignore
      }
    }
    // ---- 3. chunk-load recovery ----
    // A stale service-worker cache can leave the running app asking for a
    // chunk that no longer exists. Reload once so the shell, the worker
    // cache and the chunk list agree again.
    const onWindowError = (event: ErrorEvent) => {
      if (isChunkLoadError(event.error ?? event.message)) reloadOnceForChunkError()
    }
    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      if (isChunkLoadError(event.reason)) reloadOnceForChunkError()
    }
    window.addEventListener('error', onWindowError)
    window.addEventListener('unhandledrejection', onUnhandledRejection)

    return () => {
      window.removeEventListener('error', onWindowError)
      window.removeEventListener('unhandledrejection', onUnhandledRejection)
      tauriPollCleanup?.()
      updateCleanup()
    }
  }, [])

  return null
}

import packageInfo from '../../package.json'

// Import the default JSON object: webpack warns (and will eventually fail) on
// named imports from modules that only expose a default export.
export const currentVersion = packageInfo.version

export interface ReleaseCheck {
  tag: string
  name: string
  notes: string
  publishedAt: string
  url: string
  /** Only a higher semantic app version is unambiguously newer. */
  newerVersion: boolean
  /** Continuous build tags share the same base app version. */
  sameVersionFamily: boolean
}

export type UpdateChannel = 'electron' | 'tauri' | 'web' | 'extension' | 'unknown'
export type UpdatePhase =
  | 'idle'
  | 'checking'
  | 'available'
  | 'downloading'
  | 'downloaded'
  | 'up-to-date'
  | 'error'
  | 'unsupported'

export interface UpdateState {
  channel: UpdateChannel
  phase: UpdatePhase
  /** Whether this distribution has an automatic update mechanism enabled. */
  automatic: boolean
  version?: string
  percent?: number
  transferred?: number
  total?: number
  message?: string
  canInstall?: boolean
  release?: ReleaseCheck
}

interface GitHubRelease {
  tag_name?: string
  name?: string
  body?: string | null
  published_at?: string | null
  draft?: boolean
}

export interface ElectronUpdaterBridge {
  status(): Promise<UpdateState>
  check(): Promise<UpdateState>
  install(): Promise<boolean>
  onState(callback: (state: UpdateState) => void): () => void
}

interface TauriRuntimeInfo {
  platform: 'windows' | 'macos' | 'linux'
  arch: string
  appimage: boolean
  updaterSupported: boolean
}

const UPDATE_INTERVAL_MS = 6 * 60 * 60 * 1000
const INITIAL_CHECK_DELAY_MS = 5_000
const UPDATE_TIMEOUT_MS = 30_000

function coreVersion(version: string): number[] | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:$|[+-])/.exec(version.trim())
  return match ? match.slice(1, 4).map(Number) : null
}

export function compareCoreVersions(a: string, b: string): number | null {
  const av = coreVersion(a), bv = coreVersion(b)
  if (!av || !bv) return null
  for (let i = 0; i < 3; i++) if (av[i] !== bv[i]) return Math.sign(av[i] - bv[i])
  return 0
}

/** Explicit release lookup used by web and manually installed extensions. */
export async function checkForReleases(fetcher: typeof fetch = fetch): Promise<ReleaseCheck> {
  const response = await fetcher('https://api.github.com/repos/Chaython/ChaysPhotoStudio/releases?per_page=10', {
    headers: { Accept: 'application/vnd.github+json' },
    cache: 'no-store',
  })
  if (!response.ok) throw new Error(`Could not check releases (HTTP ${response.status}). Check internet connectivity.`)
  const releases = await response.json() as GitHubRelease[]
  if (!Array.isArray(releases)) throw new Error('Unexpected GitHub Releases response')
  const latest = releases.find(r => !r.draft && r.tag_name)
  if (!latest?.tag_name) throw new Error('No published release is available yet')
  const comparison = compareCoreVersions(latest.tag_name, currentVersion)
  return {
    tag: latest.tag_name,
    name: latest.name || latest.tag_name,
    notes: String(latest.body || '').slice(0, 700),
    publishedAt: latest.published_at || '',
    url: `https://github.com/Chaython/ChaysPhotoStudio/releases/tag/${encodeURIComponent(latest.tag_name)}`,
    newerVersion: comparison !== null && comparison > 0,
    sameVersionFamily: comparison === 0,
  }
}

function electronBridge(): ElectronUpdaterBridge | null {
  if (typeof window === 'undefined') return null
  const api = (window as unknown as {
    chaysPhotoStudio?: { updater?: ElectronUpdaterBridge }
  }).chaysPhotoStudio
  return api?.updater || null
}

function tauriInvoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (typeof window === 'undefined') return Promise.reject(new Error('Tauri is not available'))
  const invoke = (window as unknown as {
    __TAURI__?: { core?: { invoke?: (name: string, args?: Record<string, unknown>) => Promise<T> } }
  }).__TAURI__?.core?.invoke
  if (typeof invoke !== 'function') return Promise.reject(new Error('Tauri is not available'))
  return invoke(command, args)
}

export function detectUpdateChannel(): UpdateChannel {
  if (typeof window === 'undefined') return 'unknown'
  const native = window as unknown as {
    chaysPhotoStudio?: { isElectron?: boolean }
    __TAURI__?: unknown
    __TAURI_INTERNALS__?: unknown
    chrome?: { runtime?: { id?: string } }
    browser?: { runtime?: { id?: string } }
  }
  if (native.chaysPhotoStudio?.isElectron) return 'electron'
  if (native.__TAURI__ || native.__TAURI_INTERNALS__) return 'tauri'
  if (native.chrome?.runtime?.id || native.browser?.runtime?.id) return 'extension'
  return 'web'
}

function defaultAutomatic(channel: UpdateChannel): boolean {
  return channel === 'electron' || channel === 'tauri' || channel === 'web' || channel === 'extension'
}

function defaultMessage(channel: UpdateChannel): string {
  switch (channel) {
    case 'electron':
      return 'Stable updates are checked automatically and installed when the app closes.'
    case 'tauri':
      return 'Stable updates are checked and downloaded automatically.'
    case 'extension':
      return 'Store-installed extensions update automatically through the browser.'
    case 'web':
      return 'The service worker refreshes web assets automatically when a new deployment is available.'
    default:
      return 'Automatic updates are unavailable in this runtime.'
  }
}

let state: UpdateState = {
  channel: 'unknown',
  phase: 'idle',
  automatic: false,
  message: defaultMessage('unknown'),
}
const listeners = new Set<(next: UpdateState) => void>()
let initialized = false
let initializationConsumers = 0
let initializationCleanup: (() => void) | null = null
let pendingTauriUpdate: import('@tauri-apps/plugin-updater').Update | null = null
let tauriCheckPromise: Promise<UpdateState> | null = null

function setState(patch: Partial<UpdateState>): UpdateState {
  state = { ...state, ...patch }
  for (const listener of listeners) {
    try { listener(state) } catch { /* a stale UI subscriber must not break updates */ }
  }
  return state
}

export function getUpdateState(): UpdateState {
  return state
}

export function subscribeUpdateState(listener: (next: UpdateState) => void): () => void {
  listeners.add(listener)
  listener(state)
  return () => listeners.delete(listener)
}

async function getTauriRuntimeInfo(): Promise<TauriRuntimeInfo> {
  return tauriInvoke<TauriRuntimeInfo>('update_runtime_info')
}

async function performTauriUpdateCheck(): Promise<UpdateState> {
  setState({ phase: 'checking', message: 'Checking for a stable update…', canInstall: false })

  let runtime: TauriRuntimeInfo
  try {
    runtime = await getTauriRuntimeInfo()
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not determine the native update mode.'
    return setState({ phase: 'error', message })
  }

  // Tauri's signed updater supports NSIS, AppImage and macOS .app bundles.
  // A .deb installation remains owned by the operating system's package
  // manager, which cannot be replaced safely by the app updater.
  if (!runtime.updaterSupported) {
    return setState({
      phase: 'unsupported',
      automatic: false,
      canInstall: false,
      message: runtime.platform === 'linux'
        ? 'This system-package installation is updated by your Linux package manager.'
        : 'Automatic installation is not supported for this native package type.',
    })
  }

  let update: import('@tauri-apps/plugin-updater').Update | null = null
  try {
    const { check } = await import('@tauri-apps/plugin-updater')
    update = await check({ timeout: UPDATE_TIMEOUT_MS })
    if (!update) {
      pendingTauriUpdate = null
      return setState({
        phase: 'up-to-date',
        version: undefined,
        percent: undefined,
        transferred: undefined,
        total: undefined,
        canInstall: false,
        message: 'You are running the latest stable version.',
      })
    }

    setState({
      phase: 'available',
      version: update.version,
      percent: undefined,
      transferred: undefined,
      total: undefined,
      canInstall: false,
      message: `Version ${update.version} is available. Downloading it in the background…`,
      release: {
        tag: `v${update.version}`,
        name: `Version ${update.version}`,
        notes: String(update.body || '').slice(0, 700),
        publishedAt: update.date || '',
        url: `https://github.com/Chaython/ChaysPhotoStudio/releases/tag/v${update.version}`,
        newerVersion: true,
        sameVersionFamily: false,
      },
    })

    let transferred = 0
    let total = 0
    await update.download(event => {
      if (event.event === 'Started') {
        total = event.data.contentLength || 0
        setState({ phase: 'downloading', transferred, total, percent: total ? 0 : undefined })
      } else if (event.event === 'Progress') {
        transferred += event.data.chunkLength
        setState({
          phase: 'downloading',
          transferred,
          total,
          percent: total ? Math.min(100, Math.round((transferred / total) * 100)) : undefined,
        })
      } else {
        setState({ phase: 'downloading', transferred, total, percent: 100 })
      }
    })
    const downloadedVersion = update.version
    pendingTauriUpdate = update
    update = null // ownership moved to pendingTauriUpdate
    return setState({
      phase: 'downloaded',
      version: downloadedVersion,
      transferred,
      total,
      percent: 100,
      canInstall: true,
      message: `Version ${downloadedVersion} is ready. Restart to finish installing it.`,
    })
  } catch (error) {
    // A failed download still owns a native resource. Release it unless the
    // update was successfully transferred to pendingTauriUpdate above.
    if (update) await update.close().catch(() => {})
    if (pendingTauriUpdate) {
      await pendingTauriUpdate.close().catch(() => {})
      pendingTauriUpdate = null
    }
    const message = error instanceof Error ? error.message : 'The update check failed.'
    return setState({ phase: 'error', canInstall: false, message })
  }
}

async function checkTauriUpdates(): Promise<UpdateState> {
  if (pendingTauriUpdate && state.phase === 'downloaded') return state
  if (tauriCheckPromise) return tauriCheckPromise

  tauriCheckPromise = performTauriUpdateCheck()
  try {
    return await tauriCheckPromise
  } finally {
    tauriCheckPromise = null
  }
}

/**
 * Check for an update using the strongest mechanism available in the current
 * distribution. Native desktop shells check and download in the background;
 * web and extensions retain the explicit GitHub release lookup.
 */
export async function checkForUpdates(fetcher: typeof fetch = fetch): Promise<UpdateState> {
  const channel = detectUpdateChannel()
  if (channel === 'electron') {
    const bridge = electronBridge()
    if (!bridge) return setState({ channel, phase: 'unsupported', automatic: false, message: 'The Electron updater is unavailable.' })
    try {
      const next = await bridge.check()
      return setState(next)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'The update check failed.'
      return setState({ channel, phase: 'error', canInstall: false, message })
    }
  }
  if (channel === 'tauri') return checkTauriUpdates()

  setState({ phase: 'checking', message: 'Checking published releases…', canInstall: false })
  try {
    const release = await checkForReleases(fetcher)
    return setState({
      phase: release.newerVersion ? 'available' : 'up-to-date',
      release,
      canInstall: false,
      message: release.newerVersion
        ? `Version ${release.tag} is available.`
        : 'You are running the latest published version.',
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The release check failed.'
    return setState({ phase: 'error', canInstall: false, message })
  }
}

/** Install a downloaded native update and restart the application. */
export async function installUpdate(): Promise<boolean> {
  const channel = detectUpdateChannel()
  if (channel === 'electron') {
    const bridge = electronBridge()
    if (!bridge) return false
    return bridge.install()
  }
  if (channel !== 'tauri' || !pendingTauriUpdate) return false

  const update = pendingTauriUpdate
  pendingTauriUpdate = null
  try {
    const windows = typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent)
    if (windows) {
      // Tauri's Windows installer exits the current process and starts the
      // updated app itself.
      await update.install({ restartAfterInstall: true })
    } else {
      await update.install({ restartAfterInstall: false })
      const { relaunch } = await import('@tauri-apps/plugin-process')
      await relaunch()
    }
    return true
  } catch (error) {
    await update.close().catch(() => {})
    const message = error instanceof Error ? error.message : 'The update could not be installed.'
    setState({ phase: 'error', canInstall: false, message })
    return false
  }
}

/**
 * Connect the renderer to the native updater and start background checks.
 * Electron performs its checks in the main process; Tauri's signed updater
 * is driven here so both shells expose the same state to the About dialog.
 */
export function initializeUpdateManager(): () => void {
  initializationConsumers++
  let released = false
  const release = () => {
    if (released) return
    released = true
    initializationConsumers = Math.max(0, initializationConsumers - 1)
    if (initializationConsumers > 0) return
    try { initializationCleanup?.() } catch { /* ignore stale native listener cleanup */ }
    initializationCleanup = null
    initialized = false
  }

  if (initialized) return release
  initialized = true

  const channel = detectUpdateChannel()
  setState({
    channel,
    phase: 'idle',
    automatic: defaultAutomatic(channel),
    canInstall: false,
    message: defaultMessage(channel),
  })

  if (channel === 'electron') {
    const bridge = electronBridge()
    if (!bridge) {
      setState({ automatic: false, phase: 'unsupported', message: 'The Electron updater is unavailable.' })
      initializationCleanup = () => {}
      return release
    }
    const unsubscribe = bridge.onState(next => setState(next))
    initializationCleanup = unsubscribe
    void bridge.status().then(next => setState(next)).catch(() => {})
    return release
  }

  if (channel === 'tauri') {
    const initial = window.setTimeout(() => { void checkTauriUpdates() }, INITIAL_CHECK_DELAY_MS)
    const interval = window.setInterval(() => { void checkTauriUpdates() }, UPDATE_INTERVAL_MS)
    initializationCleanup = () => {
      window.clearTimeout(initial)
      window.clearInterval(interval)
    }
    return release
  }

  initializationCleanup = () => {}
  return release
}

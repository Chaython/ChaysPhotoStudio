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
/** Stable is the default; beta follows every continuous build. */
export type UpdateTier = 'stable' | 'beta'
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
  /** Opt-in release track. */
  tier: UpdateTier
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
  prerelease?: boolean
}

export interface ElectronUpdaterBridge {
  status(): Promise<UpdateState>
  check(): Promise<UpdateState>
  install(): Promise<boolean>
  getTier(): Promise<UpdateTier>
  setTier(tier: UpdateTier): Promise<UpdateState>
  onState(callback: (state: UpdateState) => void): () => void
}

interface TauriRuntimeInfo {
  platform: 'windows' | 'macos' | 'linux'
  arch: string
  appimage: boolean
  updaterSupported: boolean
}

interface TauriChannelUpdateMetadata {
  rid: number
  currentVersion: string
  version: string
  date?: string
  body?: string
  rawJson: Record<string, unknown>
}


const UPDATE_INTERVAL_MS = 6 * 60 * 60 * 1000
const INITIAL_CHECK_DELAY_MS = 5_000
const UPDATE_TIMEOUT_MS = 30_000

function parseVersion(version: string): { core: [number, number, number]; prerelease: string[] } | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(version.trim())
  if (!match) return null
  return {
    core: [Number(match[1]), Number(match[2]), Number(match[3])],
    prerelease: match[4] ? match[4].split('.') : [],
  }
}

function compareCores(a: [number, number, number], b: [number, number, number]): number {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return Math.sign(a[i] - b[i])
  return 0
}

/** Compare just the x.y.z family, ignoring any prerelease suffix. */
export function compareCoreVersions(a: string, b: string): number | null {
  const av = parseVersion(a), bv = parseVersion(b)
  if (!av || !bv) return null
  return compareCores(av.core, bv.core)
}

/**
 * Full semantic-version precedence, including prerelease identifiers.
 * A stable release sorts above every prerelease of the same x.y.z, and
 * numeric identifiers (`beta.10`) sort after earlier ones (`beta.9`).
 */
export function compareVersions(a: string, b: string): number | null {
  const av = parseVersion(a), bv = parseVersion(b)
  if (!av || !bv) return null
  const core = compareCores(av.core, bv.core)
  if (core !== 0) return core
  if (!av.prerelease.length && !bv.prerelease.length) return 0
  if (!av.prerelease.length) return 1
  if (!bv.prerelease.length) return -1

  const length = Math.max(av.prerelease.length, bv.prerelease.length)
  for (let i = 0; i < length; i++) {
    const left = av.prerelease[i]
    const right = bv.prerelease[i]
    if (left === undefined) return -1
    if (right === undefined) return 1
    const leftNumeric = /^\d+$/.test(left)
    const rightNumeric = /^\d+$/.test(right)
    if (leftNumeric && rightNumeric) {
      const delta = Number(left) - Number(right)
      if (delta !== 0) return Math.sign(delta)
    } else if (leftNumeric !== rightNumeric) {
      return leftNumeric ? -1 : 1
    } else if (left !== right) {
      return left < right ? -1 : 1
    }
  }
  return 0
}

/** Explicit release lookup used by web and manually installed extensions. */
export async function checkForReleases(
  fetcher: typeof fetch = fetch,
  tier: UpdateTier = 'stable',
): Promise<ReleaseCheck> {
  const response = await fetcher('https://api.github.com/repos/Chaython/ChaysPhotoStudio/releases?per_page=30', {
    headers: { Accept: 'application/vnd.github+json' },
    cache: 'no-store',
  })
  if (!response.ok) throw new Error(`Could not check releases (HTTP ${response.status}). Check internet connectivity.`)
  const releases = await response.json() as GitHubRelease[]
  if (!Array.isArray(releases)) throw new Error('Unexpected GitHub Releases response')
  const candidates = releases
    .filter(r => !r.draft && r.tag_name && /^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(r.tag_name) && (tier === 'beta' || !r.prerelease))
    .sort((a, b) => {
      const at = Date.parse(a.published_at || '') || 0
      const bt = Date.parse(b.published_at || '') || 0
      return bt - at
    })
  const latest = candidates[0]
  if (!latest?.tag_name) {
    throw new Error(tier === 'beta' ? 'No published beta release is available yet' : 'No stable release is available yet')
  }
  const coreComparison = compareCoreVersions(latest.tag_name, currentVersion)
  const precedence = compareVersions(latest.tag_name, currentVersion)
  return {
    tag: latest.tag_name,
    name: latest.name || latest.tag_name,
    notes: String(latest.body || '').slice(0, 700),
    publishedAt: latest.published_at || '',
    url: `https://github.com/Chaython/ChaysPhotoStudio/releases/tag/${encodeURIComponent(latest.tag_name)}`,
    newerVersion: precedence !== null && precedence > 0,
    sameVersionFamily: coreComparison === 0,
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

function defaultMessage(channel: UpdateChannel, tier: UpdateTier = 'stable'): string {
  const track = tier === 'beta' ? 'Beta' : 'Stable'
  switch (channel) {
    case 'electron':
      return `${track} updates are checked automatically and installed when the app closes.`
    case 'tauri':
      return `${track} updates are checked and downloaded automatically.`
    case 'extension':
      return 'Store-installed extensions update automatically through the browser.'
    case 'web':
      return 'The service worker refreshes web assets automatically when a new deployment is available.'
    default:
      return 'Automatic updates are unavailable in this runtime.'
  }
}

const TIER_STORAGE_KEY = 'chays-photo-studio.update-tier'
let activeTier: UpdateTier = 'stable'
let tierLoaded = false

function storedTier(): UpdateTier {
  if (!tierLoaded && typeof window !== 'undefined') {
    try { activeTier = window.localStorage.getItem(TIER_STORAGE_KEY) === 'beta' ? 'beta' : 'stable' } catch { activeTier = 'stable' }
    tierLoaded = true
  }
  return activeTier
}

function rememberTier(tier: UpdateTier): void {
  activeTier = tier
  tierLoaded = true
  if (typeof window === 'undefined') return
  try { window.localStorage.setItem(TIER_STORAGE_KEY, tier) } catch { /* private mode may reject storage */ }
}

let state: UpdateState = {
  channel: 'unknown',
  tier: 'stable',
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

export function getUpdateTier(): UpdateTier {
  return state.channel === 'electron' ? state.tier : storedTier()
}

/**
 * Opt into continuous beta builds, or return to the stable channel.
 * Electron persists this in the main process; web/native-webview builds
 * persist it locally and apply it to the next signed manifest request.
 */
export async function setUpdateTier(tier: UpdateTier): Promise<UpdateState> {
  const channel = detectUpdateChannel()
  if (channel === 'electron') {
    const bridge = electronBridge()
    if (!bridge) return setState({ channel, tier, phase: 'unsupported', automatic: false, message: 'The Electron updater is unavailable.' })
    try {
      const next = await bridge.setTier(tier)
      return setState(next)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'The update channel could not be changed.'
      return setState({ channel, phase: 'error', canInstall: false, message })
    }
  }
  if (channel === 'tauri' && pendingTauriUpdate) {
    return setState({
      tier: getUpdateTier(),
      message: 'Install the downloaded update before changing channels.',
    })
  }
  rememberTier(tier)
  return setState({
    tier,
    phase: 'idle',
    version: undefined,
    percent: undefined,
    transferred: undefined,
    total: undefined,
    canInstall: false,
    message: defaultMessage(channel, tier),
  })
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
  const tier = getUpdateTier()
  const track = tier === 'beta' ? 'beta' : 'stable'
  setState({ tier, phase: 'checking', message: `Checking for a ${track} update…`, canInstall: false })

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
    const metadata = await tauriInvoke<TauriChannelUpdateMetadata | null>('check_update_channel', {
      channel: tier,
      timeoutMs: UPDATE_TIMEOUT_MS,
    })
    if (!metadata) {
      pendingTauriUpdate = null
      const betaBuildOnStable = tier === 'stable' && currentVersion.includes('-')
      return setState({
        phase: 'up-to-date',
        version: undefined,
        percent: undefined,
        transferred: undefined,
        total: undefined,
        canInstall: false,
        message: betaBuildOnStable
          ? `No newer stable release is available. ${currentVersion} stays installed until a newer stable release ships.`
          : `You are running the latest ${track} version.`,
      })
    }

    const { Update } = await import('@tauri-apps/plugin-updater')
    update = new Update(metadata)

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

  const tier = getUpdateTier()
  const track = tier === 'beta' ? 'beta' : 'stable'
  setState({ tier, phase: 'checking', message: `Checking published ${track} releases…`, canInstall: false })
  try {
    const release = await checkForReleases(fetcher, tier)
    return setState({
      phase: release.newerVersion ? 'available' : 'up-to-date',
      release,
      canInstall: false,
      message: release.newerVersion
        ? `Version ${release.tag} is available.`
        : tier === 'stable' && currentVersion.includes('-')
          ? `No newer stable release is available. ${currentVersion} stays installed until a newer stable release ships.`
          : `You are running the latest published ${track} version.`,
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
  const tier = channel === 'electron' ? state.tier : storedTier()
  setState({
    channel,
    tier,
    phase: 'idle',
    automatic: defaultAutomatic(channel),
    canInstall: false,
    message: defaultMessage(channel, tier),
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

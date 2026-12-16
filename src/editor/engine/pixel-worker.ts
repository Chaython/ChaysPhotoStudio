// ============================================================
// pixel-worker.ts — main-thread wrapper + pool for the pixel-op
// Web Worker (Task 7-b). Offloads HEAVY one-shot pixel operations
// (dialog OK commits, menu filter commands, auto-correct, match
// color) off the main thread, proving the strict-threading
// architecture incrementally without rewriting the engine.
//
// Usage contract:
//   runPixelOpAsync(img, op)  — async; by default CONSUMES `img`'s
//     buffer (zero-copy transfer to the worker and back). Pass a
//     buffer you own — e.g. a fresh getImageData() result. The
//     promise resolves with a NEW ImageData (worker path) or the
//     SAME ImageData mutated in place (sync path for small images or a
//     retained pristine original). Other transferred-buffer errors reject,
//     allowing canvas-backed callers to re-fetch safe source pixels.
//     opts.keepInput — clones the input buffer first so the caller's
//     ImageData survives the call (one extra copy). The match-color
//     source is always copied, never consumed.
//
//   runPixelOpFromCanvas(canvas, op) — zero-risk convenience for
//     engine commit paths: pulls pixels from the canvas (disposable),
//     and on an unrecoverable worker failure re-fetches and runs
//     synchronously. The canvas is never touched until the caller
//     putImageData()s the result, so history/undo are unaffected.
//
// Pooling: max 2 workers, spawned lazily; a pending queue drains as
// workers go idle. Heavy blur filters get a much longer timeout so a legitimate
// long-running worker is never killed only to be re-run on the UI thread.
// Graceful degradation: any spawn failure / worker error / timeout latches the pool OFF for
// the session (one console warning) and every op runs synchronously
// through the very same image-ops functions.
//
// History integration stays on the main thread: the wrapper only
// computes pixels; callers write results back with putImageData and
// push history exactly like the sync path.
// ============================================================
import { applyFilter, applyAdjustment } from '../image-ops'
import { autoTone, autoContrast, autoColor, matchColor } from '../image-ops/auto'
import { perceptualWandMask } from '../image-ops/wand'
import { extendSelectionByColor } from '../image-ops/selection-color'
import { renderSelectionStroke } from '../image-ops/selection-stroke'
import { getProcessingPixelData } from '../utils/canvas'
import { isFloatPixelImage, type PixelImage } from '../image-ops/pixel-data'
import type { AdjustmentType, FilterType } from '../types'

export type PixelOpKind =
  | 'filter' | 'adjustment'
  | 'auto-tone' | 'auto-contrast' | 'auto-color'
  | 'match-color'
  | 'wand-mask'
  | 'selection-color' | 'selection-stroke'

/** Structured-cloneable op descriptor — closures cannot cross the worker boundary. */
export interface PixelOpSpec {
  kind: PixelOpKind
  /** filter/adjustment registry key */
  type?: string
  /** op parameters (merged over registry defaults inside image-ops) */
  params?: Record<string, any>
  /** match-color only: source stats image. NEVER consumed — always copied (must survive fallback re-runs). */
  source?: PixelImage
}

export interface PixelOpRunOptions {
  /** Abort a queued/in-flight operation. In-flight cancellation terminates only its worker. */
  signal?: AbortSignal
  /** keep the input ImageData usable after the call — the wrapper copies its buffer before transferring
   *  (the match-color source is ALWAYS copied and never consumed) */
  keepInput?: boolean
  /** forwarded from worker 'progress' messages (reserved — no op reports progress yet) */
  onProgress?: (p: number) => void
}

/** Thrown when the worker path loses the input pixels (timeout / load failure) and they
 *  cannot be re-run synchronously. Callers holding the source canvas can re-fetch. */
export class PixelOpUnrecoverableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PixelOpUnrecoverableError'
  }
}

/** A reported application/parameter failure inside an otherwise healthy
 * worker. Do not re-run partially mutated pixels or disable the worker pool. */
export class PixelOpOperationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PixelOpOperationError'
  }
}

/** A worker computation was intentionally superseded by a newer preview/request. */
export class PixelOpCancelledError extends Error {
  constructor(message = 'pixel operation cancelled') {
    super(message)
    this.name = 'PixelOpCancelledError'
  }
}

// ------------------------------------------------------------ tuning
const MAX_WORKERS = 2
// Reclaim worker heaps after a period without pixel operations.
const WORKER_IDLE_MS = 60_000
/** below this many pixels the worker round-trip costs more than the op — run sync */
export const SIZE_THRESHOLD_PX = 300_000 // 0.3 MP
const OP_TIMEOUT_MS = 20_000
const HEAVY_FILTER_TIMEOUT_MS = 180_000
const MAIN_THREAD_HEAVY_LIMIT_PX = 2_000_000
const NEVER_SYNC_FILTERS = new Set(['gaussian-blur', 'motion-blur', 'radial-blur'])

function avoidMainThreadFallback(width: number, height: number, op: PixelOpSpec): boolean {
  if (width * height < MAIN_THREAD_HEAVY_LIMIT_PX) return false
  if (op.kind === 'wand-mask' || op.kind === 'selection-color' || op.kind === 'selection-stroke') return true
  return op.kind === 'filter' && NEVER_SYNC_FILTERS.has(String(op.type ?? ''))
}

function workerRequiredError(op: PixelOpSpec): PixelOpUnrecoverableError {
  return new PixelOpUnrecoverableError(
    `${String(op.type ?? 'pixel operation')} requires the pixel worker at this image size; refusing a main-thread fallback that could freeze the editor`,
  )
}

function timeoutForJob(job: InternalJob): number {
  if (job.op.kind === 'wand-mask' || job.op.kind === 'selection-color' || job.op.kind === 'selection-stroke') return 60_000
  if (job.op.kind !== 'filter') return OP_TIMEOUT_MS
  const type = job.op.type
  if (type === 'gaussian-blur' || type === 'box-blur' || type === 'motion-blur' || type === 'radial-blur') {
    return HEAVY_FILTER_TIMEOUT_MS
  }
  return OP_TIMEOUT_MS
}

// ------------------------------------------------------------ pool state (client only — never touched during SSR)
interface InternalJob {
  id: number
  op: PixelOpSpec
  width: number
  height: number
  buffer: ArrayBuffer
  sourceBuffer: ArrayBuffer | null
  sourceWidth: number
  sourceHeight: number
  pixelType: 'u8' | 'f32'
  dynamicRange: 'sdr' | 'scene-linear'
  sourcePixelType: 'u8' | 'f32'
  sourceDynamicRange: 'sdr' | 'scene-linear'
  /** keepInput mode: the caller's untouched input to re-run synchronously on failure */
  original: PixelImage | null
  signal?: AbortSignal
  abortHandler?: () => void
  onProgress?: (p: number) => void
  resolve: (img: PixelImage) => void
  reject: (err: unknown) => void
  entry: WorkerEntry | null
  timer: ReturnType<typeof setTimeout> | null
}

interface WorkerEntry {
  worker: Worker
  ready: boolean
  job: InternalJob | null
  idleTimer: ReturnType<typeof setTimeout> | null
}

let pool: WorkerEntry[] = []
let pending: InternalJob[] = []
let nextJobId = 1
/** session latch — once any worker path fails, everything runs sync until page reload */
let broken = false
let warned = false
let timedOutWarned = false

function warnOnce(reason: string): void {
  broken = true
  if (!warned) {
    warned = true
    console.warn(`[zphoto] pixel worker unavailable (${reason}) — running pixel ops synchronously for this session`)
  }
}

function pixelType(img: PixelImage): 'u8' | 'f32' {
  return isFloatPixelImage(img) ? 'f32' : 'u8'
}

function pixelImageFromBuffer(
  buffer: ArrayBuffer, width: number, height: number, type: 'u8' | 'f32',
  dynamicRange: 'sdr' | 'scene-linear' = 'sdr',
): PixelImage {
  if (type === 'f32') {
    return { width, height, data: new Float32Array(buffer), precision: 'float32', dynamicRange }
  }
  return new ImageData(new Uint8ClampedArray(buffer), width, height)
}

function copyPixelBuffer(img: PixelImage): ArrayBuffer {
  return isFloatPixelImage(img)
    ? new Float32Array(img.data).buffer
    : new Uint8ClampedArray(img.data).buffer
}

function transferablePixelBuffer(img: PixelImage): ArrayBuffer {
  const data = img.data
  if (data.byteOffset === 0 && data.byteLength === data.buffer.byteLength && data.buffer instanceof ArrayBuffer) {
    return data.buffer
  }
  return copyPixelBuffer(img)
}

// ------------------------------------------------------------ synchronous dispatch (identical to the worker's)
/** Run a pixel op directly on the main thread, mutating `img` in place. Same dispatch table as the worker. */
export function runPixelOpSync(img: PixelImage, op: PixelOpSpec): PixelImage {
  switch (op.kind) {
    case 'filter': applyFilter(img, op.type as FilterType, op.params ?? {}); break
    case 'adjustment': applyAdjustment(img, op.type as AdjustmentType, op.params ?? {}); break
    case 'auto-tone': autoTone(img); break
    case 'auto-contrast': autoContrast(img); break
    case 'auto-color': autoColor(img); break
    case 'match-color': {
      if (!op.source) throw new Error('match-color requires a source image')
      matchColor(img, op.source, (op.params ?? {}) as never)
      break
    }
    case 'wand-mask': {
      const p = op.params ?? {}
      const x = Math.max(0, Math.min(img.width - 1, Math.round(Number(p.x) || 0)))
      const y = Math.max(0, Math.min(img.height - 1, Math.round(Number(p.y) || 0)))
      const mask = perceptualWandMask(img as ImageData, x, y, p as never)
      for (let i = 0, j = 0; i < mask.length; i++, j += 4) {
        img.data[j] = 255
        img.data[j + 1] = 255
        img.data[j + 2] = 255
        img.data[j + 3] = mask[i]
      }
      break
    }
    case 'selection-color': {
      const p = op.params ?? {}
      const mask = extendSelectionByColor(img as ImageData, p.selectionAlpha, p.mode, p.tolerance ?? 32)
      for (let i = 0, j = 0; i < mask.length; i++, j += 4) {
        img.data[j] = 255; img.data[j + 1] = 255; img.data[j + 2] = 255; img.data[j + 3] = mask[i]
      }
      break
    }
    case 'selection-stroke': renderSelectionStroke(img as ImageData, op.params as never); break
    default: throw new Error(`runPixelOpSync: unknown op "${String((op as PixelOpSpec).kind)}"`)
  }
  return img
}

// ------------------------------------------------------------ worker plumbing
function spawnWorker(): WorkerEntry | null {
  try {
    // Turbopack (Next.js 16 dev server) statically resolves this URL and swaps it
    // for a blob: bootstrap whose preamble loads the compiled worker chunks via
    // `importScripts(...)` — a CLASSIC-worker API. Spawning with { type:'module' }
    // crashes that bootstrap (importScripts is undefined in module workers), so
    // the worker is spawned CLASSIC; the bundler still compiles pixel-op.worker.ts
    // (a normal TS module) into those chunks. VERIFIED in the dev server: the blob
    // bootstrap + all three chunks return 200 and the op round-trips. Any load
    // failure still falls back to synchronous execution (see onerror below).
    const worker = new Worker(new URL('../workers/pixel-op.worker.ts', import.meta.url))
    const entry: WorkerEntry = { worker, ready: false, job: null, idleTimer: null }
    worker.onmessage = (ev: MessageEvent) => handleWorkerMessage(entry, ev)
    worker.onerror = (ev: ErrorEvent) => {
      // script load failure / uncaught worker crash — the pool is unusable
      const detail = ev && (ev.message || ev.filename)
        ? ` (${[ev.message, ev.filename, ev.lineno && `line ${ev.lineno}`].filter(Boolean).join(' @ ')})`
        : ''
      warnOnce(`worker failed to load or crashed${detail}`)
      shutdownPool()
    }
    return entry
  } catch (err) {
    warnOnce(`spawn threw: ${err instanceof Error ? err.message : String(err)}`)
    return null
  }
}

function retireIdleWorker(entry: WorkerEntry): void {
  if (entry.idleTimer) clearTimeout(entry.idleTimer)
  entry.idleTimer = null
  // A new operation may have arrived since the idle timer was scheduled.
  if (entry.job || pending.length || !pool.includes(entry)) return
  pool = pool.filter(e => e !== entry)
  try { entry.worker.terminate() } catch { /* already stopped */ }
}

function scheduleIdleRetirement(entry: WorkerEntry): void {
  if (entry.idleTimer) clearTimeout(entry.idleTimer)
  if (entry.job || pending.length || !pool.includes(entry)) return
  entry.idleTimer = setTimeout(() => retireIdleWorker(entry), WORKER_IDLE_MS)
}

/** terminate every worker; recover in-flight jobs; run queued jobs synchronously */
function shutdownPool(): void {
  for (const entry of pool) {
    if (entry.idleTimer) clearTimeout(entry.idleTimer)
    entry.idleTimer = null
    const job = entry.job
    try { entry.worker.terminate() } catch { /* already dead */ }
    if (job) recoverJob(job, 'worker pool shut down')
  }
  pool = []
  flushPendingSync()
}

function releaseJobAbort(job: InternalJob): void {
  if (job.signal && job.abortHandler) {
    job.signal.removeEventListener('abort', job.abortHandler)
  }
  job.abortHandler = undefined
}

/** Cancel queued work without dispatch, or retire only the worker running it. */
function cancelPixelJob(job: InternalJob): void {
  const queuedAt = pending.indexOf(job)
  if (queuedAt >= 0) pending.splice(queuedAt, 1)
  if (job.timer) clearTimeout(job.timer)
  job.timer = null
  const entry = job.entry
  job.entry = null
  releaseJobAbort(job)
  if (entry && entry.job === job) {
    entry.job = null
    if (entry.idleTimer) clearTimeout(entry.idleTimer)
    entry.idleTimer = null
    try { entry.worker.terminate() } catch { /* already stopped */ }
    pool = pool.filter(item => item !== entry)
  }
  job.reject(new PixelOpCancelledError())
  drainQueue()
}

/** queued jobs were never transferred — their buffers are still attached; run them sync */
function flushPendingSync(): void {
  const queued = pending
  pending = []
  for (const job of queued) {
    releaseJobAbort(job)
    if (job.signal?.aborted) {
      job.reject(new PixelOpCancelledError())
      continue
    }
    if (avoidMainThreadFallback(job.width, job.height, job.op)) {
      job.reject(workerRequiredError(job.op))
      continue
    }
    try {
      const img = pixelImageFromBuffer(job.buffer, job.width, job.height, job.pixelType, job.dynamicRange)
      job.resolve(runPixelOpSync(img, job.op))
    } catch (err) {
      job.reject(err)
    }
  }
}

/** finish an in-flight job whose worker died / timed out: pixels are gone unless we kept the input */
function recoverJob(job: InternalJob, reason: string): void {
  if (job.timer) clearTimeout(job.timer)
  job.timer = null
  releaseJobAbort(job)
  if (job.entry) job.entry.job = null
  job.entry = null
  if (job.original) {
    if (avoidMainThreadFallback(job.width, job.height, job.op)) {
      job.reject(workerRequiredError(job.op))
      return
    }
    // keepInput — the caller's ImageData was never transferred; re-run synchronously
    try {
      job.resolve(runPixelOpSync(job.original, job.op))
    } catch (err) {
      job.reject(err)
    }
    return
  }
  job.reject(new PixelOpUnrecoverableError(
    `pixel worker lost the input buffer (${reason}); pass keepInput or re-fetch pixels from the source canvas`,
  ))
}

function handleWorkerMessage(entry: WorkerEntry, ev: MessageEvent): void {
  const msg = ev.data as { id?: number; kind?: string; buffer?: ArrayBuffer; message?: string; p?: number }
  if (!msg || typeof msg.kind !== 'string') return
  if (msg.kind === 'ready') {
    entry.ready = true
    drainQueue()
    scheduleIdleRetirement(entry)
    return
  }
  const job = entry.job
  if (!job || msg.id !== job.id) return // stale / unknown response
  if (msg.kind === 'progress') {
    if (typeof msg.p === 'number') job.onProgress?.(msg.p)
    return
  }
  // terminal — clear timer, free the worker
  if (job.timer) clearTimeout(job.timer)
  job.timer = null
  releaseJobAbort(job)
  entry.job = null
  job.entry = null
  if (msg.kind === 'done' && msg.buffer) {
    job.resolve(pixelImageFromBuffer(msg.buffer, job.width, job.height, job.pixelType, job.dynamicRange))
    drainQueue()
    scheduleIdleRetirement(entry)
    return
  }
  if (msg.kind === 'error') {
    // The worker catches per-operation exceptions and remains healthy.
    // A bad filter parameter must not turn OFF background processing for
    // every subsequent filter. Never retry a partially mutated input.
    const message = msg.message ?? 'pixel operation failed'
    if (!message.startsWith('done-post failed:') && !message.includes('AND error-post failed:')) {
      job.reject(new PixelOpOperationError(message))
      drainQueue()
      scheduleIdleRetirement(entry)
      return
    }
    // A failed transport reply can indicate a broken worker protocol;
    // isolate it without trusting potentially detached or modified input.
    warnOnce(`worker reply failed: ${message}`)
    if (entry.idleTimer) clearTimeout(entry.idleTimer)
    try { entry.worker.terminate() } catch { /* already dead */ }
    const others = pool
    pool = []
    for (const e of others) {
      if (e === entry) continue
      const j = e.job
      if (e.idleTimer) clearTimeout(e.idleTimer)
      try { e.worker.terminate() } catch { /* already dead */ }
      if (j) recoverJob(j, 'worker pool shut down')
    }
    flushPendingSync()
    job.reject(new PixelOpUnrecoverableError(`pixel worker failed after input transfer: ${message}`))
    return
  }
}

function dispatch(entry: WorkerEntry, job: InternalJob): void {
  if (entry.idleTimer) clearTimeout(entry.idleTimer)
  entry.idleTimer = null
  entry.job = job
  job.entry = entry
  const timeoutMs = timeoutForJob(job)
  job.timer = setTimeout(() => {
    // A hung filter does not imply that other workers are broken. Killing the
    // entire pool and synchronously flushing queued filters can freeze the UI.
    // Retire only the timed-out worker and let the pool replace it.
    if (!timedOutWarned) {
      timedOutWarned = true
      console.warn(`[zphoto] pixel worker job timed out after ${Math.round(timeoutMs / 1000)}s; restarting only that worker`)
    }
    if (entry.idleTimer) clearTimeout(entry.idleTimer)
    entry.idleTimer = null
    try { entry.worker.terminate() } catch { /* already dead */ }
    pool = pool.filter(e => e !== entry)
    recoverJob(job, 'timeout')
    drainQueue()
  }, timeoutMs)
  const transfer: ArrayBuffer[] = [job.buffer]
  if (job.sourceBuffer) transfer.push(job.sourceBuffer)
  try {
    entry.worker.postMessage(
      {
        id: job.id,
        kind: 'op',
        op: job.op.kind,
        type: job.op.type,
        params: job.op.params,
        width: job.width,
        height: job.height,
        // Transfer only buffers that are also carried in the message payload.
        buffer: job.buffer,
        sourceBuffer: job.sourceBuffer ?? undefined,
        sourceWidth: job.sourceBuffer ? job.sourceWidth : undefined,
        sourceHeight: job.sourceBuffer ? job.sourceHeight : undefined,
        pixelType: job.pixelType,
        dynamicRange: job.dynamicRange,
        sourcePixelType: job.sourceBuffer ? job.sourcePixelType : undefined,
        sourceDynamicRange: job.sourceBuffer ? job.sourceDynamicRange : undefined,
      },
      transfer,
    )
  } catch (err) {
    // postMessage throws synchronously for uncloneable parameters (DataCloneError)
    // or detached transfer buffers. The job was never dispatched; release the
    // worker slot immediately rather than leaving it busy until a timeout.
    if (job.timer) clearTimeout(job.timer)
    job.timer = null
    releaseJobAbort(job)
    entry.job = null
    job.entry = null
    job.reject(new PixelOpOperationError(
      `pixel worker request could not be sent: ${err instanceof Error ? err.message : String(err)}`,
    ))
    drainQueue()
    scheduleIdleRetirement(entry)
  }
}

function drainQueue(): void {
  if (broken || !pending.length) return
  while (pending.length) {
    let entry = pool.find(e => e.job === null)
    if (!entry) {
      if (pool.length >= MAX_WORKERS) return
      const spawned = spawnWorker()
      if (!spawned) {
        // spawn failed + latched broken — flush what we hold synchronously
        flushPendingSync()
        return
      }
      pool.push(spawned)
      // messages queue inside the worker until its script loads — safe to dispatch now
      entry = spawned
    }
    dispatch(entry, pending.shift()!)
  }
}

// ------------------------------------------------------------ public API
/**
 * Run a heavy one-shot pixel op, off the main thread when worthwhile.
 *
 * CONTRACT: consumes `img`'s ArrayBuffer unless opts.keepInput — the input
 * ImageData is transferred to the worker and comes back as the RESOLVED value
 * (a new ImageData object wrapping the same buffer). Below SIZE_THRESHOLD_PX,
 * or when a pristine original is available, the op can run synchronously.
 * After a worker error with no untouched copy, the promise rejects instead of
 * reprocessing partially modified pixels. Callers write only resolved pixels
 * back to the canvas.
 */
export function runPixelOpAsync(img: PixelImage, op: PixelOpSpec, opts: PixelOpRunOptions = {}): Promise<PixelImage> {
  if (opts.signal?.aborted) return Promise.reject(new PixelOpCancelledError())
  // small images: the worker round-trip (post + transfer + spawn) costs more than the op
  if (img.width * img.height < SIZE_THRESHOLD_PX) {
    return Promise.resolve(runPixelOpSync(img, op))
  }
  if (typeof window === 'undefined') {
    return Promise.resolve(runPixelOpSync(img, op))
  }
  if (broken) {
    if (avoidMainThreadFallback(img.width, img.height, op)) return Promise.reject(workerRequiredError(op))
    return Promise.resolve(runPixelOpSync(img, op))
  }

  const keepInput = opts.keepInput === true
  // keepInput → hand the worker a copy so the caller's buffer stays valid
  const sendBuffer = keepInput ? copyPixelBuffer(img) : transferablePixelBuffer(img)
  // the source ImageData is NEVER consumed — always a copy. It is typically a small
  // stats downsample and must stay intact for the synchronous fallback re-run.
  let sourceBuffer: ArrayBuffer | null = null
  let sourceWidth = 0
  let sourceHeight = 0
  let sourcePixelType: 'u8' | 'f32' = 'u8'
  let sourceDynamicRange: 'sdr' | 'scene-linear' = 'sdr'
  if (op.source) {
    sourceBuffer = copyPixelBuffer(op.source)
    sourceWidth = op.source.width
    sourceHeight = op.source.height
    sourcePixelType = pixelType(op.source)
    sourceDynamicRange = isFloatPixelImage(op.source) ? (op.source.dynamicRange ?? 'sdr') : 'sdr'
  }

  return new Promise<PixelImage>((resolve, reject) => {
    const job: InternalJob = {
      id: nextJobId++,
      op,
      width: img.width,
      height: img.height,
      buffer: sendBuffer,
      sourceBuffer,
      sourceWidth,
      sourceHeight,
      pixelType: pixelType(img),
      dynamicRange: isFloatPixelImage(img) ? (img.dynamicRange ?? 'sdr') : 'sdr',
      sourcePixelType,
      sourceDynamicRange,
      original: keepInput ? img : null,
      signal: opts.signal,
      onProgress: opts.onProgress,
      resolve,
      reject,
      entry: null,
      timer: null,
    }
    if (job.signal) {
      job.abortHandler = () => cancelPixelJob(job)
      job.signal.addEventListener('abort', job.abortHandler, { once: true })
      if (job.signal.aborted) {
        cancelPixelJob(job)
        return
      }
    }
    // always route through the queue so older jobs are never starved by new ones
    pending.push(job)
    if (pool.length < MAX_WORKERS && !pool.find(e => e.job === null)) {
      const entry = spawnWorker()
      if (entry) pool.push(entry)
      else {
        // spawn failed + latched broken — flush synchronously (buffers still attached)
        flushPendingSync()
        return
      }
    }
    drainQueue()
  })
}

/**
 * Zero-risk entry point for engine commit paths: pixels come from (and only ever
 * touch) the layer canvas after the caller putImageData()s the result. On an
 * unrecoverable worker failure the canvas pixels are re-fetched and the op runs
 * synchronously — the observable behavior is identical to the sync path.
 */
export async function runPixelOpFromCanvas(canvas: HTMLCanvasElement, op: PixelOpSpec): Promise<PixelImage> {
  const img = getProcessingPixelData(canvas) // fresh + disposable → zero-copy transfer
  try {
    return await runPixelOpAsync(img, op)
  } catch (err) {
    if (err instanceof PixelOpUnrecoverableError) {
      if (avoidMainThreadFallback(canvas.width, canvas.height, op)) throw err
      // the canvas was never written — re-fetch and run synchronously when safe
      return runPixelOpSync(getProcessingPixelData(canvas), op)
    }
    throw err
  }
}

// ------------------------------------------------------------ debug bridge (client only)
if (typeof window !== 'undefined') {
  ;(window as any).__zphotoPixelWorker = {
    /** pool state for debugging / verification */
    getState(): { workers: number; busy: number; pending: number; broken: boolean; threshold: number } {
      return {
        workers: pool.length,
        busy: pool.filter(e => e.job !== null).length,
        pending: pending.length,
        broken,
        threshold: SIZE_THRESHOLD_PX,
      }
    },
    /** test hook: simulate a total worker failure (sync fallback must still complete the op) */
    forceFailure(): void {
      warnOnce('forced failure (debug bridge)')
      shutdownPool()
    },
    runPixelOpAsync,
    runPixelOpSync,
    runPixelOpFromCanvas,
    PixelOpUnrecoverableError,
  }
}

// Cancellation regression: a superseded pixel job must stop consuming worker
// time without disabling the shared pool or affecting unrelated operations.
import assert from 'node:assert/strict'
import { PixelOpCancelledError, PixelOpOperationError, runPixelOpAsync } from '../src/editor/engine/pixel-worker'

class CancellableWorker {
  static created = 0
  static dispatched = 0
  static terminated = 0
  static failNextDispatch = false
  readonly index: number
  onmessage: ((event: MessageEvent) => void) | null = null
  onerror: ((event: ErrorEvent) => void) | null = null

  constructor() {
    this.index = CancellableWorker.created++
    queueMicrotask(() => this.onmessage?.({ data: { kind: 'ready' } } as MessageEvent))
  }

  postMessage(message: { id: number; buffer: ArrayBuffer }) {
    CancellableWorker.dispatched++
    if (CancellableWorker.failNextDispatch) {
      CancellableWorker.failNextDispatch = false
      throw new Error('DataCloneError: intentional test failure')
    }
    if (this.index === 0) return // the superseded preview intentionally never replies
    const returned = message.buffer.slice(0)
    queueMicrotask(() => this.onmessage?.({
      data: { id: message.id, kind: 'done', buffer: returned },
    } as MessageEvent))
  }

  terminate() { CancellableWorker.terminated++ }
}

const previousWorker = Object.getOwnPropertyDescriptor(globalThis, 'Worker')
const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
const previousTimer = Object.getOwnPropertyDescriptor(globalThis, 'setTimeout')
const previousClearTimer = Object.getOwnPropertyDescriptor(globalThis, 'clearTimeout')
const scheduled: Array<() => void> = []
const input = () => {
  const data = new Float32Array(600 * 600 * 4)
  data[0] = 37
  return { width: 600, height: 600, data, precision: 'float32' as const, dynamicRange: 'sdr' as const }
}

try {
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {} })
  Object.defineProperty(globalThis, 'Worker', { configurable: true, value: CancellableWorker })
  Object.defineProperty(globalThis, 'setTimeout', {
    configurable: true,
    value: (callback: () => void) => {
      scheduled.push(callback)
      return scheduled.length as unknown as ReturnType<typeof setTimeout>
    },
  })
  Object.defineProperty(globalThis, 'clearTimeout', { configurable: true, value: () => undefined })

  const controller = new AbortController()
  const superseded = runPixelOpAsync(input(), { kind: 'auto-tone' }, { signal: controller.signal })
  assert.equal(CancellableWorker.dispatched, 1, 'the first large operation reaches a worker')
  controller.abort()
  await assert.rejects(superseded, PixelOpCancelledError)
  assert.equal(CancellableWorker.terminated, 1, 'only the worker running the cancelled job is retired')

  const next = await runPixelOpAsync(input(), { kind: 'auto-tone' })
  assert.equal(next.data[0], 37, 'a subsequent worker operation returns normally')
  assert.equal(CancellableWorker.created, 2, 'the pool creates a replacement worker')
  assert.equal(CancellableWorker.dispatched, 2, 'the replacement handles the next request')
  assert.equal(CancellableWorker.terminated, 1, 'the replacement worker remains available')

  // A synchronous postMessage failure must detach the job's AbortSignal listener.
  let abortListenersAdded = 0
  let abortListenersRemoved = 0
  const testSignal = {
    aborted: false,
    addEventListener(type: string) { if (type === 'abort') abortListenersAdded++ },
    removeEventListener(type: string) { if (type === 'abort') abortListenersRemoved++ },
  } as unknown as AbortSignal
  CancellableWorker.failNextDispatch = true
  await assert.rejects(
    runPixelOpAsync(input(), { kind: 'auto-tone' }, { signal: testSignal }),
    PixelOpOperationError,
  )
  assert.equal(abortListenersAdded, 1, 'the failed dispatch registered its abort listener')
  assert.equal(abortListenersRemoved, 1, 'the failed dispatch removed its abort listener')

  console.log('Superseded and failed pixel jobs release cancellation state; the worker pool remains usable')
} finally {
  if (previousWorker) Object.defineProperty(globalThis, 'Worker', previousWorker)
  else Reflect.deleteProperty(globalThis, 'Worker')
  if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow)
  else Reflect.deleteProperty(globalThis, 'window')
  if (previousTimer) Object.defineProperty(globalThis, 'setTimeout', previousTimer)
  else Reflect.deleteProperty(globalThis, 'setTimeout')
  if (previousClearTimer) Object.defineProperty(globalThis, 'clearTimeout', previousClearTimer)
  else Reflect.deleteProperty(globalThis, 'clearTimeout')
}

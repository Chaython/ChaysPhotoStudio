// Modal frame picker for animated GIFs. Frames are already decoded and
// composited by gif-decoder.ts; this UI only chooses one frame or all frames.
// It follows the video frame picker's layout and keyboard handling so both
// importers feel like the same tool.
import { MAX_GIF_FRAMES } from './gif-decoder'

export interface GifFrameChoice {
  /** Frame index, or null to import every frame as a separate layer. */
  index: number | null
}

export interface GifFramePickerFrame {
  name?: string
  canvas?: HTMLCanvasElement | null
  delayMs?: number
}

export interface GifFramePickerOptions {
  /** NETSCAPE loop count; 0 means forever. */
  loopCount?: number | null
}

function formatDuration(ms: number): string {
  if (ms < 1000) return Math.max(0, Math.round(ms)) + ' ms'
  return (ms / 1000).toFixed(ms % 1000 === 0 ? 0 : 1) + ' s'
}

export function pickGifFrames(
  fileName: string,
  frames: GifFramePickerFrame[],
  options: GifFramePickerOptions = {},
): Promise<GifFrameChoice | null> {
  if (typeof document === 'undefined') return Promise.resolve({ index: 0 })
  if (frames.length < 2) return Promise.resolve({ index: 0 })
  const usable = frames.filter(frame => !!frame.canvas)
  if (usable.length < 2) return Promise.resolve({ index: 0 })
  return new Promise<GifFrameChoice | null>(resolve => {
    const overlay = document.createElement('div')
    overlay.className = 'fixed inset-0 z-[130] flex items-center justify-center bg-black/80 p-3 md:p-6'
    overlay.setAttribute('role', 'presentation')
    overlay.innerHTML = [
      '<section role="dialog" aria-modal="true" aria-label="Import frames from GIF" class="flex max-h-[95vh] w-full max-w-3xl flex-col overflow-hidden rounded-lg border border-border bg-panel text-foreground shadow-2xl">',
      ' <header class="flex shrink-0 items-center justify-between gap-2 border-b border-border px-4 py-3">',
      '  <div class="min-w-0"><h2 class="text-sm font-semibold">Import frames from GIF</h2><p data-gif-name class="truncate text-xs text-muted-foreground"></p></div>',
      '  <button type="button" data-gif-close class="rounded px-2 py-1 text-sm hover:bg-accent" aria-label="Cancel GIF import">✕</button>',
      ' </header>',
      ' <div class="flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-black p-2">',
      '  <canvas data-gif-preview class="max-h-[55vh] max-w-full object-contain" aria-label="GIF frame preview"></canvas>',
      ' </div>',
      ' <div class="flex shrink-0 flex-col gap-3 px-4 py-3">',
      '  <div class="flex items-center gap-3">',
      '   <button type="button" data-gif-play class="min-w-16 rounded border border-border px-2 py-1 text-xs hover:bg-accent">Play</button>',
      '   <input data-gif-timeline type="range" min="0" max="0" step="1" value="0" class="min-w-0 flex-1" aria-label="Select GIF frame"/>',
      '   <span data-gif-counter class="min-w-28 text-right font-mono text-xs text-muted-foreground"></span>',
      '  </div>',
      '  <div class="flex flex-wrap items-center justify-between gap-3 text-xs">',
      '   <label class="flex items-center gap-2 text-muted-foreground">Import',
      '    <select data-gif-mode class="rounded border border-input bg-background px-2 py-1 text-xs text-foreground" aria-label="GIF frame import mode">',
      '     <option value="single">Selected frame only</option>',
      '     <option value="all">All frames as separate layers</option>',
      '    </select>',
      '   </label>',
      '   <span data-gif-info class="text-muted-foreground"></span>',
      '  </div>',
      '  <p data-gif-hint class="text-[11px] text-muted-foreground">Every frame is composited exactly as it appears in the animation. Importing all frames creates one hidden layer per frame.</p>',
      '  <footer class="flex justify-end gap-2 border-t border-border pt-3">',
      '   <button type="button" data-gif-cancel class="rounded border border-border px-3 py-1.5 text-xs hover:bg-accent">Cancel</button>',
      '   <button type="button" data-gif-import class="rounded bg-primary px-4 py-1.5 text-xs font-medium text-primary-foreground">Import frame</button>',
      '  </footer>',
      ' </div>',
      '</section>',
    ].join('')
    const get = <T extends HTMLElement>(selector: string): T => {
      const element = overlay.querySelector<T>(selector)
      if (!element) throw new Error('GIF picker control missing: ' + selector)
      return element
    }
    const preview = get<HTMLCanvasElement>('[data-gif-preview]')
    const timeline = get<HTMLInputElement>('[data-gif-timeline]')
    const counter = get<HTMLElement>('[data-gif-counter]')
    const info = get<HTMLElement>('[data-gif-info]')
    const mode = get<HTMLSelectElement>('[data-gif-mode]')
    const play = get<HTMLButtonElement>('[data-gif-play]')
    const importButton = get<HTMLButtonElement>('[data-gif-import]')
    const cancel = get<HTMLButtonElement>('[data-gif-cancel]')
    const close = get<HTMLButtonElement>('[data-gif-close]')
    get<HTMLElement>('[data-gif-name]').textContent = fileName || 'Animated GIF'
    timeline.max = String(usable.length - 1)
    const loop = options.loopCount
    const loopLabel = loop === null || loop === undefined
      ? 'no loop metadata'
      : loop === 0 ? 'loops forever' : 'loops ' + loop + '×'
    const firstSize = usable[0].canvas!
    info.textContent = firstSize.width + ' × ' + firstSize.height + ' · ' + loopLabel
    if (usable.length > MAX_GIF_FRAMES) {
      get<HTMLElement>('[data-gif-hint]').textContent =
        'Only the first ' + MAX_GIF_FRAMES + ' frames can be imported at once.'
    }
    let index = 0
    let finished = false
    let timer: ReturnType<typeof setTimeout> | null = null
    let playing = false
    const previousFocus = typeof HTMLElement !== 'undefined' && document.activeElement instanceof HTMLElement
      ? document.activeElement : null
    const frameDelay = (frame: GifFramePickerFrame): number => {
      const delay = Number(frame.delayMs)
      // Very short or missing delays still need a readable preview; long
      // delays are capped so Play stays responsive.
      return Number.isFinite(delay) && delay > 0 ? Math.max(20, Math.min(5000, delay)) : 100
    }
    const paint = (next: number): void => {
      index = Math.max(0, Math.min(usable.length - 1, Math.round(next)))
      const canvas = usable[index].canvas
      if (!canvas) return
      // Keep the modal preview light even when the GIF is very large; the
      // frame selection itself uses the untouched composited canvas.
      const scale = Math.min(1, 1400 / Math.max(canvas.width, canvas.height))
      const previewWidth = Math.max(1, Math.round(canvas.width * scale))
      const previewHeight = Math.max(1, Math.round(canvas.height * scale))
      if (preview.width !== previewWidth || preview.height !== previewHeight) {
        preview.width = previewWidth
        preview.height = previewHeight
      }
      const ctx = preview.getContext('2d')
      if (ctx) {
        ctx.clearRect(0, 0, preview.width, preview.height)
        ctx.drawImage(canvas, 0, 0, preview.width, preview.height)
      }
      timeline.value = String(index)
      counter.textContent = 'Frame ' + (index + 1) + ' / ' + usable.length
      const delay = Number(usable[index].delayMs)
      info.textContent = canvas.width + ' × ' + canvas.height +
        (Number.isFinite(delay) && delay > 0 ? ' · ' + formatDuration(delay) : '') + ' · ' + loopLabel
    }
    const stopPlayback = (): void => {
      playing = false
      if (timer) { clearTimeout(timer); timer = null }
      play.textContent = 'Play'
    }
    const startPlayback = (): void => {
      if (finished || playing) return
      playing = true
      play.textContent = 'Pause'
      const tick = (): void => {
        if (finished || !playing) return
        paint((index + 1) % usable.length)
        timer = setTimeout(tick, frameDelay(usable[index]))
      }
      timer = setTimeout(tick, frameDelay(usable[index]))
    }
    const updateMode = (): void => {
      const all = mode.value === 'all'
      importButton.textContent = all ? 'Import all ' + usable.length + ' frames' : 'Import frame'
    }
    const cleanup = (): boolean => {
      if (finished) return false
      finished = true
      stopPlayback()
      overlay.remove()
      if (previousFocus?.isConnected) previousFocus.focus()
      return true
    }
    const finish = (choice: GifFrameChoice | null): void => {
      if (!cleanup()) return
      resolve(choice)
    }
    timeline.addEventListener('input', () => { stopPlayback(); paint(Number(timeline.value)) })
    mode.addEventListener('change', updateMode)
    play.addEventListener('click', () => {
      if (playing) stopPlayback()
      else startPlayback()
    })
    importButton.addEventListener('click', () => {
      finish({ index: mode.value === 'all' ? null : index })
    })
    cancel.addEventListener('click', () => finish(null))
    close.addEventListener('click', () => finish(null))
    overlay.addEventListener('pointerdown', event => {
      if (event.target === overlay) finish(null)
    })
    overlay.addEventListener('keydown', event => {
      // Block global editor hotkeys while choosing a frame.
      event.stopPropagation()
      const target = event.target as HTMLElement | null
      const tagName = target?.tagName?.toUpperCase()
      const formControl = tagName === 'INPUT' || tagName === 'SELECT' ||
        tagName === 'TEXTAREA' || target?.isContentEditable === true
      const interactive = formControl || tagName === 'BUTTON' || tagName === 'A'
      if (event.key === 'Escape') {
        event.preventDefault()
        finish(null)
      } else if (event.key === 'ArrowLeft' && !formControl) {
        event.preventDefault()
        stopPlayback()
        paint(index - 1)
      } else if (event.key === 'ArrowRight' && !formControl) {
        event.preventDefault()
        stopPlayback()
        paint(index + 1)
      } else if (event.key === ' ' && !interactive) {
        event.preventDefault()
        if (playing) stopPlayback()
        else startPlayback()
      } else if (event.key === 'Tab') {
        const focusable = Array.from(overlay.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"]):not(:disabled)',
        )).filter(element => element.getAttribute('tabindex') !== '-1' && element.getClientRects().length > 0)
        if (!focusable.length) {
          event.preventDefault()
          return
        }
        const active = focusable.indexOf(document.activeElement as HTMLElement)
        if (event.shiftKey && active <= 0) {
          event.preventDefault()
          focusable[focusable.length - 1].focus()
        } else if (!event.shiftKey && (active === -1 || active === focusable.length - 1)) {
          event.preventDefault()
          focusable[0].focus()
        }
      }
    })
    document.body.appendChild(overlay)
    updateMode()
    paint(0)
    cancel.focus()
  })
}

// Regression guard: animated GIFs must keep every composited frame and offer
// either one frame or all frames as editable layers, like multi-page TIFFs.
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import {
  composeGifFrames, decodeGifFrames, parseGif, MAX_GIF_FRAMES,
  MAX_GIF_SCREEN_PIXELS, MAX_GIF_TOTAL_PIXELS,
  type ParsedGif, type GifRawFrame,
} from '../src/editor/formats/gif-decoder'
import { encodeGif } from '../src/editor/animation/gif-encoder'
import { pickGifFrames } from '../src/editor/formats/gif-frame-picker'

check(typeof MAX_GIF_FRAMES === 'number' && MAX_GIF_FRAMES >= 100,
  'Animated GIF imports keep a useful frame budget')

function makeRgbaCanvas(width: number, height: number, rgba: Uint8ClampedArray): HTMLCanvasElement {
  return {
    width, height,
    getContext: (type: string) => type === '2d'
      ? { getImageData: () => ({ data: rgba, width, height }) }
      : null,
  } as unknown as HTMLCanvasElement
}

function solid(width: number, height: number, r: number, g: number, b: number, a = 255): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < data.length; i += 4) {
    data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = a
  }
  return data
}

const red = solid(2, 2, 255, 0, 0)
const green = solid(2, 2, 0, 255, 0)
const blue = solid(2, 2, 0, 0, 255)
const encoded = await encodeGif([
  { canvas: makeRgbaCanvas(2, 2, red), delayMs: 50 },
  { canvas: makeRgbaCanvas(2, 2, green), delayMs: 120 },
  { canvas: makeRgbaCanvas(2, 2, blue), delayMs: 30 },
], { colors: 4, dither: false, loopForever: true })
const encodedBytes = new Uint8Array(await encoded.arrayBuffer())

const parsed = parseGif(encodedBytes)
assert.equal(parsed.width, 2)
assert.equal(parsed.height, 2)
assert.equal(parsed.frames.length, 3, 'every animated GIF frame is parsed')
assert.equal(parsed.loopCount, 0, 'NETSCAPE loop metadata is retained')
assert.deepEqual(parsed.frames.map(frame => frame.delayMs), [50, 120, 30],
  'graphic-control delays are converted to milliseconds')
assert.equal(parsed.frames.every(frame => frame.disposal === 2), true,
  'restore-background disposal is parsed')
const composed = composeGifFrames(parsed)
assert.deepEqual([...composed[0].subarray(0, 4)], [255, 0, 0, 255], 'frame 1 composites red')
assert.deepEqual([...composed[1].subarray(0, 4)], [0, 255, 0, 255], 'frame 2 composites green')
assert.deepEqual([...composed[2].subarray(0, 4)], [0, 0, 255, 255], 'frame 3 composites blue')
assert.deepEqual([...parsed.frames[0].rgba.subarray(0, 4)], [255, 0, 0, 255],
  'the LZW stream decodes the first pixel exactly')

// A large random pattern over an exactly representable 256-colour palette
// forces the LZW dictionary through every code width, including full-table
// clear-code resets, and must round-trip pixel-for-pixel.
const patternPalette: Array<[number, number, number]> = []
for (let r = 0; r < 8 && patternPalette.length < 256; r++) {
  for (let g = 0; g < 8 && patternPalette.length < 256; g++) {
    for (let b = 0; b < 8 && patternPalette.length < 256; b++) {
      // Multiples of 32 survive the encoder's 5-bit-per-channel octree exactly.
      patternPalette.push([r * 32, g * 32, b * 32])
    }
  }
}
const patternSize = 128
const pattern = new Uint8ClampedArray(patternSize * patternSize * 4)
let patternSeed = 0x12345678
for (let pixel = 0; pixel < patternSize * patternSize; pixel++) {
  patternSeed = (Math.imul(patternSeed, 1664525) + 1013904223) >>> 0
  const [r, g, b] = patternPalette[patternSeed % patternPalette.length]
  const offset = pixel * 4
  pattern[offset] = r
  pattern[offset + 1] = g
  pattern[offset + 2] = b
  pattern[offset + 3] = 255
}
const patternGif = await encodeGif([
  { canvas: makeRgbaCanvas(patternSize, patternSize, pattern), delayMs: 40 },
], { colors: 256, dither: false, transparentBg: false, loopForever: false })
const patternParsed = parseGif(new Uint8Array(await patternGif.arrayBuffer()))
assert.equal(patternParsed.frames.length, 1)
assert.equal(patternParsed.loopCount, null, 'a GIF without NETSCAPE metadata has no loop count')
const patternPixels = patternParsed.frames[0].rgba
let patternMismatches = 0
for (let pixel = 0; pixel < patternSize * patternSize; pixel++) {
  for (let channel = 0; channel < 3; channel++) {
    if (patternPixels[pixel * 4 + channel] !== pattern[pixel * 4 + channel]) patternMismatches++
  }
}
assert.equal(patternMismatches, 0,
  'LZW code-width growth and dictionary resets decode the full pattern exactly')

// Disposal 1 keeps earlier pixels; disposal 2 clears the frame rectangle;
// disposal 3 restores the snapshot from before that frame was drawn.
function rawFrame(
  left: number, top: number, width: number, height: number,
  rgba: Uint8ClampedArray, disposal: number,
): GifRawFrame {
  return { left, top, width, height, rgba, delayMs: 0, disposal, hasTransparency: false }
}
function parsedFixture(frames: GifRawFrame[]): ParsedGif {
  return {
    width: 2, height: 1, frames, loopCount: null, hasTransparency: false,
    truncated: false, warnings: [],
  }
}
const keep = composeGifFrames(parsedFixture([
  rawFrame(0, 0, 2, 1, red.slice(0, 8), 1),
  rawFrame(1, 0, 1, 1, solid(1, 1, 0, 255, 0).slice(0, 4), 1),
]))
assert.deepEqual([...keep[1]], [255, 0, 0, 255, 0, 255, 0, 255],
  'disposal 1 keeps the previous frame behind a partial frame')

const restoreBackground = composeGifFrames(parsedFixture([
  rawFrame(0, 0, 2, 1, solid(2, 1, 255, 0, 0).slice(0, 8), 1),
  rawFrame(0, 0, 2, 1, solid(2, 1, 0, 255, 0).slice(0, 8), 2),
  rawFrame(0, 0, 1, 1, solid(1, 1, 0, 0, 255).slice(0, 4), 1),
]))
assert.deepEqual([...restoreBackground[2]], [0, 0, 255, 255, 0, 0, 0, 0],
  'disposal 2 clears the previous frame before the next frame')

const restorePrevious = composeGifFrames(parsedFixture([
  rawFrame(0, 0, 2, 1, solid(2, 1, 255, 0, 0).slice(0, 8), 1),
  rawFrame(0, 0, 2, 1, solid(2, 1, 0, 255, 0).slice(0, 8), 3),
  rawFrame(1, 0, 1, 1, solid(1, 1, 0, 0, 255).slice(0, 4), 1),
]))
assert.deepEqual([...restorePrevious[1]], [0, 255, 0, 255, 0, 255, 0, 255],
  'disposal 3 shows the frame itself')
assert.deepEqual([...restorePrevious[2]], [255, 0, 0, 255, 0, 0, 255, 255],
  'disposal 3 restores the previous snapshot for the following frame')

// Transparency: a transparent palette slot leaves the underlying pixels alone.
const transparentFrame: GifRawFrame = {
  left: 0, top: 0, width: 2, height: 1,
  rgba: Uint8ClampedArray.from([255, 0, 0, 255, 0, 0, 0, 0]),
  delayMs: 0, disposal: 1, hasTransparency: true,
}
const under = composeGifFrames(parsedFixture([
  rawFrame(0, 0, 2, 1, solid(2, 1, 0, 0, 255).slice(0, 8), 1),
  transparentFrame,
]))
assert.deepEqual([...under[1]], [255, 0, 0, 255, 0, 0, 255, 255],
  'transparent GIF pixels keep the composited frame underneath')

// ---- Canvas-backed decode and import routing -------------------------------
class FakeContext {
  image: { data: Uint8ClampedArray; width: number; height: number } | null = null
  putImageData(image: { data: Uint8ClampedArray; width: number; height: number }) {
    this.image = image
  }
  drawImage() {}
  clearRect() {}
  getContextAttributes() { return {} }
  getImageData() {
    return this.image ?? { data: new Uint8ClampedArray(4), width: 1, height: 1 }
  }
}
class FakeCanvas {
  width = 0
  height = 0
  ctx = new FakeContext()
  getContext() { return this.ctx }
}
class FakeImageData {
  data: Uint8ClampedArray
  width: number
  height: number
  constructor(data: Uint8ClampedArray, width: number, height: number) {
    this.data = data
    this.width = width
    this.height = height
  }
}
const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document')
const previousImageData = Object.getOwnPropertyDescriptor(globalThis, 'ImageData')
Object.defineProperty(globalThis, 'document', {
  configurable: true,
  value: {
    createElement(tag: string) {
      assert.equal(tag, 'canvas')
      return new FakeCanvas()
    },
  },
})
Object.defineProperty(globalThis, 'ImageData', {
  configurable: true,
  value: FakeImageData,
})
try {
  const decoded = await decodeGifFrames(encodedBytes)
  assert.equal(decoded.frames.length, 3)
  assert.deepEqual(decoded.frames.map(frame => frame.delayMs), [50, 120, 30])
  assert.deepEqual([...decoded.frames[0].rgba.subarray(0, 4)], [255, 0, 0, 255])
  const frameCanvas = decoded.frames[0].canvas as unknown as FakeCanvas
  assert.equal(frameCanvas.width, 2)
  assert.equal(frameCanvas.height, 2)
  assert.deepEqual([...frameCanvas.ctx.image!.data.subarray(0, 4)], [255, 0, 0, 255],
    'each composited frame is uploaded to its own canvas')
} finally {
  if (previousDocument) Object.defineProperty(globalThis, 'document', previousDocument)
  else Reflect.deleteProperty(globalThis, 'document')
  if (previousImageData) Object.defineProperty(globalThis, 'ImageData', previousImageData)
  else Reflect.deleteProperty(globalThis, 'ImageData')
}

// The format adapter must always decode every frame except in explicit
// single-frame preview paths.
const formats = readFileSync('src/editor/formats/index.ts', 'utf8')
assert.match(formats, /format === 'gif' && !options\?\.firstFrameOnly/,
  'animated GIFs use the structural decoder for normal imports')
assert.match(formats, /documentLayers: gif\.frames\.map/,
  'every composited GIF frame becomes a document layer')
assert.match(formats, /name: 'GIF frame ' \+ \(index \+ 1\)/)
assert.match(formats, /gifLoopCount: gif\.loopCount/)
assert.match(formats, /firstFrameOnly\?: boolean/)

// The Open path must route animated GIFs through the picker, and the picker
// must offer the all-frames mode.
const io = readFileSync('src/editor/engine/io.ts', 'utf8')
assert.match(io, /if \(!asLayer && format === 'gif'\)/,
  'Open handles GIF before the generic single-frame path')
assert.match(io, /pickGifFrames\(file\.name/,
  'Open asks the user which GIF frames to import')
assert.match(io, /choice\.index === null\)\s*\{\s*addStructuredDocument/,
  'Import all creates the complete multi-layer document')
assert.match(io, /decodeFile\(file, \{ firstFrameOnly: true \}\)/,
  'Place and preview fallbacks must not import every GIF frame')
const pickerSource = readFileSync('src/editor/formats/gif-frame-picker.ts', 'utf8')
assert.match(pickerSource, /All frames as separate layers/)
assert.match(pickerSource, /value="single">Selected frame only/)

// ---- Picker behavior with a minimal DOM ------------------------------------
type Listener = (event: Record<string, any>) => void
class FakeNode {
  listeners = new Map<string, Listener[]>()
  disabled = false
  value = ''
  textContent = ''
  innerHTML = ''
  className = ''
  removed = false
  isConnected = true
  width = 0
  height = 0
  drawing: unknown[] = []
  tag: string
  constructor(tag: string) { this.tag = tag }
  get tagName() { return this.tag.toUpperCase() }
  addEventListener(name: string, listener: Listener) {
    const entries = this.listeners.get(name) ?? []
    entries.push(listener)
    this.listeners.set(name, entries)
  }
  dispatch(name: string, data: Record<string, any> = {}) {
    const event = { type: name, target: this, stopPropagation() {}, preventDefault() {}, ...data }
    for (const listener of this.listeners.get(name) ?? []) listener(event)
  }
  setAttribute(_name: string, _value: string) {}
  getAttribute(_name: string) { return null }
  getClientRects() { return [{ width: 1, height: 1 }] }
  focus() { documentFake.activeElement = this }
  remove() { this.removed = true; this.isConnected = false }
  querySelector(selector: string): FakeNode | null { return controls.get(selector) ?? null }
  querySelectorAll(_selector: string): FakeNode[] {
    return [...controls.values()].filter(node =>
      (node.tag === 'button' || node.tag === 'input' || node.tag === 'select') && !node.disabled)
  }
}
class FakePreview extends FakeNode {
  ctx = {
    clearRect() {},
    drawImage: (canvas: unknown) => { this.drawing.push(canvas) },
  }
  getContext(type: string) { return type === '2d' ? this.ctx : null }
}
let controls = new Map<string, FakeNode>()
const previousFocus = new FakeNode('button')
let overlay: FakeNode | null = null
const documentFake = {
  activeElement: previousFocus as FakeNode | null,
  body: { appendChild(node: FakeNode) { overlay = node } },
  createElement(tag: string) {
    assert.equal(tag, 'div')
    controls = new Map()
    for (const name of ['name', 'close', 'play', 'timeline', 'counter', 'info', 'mode', 'cancel', 'import', 'hint']) {
      const element = new FakeNode(
        name === 'timeline' ? 'input' : name === 'mode' ? 'select' : name === 'hint' || name === 'info' || name === 'counter' || name === 'name' ? 'span' : 'button',
      )
      if (name === 'mode') element.value = 'single'
      if (name === 'play') element.textContent = 'Play'
      controls.set('[data-gif-' + name + ']', element)
    }
    controls.set('[data-gif-preview]', new FakePreview('canvas'))
    return new FakeNode('div')
  },
}
Object.assign(globalThis, { document: documentFake, HTMLElement: FakeNode })
try {
  const modal = (): FakeNode => {
    if (!overlay) throw Error('GIF overlay did not mount')
    return overlay
  }
  const frameCanvases = [0, 1, 2].map(index => ({
    width: 40, height: 30, index,
  } as unknown as HTMLCanvasElement))
  const first = pickGifFrames('animation.gif', frameCanvases.map((canvas, index) => ({
    canvas, delayMs: 40 + index * 10,
  })), { loopCount: 0 })
  assert.equal(modal().removed, false)
  assert.equal(controls.get('[data-gif-counter]')!.textContent, 'Frame 1 / 3')
  assert.match(controls.get('[data-gif-info]')!.textContent, /40 ms/)
  assert.match(controls.get('[data-gif-info]')!.textContent, /loops forever/)
  controls.get('[data-gif-import]')!.dispatch('click')
  assert.deepEqual(await first, { index: 0 })
  assert.equal(modal().removed, true)
  assert.equal(documentFake.activeElement, previousFocus, 'focus returns after import')

  const allFrames = pickGifFrames('animation.gif', frameCanvases.map(canvas => ({ canvas })))
  controls.get('[data-gif-mode]')!.value = 'all'
  controls.get('[data-gif-mode]')!.dispatch('change')
  assert.match(controls.get('[data-gif-import]')!.textContent, /all 3 frames/)
  controls.get('[data-gif-import]')!.dispatch('click')
  assert.deepEqual(await allFrames, { index: null }, 'all frames are imported as separate layers')

  const cancelled = pickGifFrames('animation.gif', frameCanvases.map(canvas => ({ canvas })))
  controls.get('[data-gif-cancel]')!.dispatch('click')
  assert.equal(await cancelled, null, 'Cancel leaves the document unchanged')
  assert.equal(modal().removed, true)

  const keyboard = pickGifFrames('animation.gif', frameCanvases.map(canvas => ({ canvas })))
  const keyboardOverlay = modal()
  keyboardOverlay.dispatch('keydown', { key: 'ArrowRight' })
  assert.equal(controls.get('[data-gif-timeline]')!.value, '1',
    'arrow keys step through frames without touching global shortcuts')
  keyboardOverlay.dispatch('keydown', { key: 'Escape' })
  assert.equal(await keyboard, null)

  const nativeKeys = pickGifFrames('animation.gif', frameCanvases.map(canvas => ({ canvas })))
  const nativeOverlay = modal()
  nativeOverlay.dispatch('keydown', {
    key: 'ArrowRight', target: controls.get('[data-gif-mode]'),
  })
  assert.equal(controls.get('[data-gif-timeline]')!.value, '0',
    'arrow keys stay with a focused select instead of stepping frames')
  nativeOverlay.dispatch('keydown', {
    key: ' ', target: controls.get('[data-gif-mode]'),
  })
  assert.equal(controls.get('[data-gif-play]')!.textContent, 'Play',
    'Space keeps the native behavior of a focused select')
  nativeOverlay.dispatch('keydown', {
    key: ' ', target: controls.get('[data-gif-import]'),
  })
  assert.equal(controls.get('[data-gif-play]')!.textContent, 'Play',
    'Space activates a focused button instead of starting playback')
  nativeOverlay.dispatch('keydown', { key: 'Escape' })
  assert.equal(await nativeKeys, null)
} finally {
  overlay = null
}
// Decoder memory guards: a single screen and the total decode budget, in pixels.
assert.equal(MAX_GIF_SCREEN_PIXELS, 24 * 1024 * 1024, 'screen pixel cap is 24 Mi')
assert.equal(MAX_GIF_TOTAL_PIXELS, 48 * 1024 * 1024, 'total pixel cap is 48 Mi')
assert.ok(MAX_GIF_TOTAL_PIXELS > MAX_GIF_SCREEN_PIXELS, 'total budget exceeds one screen')

console.log('GIF import: frame parsing, compositing, disposal, decode routing, all-frames picker, cancel and memory guards passed')

function check(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message)
}

// ============================================================
// corpus-hook - browser hook for the render-corpus GPU/CPU cross-test
//
// scripts/render-corpus/gpu-cdp.mjs drives this through CDP:
//   window.__corpusRenderGpu(fixtureDoc) -> { width, height, rgba: number[] }
//
// It converts a corpus fixture (the same JSON cpu-render.mjs consumes) into
// real Layer canvases, runs the production WebGL2 compositor
// (gl-composite.ts) and reads the target canvas back as straight-alpha RGBA.
//
// Source pixels deliberately use the oracle's hard-edged rasterizer instead
// of Canvas2D fill/arc: anti-aliased Canvas2D edges would differ from the
// CPU oracle by far more than the compositor's 2/255 tolerance and mask the
// actual blend-math result. Keep the draw ops byte-identical to
// scripts/render-corpus/cpu-render.mjs (fillRect/fillCircle/linearGradient).
// ============================================================
import type { Layer, PsDocument } from '../../types'
import { createCanvas, ctx2d } from '../../utils/canvas'
import { glCompositeDocument } from './gl-composite'

export interface CorpusRenderResult {
  width: number
  height: number
  /** straight-alpha RGBA bytes, identical layout to ImageData */
  rgba: number[]
}

type CorpusDrawOp =
  | { op: 'fillRect'; x: number; y: number; w: number; h: number; r: number; g: number; b: number; a: number }
  | { op: 'fillCircle'; cx: number; cy: number; radius: number; r: number; g: number; b: number; a: number }
  | { op: 'linearGradient'; x0: number; y0: number; x1: number; y1: number; stops: Array<{ offset: number; r: number; g: number; b: number; a: number }> }

interface CorpusLayerSpec {
  kind?: string
  name?: string
  visible?: boolean
  opacity?: number
  blendMode?: string
  clipped?: boolean
  maskEnabled?: boolean
  draw?: CorpusDrawOp[]
  mask?: { draw?: CorpusDrawOp[] }
}

export interface CorpusFixtureDoc {
  width: number
  height: number
  layers: CorpusLayerSpec[]
}

const clamp01 = (v: number) => v < 0 ? 0 : v > 1 ? 1 : v
const lerp = (a: number, b: number, t: number) => a + (b - a) * t

function fillRect(
  buf: Uint8ClampedArray, w: number, h: number,
  x: number, y: number, ww: number, hh: number,
  r: number, g: number, b: number, a: number,
): void {
  const x0 = Math.max(0, Math.floor(x)), y0 = Math.max(0, Math.floor(y))
  const x1 = Math.min(w, Math.ceil(x + ww)), y1 = Math.min(h, Math.ceil(y + hh))
  for (let yy = y0; yy < y1; yy++) {
    const base = yy * w * 4
    for (let xx = x0; xx < x1; xx++) {
      const i = base + xx * 4
      buf[i] = r; buf[i + 1] = g; buf[i + 2] = b; buf[i + 3] = a
    }
  }
}

function fillCircle(
  buf: Uint8ClampedArray, w: number, h: number,
  cx: number, cy: number, radius: number,
  r: number, g: number, b: number, a: number,
): void {
  const r2 = radius * radius
  const x0 = Math.max(0, Math.floor(cx - radius)), y0 = Math.max(0, Math.floor(cy - radius))
  const x1 = Math.min(w, Math.ceil(cx + radius)), y1 = Math.min(h, Math.ceil(cy + radius))
  for (let yy = y0; yy < y1; yy++) {
    const dy = yy - cy
    const base = yy * w * 4
    for (let xx = x0; xx < x1; xx++) {
      const dx = xx - cx
      if (dx * dx + dy * dy > r2) continue
      const i = base + xx * 4
      buf[i] = r; buf[i + 1] = g; buf[i + 2] = b; buf[i + 3] = a
    }
  }
}

function interpolateStops(
  stops: Array<{ offset: number; r: number; g: number; b: number; a: number }>,
  t: number,
) {
  let seg = [stops[0], stops[stops.length - 1]]
  for (let i = 0; i < stops.length - 1; i++) {
    if (t >= stops[i].offset && t <= stops[i + 1].offset) { seg = [stops[i], stops[i + 1]]; break }
  }
  const s0 = seg[0], s1 = seg[1]
  const span = Math.max(1e-6, s1.offset - s0.offset)
  const tt = clamp01((t - s0.offset) / span)
  return {
    r: lerp(s0.r, s1.r, tt), g: lerp(s0.g, s1.g, tt),
    b: lerp(s0.b, s1.b, tt), a: lerp(s0.a, s1.a, tt),
  }
}

function linearGradient(
  buf: Uint8ClampedArray, w: number, h: number,
  x0: number, y0: number, x1: number, y1: number,
  stops: Array<{ offset: number; r: number; g: number; b: number; a: number }>,
): void {
  const dx = x1 - x0, dy = y1 - y0
  const len2 = dx * dx + dy * dy
  for (let yy = 0; yy < h; yy++) {
    const base = yy * w * 4
    for (let xx = 0; xx < w; xx++) {
      let t = 0
      if (len2 > 0) t = ((xx - x0) * dx + (yy - y0) * dy) / len2
      t = clamp01(t)
      const c = interpolateStops(stops, t)
      const i = base + xx * 4
      buf[i] = c.r; buf[i + 1] = c.g; buf[i + 2] = c.b; buf[i + 3] = c.a
    }
  }
}

function renderOps(width: number, height: number, ops: CorpusDrawOp[]): HTMLCanvasElement {
  const buf = new Uint8ClampedArray(width * height * 4)
  for (const op of ops) {
    if (op.op === 'fillRect') fillRect(buf, width, height, op.x, op.y, op.w, op.h, op.r, op.g, op.b, op.a)
    else if (op.op === 'fillCircle') fillCircle(buf, width, height, op.cx, op.cy, op.radius, op.r, op.g, op.b, op.a)
    else if (op.op === 'linearGradient') linearGradient(buf, width, height, op.x0, op.y0, op.x1, op.y1, op.stops)
    else throw new Error(`corpus: unknown draw op ${(op as { op?: string }).op}`)
  }
  const canvas = createCanvas(width, height)
  ctx2d(canvas).putImageData(new ImageData(buf, width, height), 0, 0)
  return canvas
}

/** Fixture JSON -> production PsDocument with rasterized layer canvases. */
export function buildCorpusDocument(fixture: CorpusFixtureDoc): PsDocument {
  const width = Math.max(1, Math.floor(fixture.width))
  const height = Math.max(1, Math.floor(fixture.height))
  const layers: Layer[] = (fixture.layers ?? []).map((spec, index) => {
    const mask = spec.mask ? renderOps(width, height, spec.mask.draw ?? []) : null
    return {
      id: `corpus-${index}`,
      name: spec.name ?? `Layer ${index + 1}`,
      kind: 'raster',
      visible: spec.visible !== false,
      opacity: Number(spec.opacity ?? 100),
      blendMode: (spec.blendMode ?? 'normal') as Layer['blendMode'],
      locked: false,
      clipped: spec.clipped === true,
      canvas: renderOps(width, height, spec.draw ?? []),
      hdrPixels: null,
      offsetX: 0,
      offsetY: 0,
      source: null,
      transform: null,
      smartFilters: [],
      mask,
      maskEnabled: spec.maskEnabled !== false,
      vectorMask: null,
      adjustment: null,
      text: null,
      shape: null,
      blendIf: null,
      fx: null,
      _v: index + 1,
      _mv: mask ? 1 : 0,
    }
  })
  return {
    id: 'corpus-fixture',
    name: 'Corpus Fixture',
    width, height,
    activeLayerId: layers[0]?.id ?? null,
    selectedLayerIds: [],
    layers,
    selection: null,
    savedChannels: [],
    savedPaths: [],
    guides: [],
    colorSamplers: [],
    channelView: 'rgb',
    channelTarget: 'composite',
    channelEditingTarget: null,
    view: { zoom: 1, panX: 0, panY: 0 },
    history: { states: [], index: -1 },
    _epoch: 1,
    _stroke: null,
    _strokeLayerId: null,
    _strokeV: 0,
    _strokeErase: false,
    _strokeOpacity: 1,
    _strokeBlendMode: 'normal',
    artboards: [],
    activeArtboardId: null,
    previewFilter: null,
    previewAdjustment: null,
  } as unknown as PsDocument
}

/** Render a fixture through the production GPU compositor. */
export function corpusRenderGpu(fixture: CorpusFixtureDoc): CorpusRenderResult {
  const doc = buildCorpusDocument(fixture)
  const target = createCanvas(doc.width, doc.height)
  if (!glCompositeDocument(doc, target)) {
    throw new Error(
      'corpus: GPU compositor unavailable (WebGL2 missing/unsupported fixture, or GPU disabled — set localStorage "zphoto-gpu" to "1" and reload)',
    )
  }
  const data = ctx2d(target).getImageData(0, 0, doc.width, doc.height).data
  return { width: doc.width, height: doc.height, rgba: Array.from(data) }
}

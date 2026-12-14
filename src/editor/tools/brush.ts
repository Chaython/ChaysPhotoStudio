// ============================================================
// Brush / Pencil — GIMP-style Symmetry Painting + brush dynamics
// (Task 5-d):
//  · symmetry: mirror-x / mirror-y / point / mandala (2N dabs)
//  · scatter: random per-dab offset within a disk (per mirrored dab)
//  · fade: flow scales down to 0 over the first `fade` px of stroke length
//  · smoothing: lazy-brush filtered cursor (follow factor 1 - s/100·0.88)
//  · airbrush: stationary pointer keeps stamping at flow·0.18 every ~50ms
//  · dynamics: 'off' | 'velocity' (size) | 'velocity-opacity' (flow) |
//    'pressure' (pen → size); pen pressure → flow always (existing)
//  · pen pressure → flow ramp (mouse/touch gets full flow)
// Image-stamp brushes (Task 7-A):
//  · when an imported brush preset (GIMP .gbr) is ACTIVE, every dab
//    draws the preset canvas centered at (dx,dy) scaled so its largest
//    dimension ≈ 2·radius (brush size), axis-aligned (no rotation, v1),
//    alpha through the existing engine.dab flow/pressure path.
//  · the stamp is resolved LIVE at stroke start (brushPresets cache)
//    so runtime-installed brushes work without remounts; the whole
//    stroke keeps ONE resolved stamp (consistency within a stroke).
// Procedural tip library (Task 1-A):
//  · when NO image stamp is resolved, the dab shape comes from
//    tools/brush-tips.ts (`opts.tip`, default 'round-soft') — 10 tips
//    with per-tip default settings written by the tip picker.
//  · angle + angleFollow: rotatable tips (flat/angled/bristle/hair)
//    rotate per dab — angleFollow points them along the EMA-smoothed
//    travel direction (vector-EMA, wrap-safe) + the angle offset.
//  · roundness squashes the calligraphy nib.
//  · color jitter: at stroke start a 6-color quantized palette is
//    generated around the fg color; each dab picks a random entry
//    (keeps the stamp cache bounded — see brush-tips.ts).
//  · shape-aware cursor via drawTipCursor (rotated ellipse/square/fan).
//  · pencil paints TRUE aliased dabs (shared.pencilDab — thresholded
//    hard nib, pixel-perfect 0/255 edges, no tips/stamps/jitter).
// All mutable state lives inside the factory closure — nothing leaks
// between strokes, and brush/pencil each get their own closure.
// Single engine.beginStroke/endStroke per stroke; symmetry expands each
// dab into N positions on the shared stroke buffer.
// ============================================================
import type { Tool, PointerInfo, PsDocument } from '../types'
import { engine } from '../engine/engine'
import { clamp, createCanvas, ctx2d, hexToRgb, rgbToHsv, hsvToRgb, rgbToHex } from '../utils/canvas'
import {
  getOptions, brushSettingsFrom, getFgColor, getBgColor, walkDabsEach, softDab, pencilDab, drawBrushCursor,
  symmetricPointsInto, symmetricPoints, drawSymmetryOverlay, ema,
} from './shared'
import { getActiveId, getById, getCachedStampCanvas, warmPreset } from '../plugins/brush-presets'
import { getTip, drawTipCursor, jitterPalette, tipExtentMul } from './brush-tips'
import { useEditorStore } from '../store'

/** airbrush build-up: stamp cadence (ms) and flow reduction while stationary */
const AIRBRUSH_INTERVAL_MS = 50
const AIRBRUSH_FLOW_FACTOR = 0.18
/** EMA weight for the smoothed pointer speed (px/ms) */
const SPEED_EMA = 0.3
/** EMA weight for the smoothed travel direction (vector EMA — wrap-safe) */
const DIR_EMA = 0.35
const RAD = Math.PI / 180

let decoratedDabCanvas: HTMLCanvasElement | null = null
let dualMaskCanvas: HTMLCanvasElement | null = null
const textureTiles = new Map<string, HTMLCanvasElement>()
const MAX_TEXTURE_TILES = 128

function scratchCanvas(which: 'dab' | 'dual', size: number): HTMLCanvasElement {
  const s = Math.max(4, Math.ceil(size))
  let cv = which === 'dab' ? decoratedDabCanvas : dualMaskCanvas
  if (!cv || cv.width !== s || cv.height !== s) cv = createCanvas(s, s)
  if (which === 'dab') decoratedDabCanvas = cv
  else dualMaskCanvas = cv
  ctx2d(cv).clearRect(0, 0, s, s)
  return cv
}

function hashNoise(x: number, y: number): number {
  let n = (x * 374761393 + y * 668265263) | 0
  n = (n ^ (n >>> 13)) * 1274126177
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295
}

function brushTextureTile(kind: string, scalePct: number, depthPct: number, invert: boolean): HTMLCanvasElement {
  const size = clamp(Math.round(24 * clamp(scalePct, 25, 400) / 100), 6, 96)
  const depth = clamp(depthPct / 100, 0, 1)
  const key = `${kind}:${size}:${Math.round(depth * 100)}:${invert ? 1 : 0}`
  const hit = textureTiles.get(key)
  if (hit) return hit
  const cv = createCanvas(size, size)
  const cx = ctx2d(cv)
  const img = cx.createImageData(size, size)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let v = 1
    if (kind === 'noise') {
      v = .18 + hashNoise(x, y) * .82
    } else if (kind === 'paper') {
      const a = hashNoise(x, y)
      const b = hashNoise(Math.floor(x / 2) + 101, Math.floor(y / 2) + 211)
      v = .28 + (a * .45 + b * .55) * .72
    } else if (kind === 'dots') {
      const cell = Math.max(4, Math.round(size / 3))
      const dx = (x % cell) - cell / 2
      const dy = (y % cell) - cell / 2
      const rr = Math.hypot(dx, dy) / Math.max(1, cell * .34)
      v = rr <= 1 ? .25 + rr * .45 : 1
    } else {
      // woven canvas: two perpendicular thread bands with mild grain.
      const tx = .5 + .5 * Math.cos((x / Math.max(1, size)) * Math.PI * 8)
      const ty = .5 + .5 * Math.cos((y / Math.max(1, size)) * Math.PI * 8)
      v = .35 + (tx * .32 + ty * .32 + hashNoise(x, y) * .12)
    }
    v = clamp(v, 0, 1)
    if (invert) v = 1 - v
    const alpha = Math.round(255 * ((1 - depth) + depth * v))
    const i = (y * size + x) * 4
    img.data[i] = 255
    img.data[i + 1] = 255
    img.data[i + 2] = 255
    img.data[i + 3] = alpha
  }
  cx.putImageData(img, 0, 0)
  if (textureTiles.size >= MAX_TEXTURE_TILES) {
    const oldest = textureTiles.keys().next().value
    if (oldest !== undefined) textureTiles.delete(oldest)
  }
  textureTiles.set(key, cv)
  return cv
}

function decorateBrushDab(
  base: (ctx: CanvasRenderingContext2D, dx: number, dy: number) => void,
  opts: Record<string, any>,
  radius: number,
  extent: number,
  tipAngle: number,
  hardness: number,
): (ctx: CanvasRenderingContext2D, dx: number, dy: number) => void {
  const useTexture = opts.textureEnabled === true && Number(opts.textureDepth ?? 45) > 0
  const useDual = opts.dualBrush === true
  if (!useTexture && !useDual) return base

  return (ctx, dx, dy) => {
    const side = Math.max(8, Math.ceil(radius * 2 * Math.max(1, extent) + 12))
    const tmp = scratchCanvas('dab', side)
    const tc = ctx2d(tmp)
    const center = side / 2
    base(tc, center, center)

    if (useDual) {
      const dualId = typeof opts.dualTip === 'string' ? opts.dualTip : 'round-hard'
      const dual = getTip(dualId) ?? getTip('round-hard')
      if (dual) {
        const mask = scratchCanvas('dual', side)
        const mc = ctx2d(mask)
        const dualSize = Math.max(1, radius * 2 * clamp(Number(opts.dualSize ?? 65) / 100, .1, 2))
        dual.drawDab(mc, center, center, {
          size: dualSize,
          hardness,
          angle: tipAngle + Number(opts.dualAngle ?? 0),
          roundness: 100,
          color: '#ffffff',
          rand: Math.random,
        })
        tc.save()
        tc.globalCompositeOperation = 'destination-in'
        tc.drawImage(mask, 0, 0)
        tc.restore()
      }
    }

    if (useTexture) {
      const tile = brushTextureTile(
        String(opts.texture ?? 'canvas'),
        Number(opts.textureScale ?? 100),
        Number(opts.textureDepth ?? 45),
        opts.textureInvert === true,
      )
      const pattern = tc.createPattern(tile, 'repeat')
      if (pattern) {
        tc.save()
        tc.globalCompositeOperation = 'destination-in'
        tc.fillStyle = pattern
        tc.fillRect(0, 0, side, side)
        tc.restore()
      }
    }

    ctx.drawImage(tmp, dx - center, dy - center)
  }
}

interface StrokeState {
  active: boolean
  /** last position fed to walkDabs (doc space — the *filtered* cursor) */
  last: { x: number; y: number } | null
  /** lazy-brush filtered cursor (doc space), reset on pointerdown */
  filtered: { x: number; y: number } | null
  /** previous RAW pointer position (doc space) — speed measurement */
  prevRaw: { x: number; y: number } | null
  /** total filtered stroke length (doc px) — drives fade */
  traveled: number
  /** smoothed pointer speed in px/ms — drives velocity dynamics */
  speed: number
  /** last pointermove timestamp (performance.now) */
  lastT: number
  /** last PointerInfo (pressure/pointerType for airbrush stamps) */
  lastP: PointerInfo | null
  /** airbrush stamp position (doc space — the last painted point) */
  airbrushPos: { x: number; y: number } | null
  /** airbrush interval handle — guarded single-instance */
  airbrushTimer: ReturnType<typeof setInterval> | null
  /** image-stamp brush resolved at stroke start (Task 7-A); null = procedural dabs */
  stamp: { canvas: HTMLCanvasElement; spacing: number } | null
  /** procedural tip id resolved at stroke start (fallback 'round-soft') */
  tipId: string
  /** jittered 6-color palette (stroke start) — null = plain fg color */
  palette: string[] | null
  /** last dab position (doc space) — travel-direction measurement */
  lastDab: { x: number; y: number } | null
  /** pulled-string: the paint point the cursor pulls along the string */
  pullPos: { x: number; y: number } | null
  /** EMA-smoothed travel direction unit vector (wrap-safe angle) */
  dirX: number
  dirY: number
  /** true once a travel direction has been measured this stroke */
  hasDir: boolean
  /** Pencil Auto Erase resolves the stroke color once at pointer-down. */
  strokeColor: string | null
  /** Reused symmetry point buffer; no per-dab point/array allocations. */
  symmetryPoints: { x: number; y: number }[]
}

function makeBrush(kind: 'brush' | 'pencil'): Tool {
  const toolId = kind
  const st: StrokeState = {
    active: false, last: null, filtered: null, prevRaw: null, traveled: 0, speed: 0,
    lastT: 0, lastP: null, airbrushPos: null, airbrushTimer: null, stamp: null,
    tipId: 'round-soft', palette: null, lastDab: null, dirX: 1, dirY: 0, hasDir: false,
    strokeColor: null, symmetryPoints: [], pullPos: null,
  }
  let connectFrom: { x: number; y: number } | null = null
  let connectDocId: string | null = null
  let connectLayerId: string | null = null

  // ---------- option readers (re-read mid-stroke so the options bar is live) ----------

  function symmetryConfig(opts: Record<string, any>, w: number, h: number) {
    return {
      mode: typeof opts.symmetry === 'string' ? opts.symmetry : 'off',
      count: clamp(Math.round(opts.mandalaCount ?? 6), 3, 16),
      w, h,
    }
  }

  function strokeSpacing(opts: Record<string, any>, stamp: StrokeState['stamp']) {
    const settings = brushSettingsFrom(opts)
    // image stamps carry their own GIMP spacing (percent of stamp size)
    const spacingPct = stamp ? stamp.spacing : settings.spacing * 100
    return Math.max(1, (settings.size * Math.max(1, spacingPct)) / 100)
  }

  /** procedural tip for this stroke — pencil stays procedural-hard;
   *  eraser subset is enforced in eraser.ts (all tips allowed here) */
  function tipFor(opts: Record<string, any>): string {
    if (kind === 'pencil') return 'round-hard'
    const id = typeof opts.tip === 'string' ? opts.tip : 'round-soft'
    return getTip(id) ? id : 'round-soft'
  }

  /** Effective per-dab angle. Pen barrel rotation wins when enabled,
   * then pen tilt direction, then stroke-direction follow, then the static
   * brush angle. Mouse/touch remain unchanged. */
  function dabAngle(opts: Record<string, any>, p?: PointerInfo | null): number {
    const offset = clamp(opts.angle ?? 0, -360, 720)
    if (p?.pointerType === 'pen') {
      if (opts.twistAngle === true && Math.abs(p.twist) > 0.01) return p.twist + offset
      if (opts.tiltAngle === true && Math.hypot(p.tiltX, p.tiltY) > 1) {
        return Math.atan2(p.tiltY, p.tiltX) / RAD + offset
      }
    }
    if (opts.angleFollow === true && st.hasDir) {
      return Math.atan2(st.dirY, st.dirX) / RAD + offset
    }
    return offset
  }

  // ---------- Task 20 — brush dynamics additions ----------

  /**
   * Color Dynamics (Task 20-1): per-dab HSB jitter around the foreground
   * color, drifting a random amount toward the background color
   * (colorDynamicsJitter = fg-bg jitter amount). purity scales how far the
   * jitter may deviate from the base color (100 = full jitter range,
   * 0 = the flat fg→bg mix only). Returns null when the feature is off.
   */
  function colorDynamics(base: string, opts: Record<string, any>): string | null {
    if (opts.colorDynamics !== true) return null
    const jitter = clamp(Number(opts.colorDynamicsJitter ?? 0), 0, 100) / 100
    const purity = clamp(Number(opts.colorDynamicsPurity ?? 100), 0, 100) / 100
    if (jitter <= 0) return base
    const [r1, g1, b1] = hexToRgb(base)
    const [r2, g2, b2] = hexToRgb(getBgColor())
    const mix = Math.random() * jitter
    const r = r1 + (r2 - r1) * mix
    const g = g1 + (g2 - g1) * mix
    const b = b1 + (b2 - b1) * mix
    const [h, s, v] = rgbToHsv(r, g, b)
    const dev = (Math.random() * 2 - 1) * jitter * purity
    const h2 = (h + dev * 120 + 360) % 360
    const s2 = clamp(Math.round(s + dev * 25), 0, 100)
    const v2 = clamp(Math.round(v + dev * 25), 0, 100)
    return rgbToHex(...hsvToRgb(h2, s2, v2))
  }

  /**
   * Transfer (Task 20-2): per-dab flow ramp-in multiplier from the stroke
   * start (0 → 1 over transferScale px), shaped by transferSmoothness.
   * Returns 1 when the feature is off.
   */
  function transferRampIn(st: StrokeState, opts: Record<string, any>): number {
    if (opts.transfer !== true) return 1
    const scale = clamp(Number(opts.transferScale ?? 60), 1, 2000)
    const t = clamp(st.traveled / scale, 0, 1)
    const smooth = clamp(Number(opts.transferSmoothness ?? 50), 0, 100) / 100
    const smoothstep = t * t * (3 - 2 * t)
    return (1 - smooth) * t + smooth * smoothstep
  }

  /** separable 2-pass box blur of a single alpha plane (edges replicated) */
  function boxBlurAlpha(alpha: Float32Array, w: number, h: number, r: number): Float32Array {
    if (r < 1) return Float32Array.from(alpha)
    const tmp = new Float32Array(w * h)
    const out = new Float32Array(w * h)
    const norm = 1 / (r * 2 + 1)
    for (let y = 0; y < h; y++) {
      const row = y * w
      let acc = 0
      for (let i = -r; i <= r; i++) acc += alpha[row + clamp(i, 0, w - 1)]
      for (let x = 0; x < w; x++) {
        tmp[row + x] = acc * norm
        acc += alpha[row + clamp(x + r + 1, 0, w - 1)] - alpha[row + clamp(x - r, 0, w - 1)]
      }
    }
    for (let x = 0; x < w; x++) {
      let acc = 0
      for (let i = -r; i <= r; i++) acc += tmp[clamp(i, 0, h - 1) * w + x]
      for (let y = 0; y < h; y++) {
        out[y * w + x] = acc * norm
        acc += tmp[clamp(y + r + 1, 0, h - 1) * w + x] - tmp[clamp(y - r, 0, h - 1) * w + x]
      }
    }
    return out
  }

  /**
   * Post-stroke pass over the stroke buffer, run right before endStroke:
   * Transfer ramp-out fades alpha toward the release point; Wet Edges
   * darkens pigment at stroke edges where the stroke overlaps itself.
   * Mutates doc._stroke in place. No-op unless either feature is on.
   */
  function finalizeStroke(doc: PsDocument, opts: Record<string, any>, endpoint: { x: number; y: number } | null): void {
    const cv = doc._stroke
    if (!cv) return
    if (opts.transfer !== true && opts.wetEdges !== true) return
    const b = doc._strokeBbox
    if (!b) return
    const ctx = ctx2d(cv)
    const scale = clamp(Number(opts.transferScale ?? 60), 1, 2000)
    const pad = Math.ceil(scale) + 2
    const x0 = clamp(Math.floor(b.x - pad), 0, cv.width)
    const y0 = clamp(Math.floor(b.y - pad), 0, cv.height)
    const x1 = clamp(Math.ceil(b.x + b.w + pad), 0, cv.width)
    const y1 = clamp(Math.ceil(b.y + b.h + pad), 0, cv.height)
    const w = x1 - x0, h = y1 - y0
    if (w <= 0 || h <= 0) return
    const img = ctx.getImageData(x0, y0, w, h)
    const data = img.data
    const n = w * h
    const alpha = new Float32Array(n)
    for (let i = 0; i < n; i++) alpha[i] = data[i * 4 + 3] / 255

    // Wet edges: blur the alpha plane, darken pixels at alpha edges
    // (pigment accumulating at the stroke rim where it overlaps itself).
    if (opts.wetEdges === true) {
      const blur = boxBlurAlpha(alpha, w, h, 2)
      const strength = clamp(Number(opts.wetEdgesStrength ?? 60), 0, 100) / 100
      for (let i = 0; i < n; i++) {
        const edge = clamp(alpha[i] - blur[i], 0, 1)
        const m = 1 - edge * strength
        data[i * 4] *= m
        data[i * 4 + 1] *= m
        data[i * 4 + 2] *= m
      }
    }

    // Transfer ramp-out: fade alpha toward the stroke endpoint.
    if (opts.transfer === true && endpoint) {
      const smooth = clamp(Number(opts.transferSmoothness ?? 50), 0, 100) / 100
      const ex = endpoint.x - x0, ey = endpoint.y - y0
      for (let i = 0; i < n; i++) {
        const px = (i % w) - ex
        const py = Math.floor(i / w) - ey
        let m = clamp((scale - Math.hypot(px, py)) / scale, 0, 1)
        if (m > 0) {
          const smoothstep = m * m * (3 - 2 * m)
          m = (1 - smooth) * m + smooth * smoothstep
          alpha[i] *= m
        }
        data[i * 4 + 3] = Math.round(clamp(alpha[i], 0, 1) * 255)
      }
    } else {
      for (let i = 0; i < n; i++) data[i * 4 + 3] = Math.round(clamp(alpha[i], 0, 1) * 255)
    }
    ctx.putImageData(img, x0, y0)
  }

  // ---------- image-stamp resolution (Task 7-A) ----------

  /**
   * Resolve the stamp to paint with: the brush option `stampId` wins when
   * it names an installed preset, else the ACTIVE preset (brushPresets).
   * Read LIVE (cache lookup) so runtime-installed brushes work without
   * remounts. Returns null when the procedural round brush should paint.
   * GIMP spacing (percent of stamp size) comes from the preset record.
   */
  function resolveStamp(opts: Record<string, any>): { canvas: HTMLCanvasElement; spacing: number } | null {
    if (kind !== 'brush') return null // pencil keeps hard procedural dabs
    try {
      const optionId = typeof opts.stampId === 'string' && opts.stampId ? opts.stampId : null
      const wanted = optionId ?? getActiveId()
      if (!wanted) return null
      const preset = getById(wanted)
      const canvas = getCachedStampCanvas(wanted)
      if (!preset || !canvas) return null // not decoded yet → procedural fallback for this stroke
      return { canvas, spacing: preset.spacing ?? 12 }
    } catch {
      return null
    }
  }

  // ---------- core dab (symmetry + scatter + fade + pressure + dynamics) ----------

  /**
   * Stamp one dab at (x, y): expand through the symmetry group, scatter each
   * mirrored position independently, then draw with the effective flow
   * (flow · fade · pressure · airbrush · dynamics) and the dynamics-scaled
   * radius, tip angle and jittered color.
   */
  function stampDab(x: number, y: number, p: PointerInfo | null, flowScale = 1) {
    const doc = engine.activeDoc
    if (!doc || !st.active || !doc._stroke) return
    const opts = getOptions(toolId)
    const settings = brushSettingsFrom(opts)

    // ---- travel-direction EMA (wrap-safe vector average, updated per dab) ----
    if (st.lastDab) {
      const ddx = x - st.lastDab.x, ddy = y - st.lastDab.y
      const dd = Math.hypot(ddx, ddy)
      if (dd > 0.5) {
        st.dirX = ema(st.dirX, ddx / dd, DIR_EMA)
        st.dirY = ema(st.dirY, ddy / dd, DIR_EMA)
        st.hasDir = true
      }
    }
    if (st.lastDab) { st.lastDab.x = x; st.lastDab.y = y }
    else st.lastDab = { x, y }

    // ---- fade: effective flow multiplier over traveled stroke length ----
    const fade = clamp(opts.fade ?? 0, 0, 600)
    const fadeMul = fade > 0 ? Math.max(0, 1 - st.traveled / fade) : 1
    if (fadeMul <= 0) return // stroke fully faded out

    const penPressure = p && p.pointerType === 'pen'
      ? clamp(p.pressure, 0, 1)
      : 1

    // Photoshop separates stroke opacity from per-dab flow. We approximate
    // opacity dynamics in the stroke buffer while the fixed stroke opacity
    // remains handled by engine.beginStroke().
    let flowEff = (settings.flow / 100) * fadeMul * flowScale
    if (p?.pointerType === 'pen' && opts.pressureFlow !== false) {
      flowEff *= 0.3 + 0.7 * penPressure
    }
    if (p?.pointerType === 'pen' && opts.pressureOpacity === true) {
      flowEff *= 0.15 + 0.85 * penPressure
    }

    const flowJitter = clamp(Number(opts.flowJitter ?? 0), 0, 100) / 100
    if (flowJitter > 0) flowEff *= 1 - Math.random() * flowJitter
    const opacityJitter = clamp(Number(opts.opacityJitter ?? 0), 0, 100) / 100
    if (opacityJitter > 0) flowEff *= 1 - Math.random() * opacityJitter

    // ---- velocity → opacity dynamics: fast strokes go lighter ----
    if (opts.dynamics === 'velocity-opacity') {
      flowEff *= 1 - 0.6 * clamp(st.speed / 2, 0, 1)
    }

    // Transfer (Task 20-2): flow ramp-in from the stroke start
    const flow = clamp(flowEff * transferRampIn(st, opts), 0, 1)
    if (flow <= 0) return

    // ---- size dynamics: pressure, jitter and legacy velocity controls ----
    let radius = settings.size / 2
    if (opts.dynamics === 'velocity') {
      const k = clamp(1 - st.speed / (settings.size * 10), 0.35, 1)
      radius *= k
    }
    if ((opts.dynamics === 'pressure' || opts.pressureSize === true) && p?.pointerType === 'pen') {
      const minDiameter = clamp(Number(opts.minDiameter ?? 25), 1, 100) / 100
      radius *= minDiameter + (1 - minDiameter) * penPressure
    }
    const sizeJitter = clamp(Number(opts.sizeJitter ?? 0), 0, 100) / 100
    if (sizeJitter > 0) {
      const minDiameter = clamp(Number(opts.minDiameter ?? 25), 1, 100) / 100
      radius *= Math.max(minDiameter, 1 - Math.random() * sizeJitter)
    }

    // ---- per-dab color: color dynamics, jittered palette or the fg color ----
    const baseColor = kind === 'pencil' ? (st.strokeColor ?? getFgColor()) : getFgColor()
    const dynamicsColor = kind === 'brush' ? colorDynamics(baseColor, opts) : null
    const color = (kind === 'brush' && !st.stamp && st.palette && st.palette.length > 0)
      ? st.palette[Math.floor(Math.random() * st.palette.length)]
      : dynamicsColor ?? baseColor

    const tip = kind === 'brush' && !st.stamp ? getTip(st.tipId) : undefined
    let tipAngle = tip?.rotatable ? dabAngle(opts, p) : 0
    if (tip?.rotatable) {
      const angleJitter = clamp(Number(opts.angleJitter ?? 0), 0, 100) / 100
      if (angleJitter > 0) tipAngle += (Math.random() * 2 - 1) * 180 * angleJitter
    }

    let roundness = clamp(opts.roundness ?? 100, 10, 100)
    if (kind === 'brush' && p?.pointerType === 'pen' && opts.tiltRoundness === true) {
      const tilt = clamp(Math.hypot(p.tiltX, p.tiltY) / 90, 0, 1)
      roundness = clamp(roundness * (1 - tilt * 0.72), 10, 100)
    }
    const roundnessJitter = clamp(Number(opts.roundnessJitter ?? 0), 0, 100) / 100
    if (roundnessJitter > 0) {
      const minRoundness = clamp(Number(opts.minRoundness ?? 25), 1, 100)
      roundness = Math.max(minRoundness, roundness * (1 - Math.random() * roundnessJitter))
    }

    const rawDrawFn: (ctx: CanvasRenderingContext2D, dx: number, dy: number) => void = kind === 'pencil'
      ? (ctx, dx, dy) => pencilDab(ctx, dx, dy, radius, color)
      : st.stamp
        ? (() => {
            const stampCv = st.stamp!.canvas
            const scale = (radius * 2) / Math.max(stampCv.width, stampCv.height)
            const dw = Math.max(1, stampCv.width * scale)
            const dh = Math.max(1, stampCv.height * scale)
            return (ctx: CanvasRenderingContext2D, dx: number, dy: number) => {
              ctx.drawImage(stampCv, dx - dw / 2, dy - dh / 2, dw, dh)
            }
          })()
        : tip
          ? (ctx, dx, dy) => tip.drawDab(ctx, dx, dy, {
              size: radius * 2,
              hardness: settings.hardness,
              angle: tipAngle,
              roundness,
              color,
              rand: Math.random,
            })
          : (ctx, dx, dy) => softDab(ctx, dx, dy, radius, settings.hardness, color)

    // Conservative radius multiplier covers tips whose painted hull extends
    // outside the nominal brush circle. Texture/Dual Brush decorate only the
    // Brush family; Pencil remains exact hard-pixel output.
    const extent = tip ? tipExtentMul(st.tipId) : 1
    let drawFn = kind === 'brush'
      ? decorateBrushDab(rawDrawFn, opts, radius, extent, tipAngle, settings.hardness)
      : rawDrawFn
    // Build-up (Task 20-4): additive compositing, so overlapping dabs
    // within one stroke accumulate opacity toward full (watercolor build-up).
    if (opts.buildUp === true) {
      const inner = drawFn
      drawFn = (ctx: CanvasRenderingContext2D, dx: number, dy: number) => {
        ctx.globalCompositeOperation = 'lighter'
        inner(ctx, dx, dy)
      }
    }

    // ---- symmetry expansion (positions may land off-canvas; dabs just clip) ----
    const pts = st.symmetryPoints
    const pointCount = symmetricPointsInto(x, y, symmetryConfig(opts, doc.width, doc.height), pts)

    // ---- Photoshop-style scattering + count ----
    const scatterR = (clamp(opts.scatter ?? 0, 0, 300) / 100) * (settings.size / 2)
    const baseCount = clamp(Math.round(Number(opts.count ?? 1)), 1, 16)
    const countJitter = clamp(Number(opts.countJitter ?? 0), 0, 100) / 100
    const count = clamp(
      Math.round(baseCount * (1 - Math.random() * countJitter)),
      1,
      16,
    )

    for (let pointIndex = 0; pointIndex < pointCount; pointIndex++) {
      const pt = pts[pointIndex]
      for (let n = 0; n < count; n++) {
        let px = pt.x, py = pt.y
        if (scatterR > 0.5) {
          if (opts.scatterBothAxes === false && st.hasDir) {
            const across = (Math.random() * 2 - 1) * scatterR
            px += -st.dirY * across
            py += st.dirX * across
          } else {
            const sr = scatterR * Math.sqrt(Math.random())
            const a = Math.PI * 2 * Math.random()
            px += Math.cos(a) * sr
            py += Math.sin(a) * sr
          }
        }
        engine.dab(px, py, drawFn, flow, Math.max(4, radius * extent), true)
      }
    }
  }

  // ---------- airbrush ----------

  function stopAirbrush() {
    if (st.airbrushTimer !== null) {
      clearInterval(st.airbrushTimer)
      st.airbrushTimer = null
    }
  }

  function startAirbrush() {
    stopAirbrush() // guard against double timers
    st.airbrushTimer = setInterval(() => {
      if (!st.active || !st.airbrushPos) { stopAirbrush(); return }
      stampDab(st.airbrushPos.x, st.airbrushPos.y, st.lastP, AIRBRUSH_FLOW_FACTOR)
      engine.requestRender()
    }, AIRBRUSH_INTERVAL_MS)
  }

  // ---------- tool ----------

  const tool: Tool = {
    id: kind,
    requiresLayer: true,

    onActivate() {
      // warm the active image-stamp (async decode) so the first stroke paints with it
      const id = getActiveId()
      if (id) void warmPreset(id)
    },

    onPointerDown(p: PointerInfo) {
      if (p.button !== 0) return
      const doc = engine.activeDoc
      const layer = engine.activeLayer
      if (!doc || !layer) return

      // Photoshop-style temporary Eyedropper while Alt/Option is held.
      if (p.alt) {
        const hex = engine.sampleColor(p.docX, p.docY, 'composite', 0)
        if (hex) useEditorStore.getState().setFgColor(hex)
        engine.pokeOverlay()
        return
      }

      const opts = getOptions(toolId)
      if (kind === 'pencil') {
        const fg = getFgColor()
        const sampled = opts.autoErase === true ? engine.sampleColor(p.docX, p.docY, 'layer', 0) : null
        st.strokeColor = sampled && sampled.toLowerCase() === fg.toLowerCase() ? getBgColor() : fg
      } else {
        st.strokeColor = null
      }
      engine.beginStroke(layer.id, { opacity: opts.opacity ?? 100, blendMode: opts.blendMode ?? 'normal' })
      st.active = true
      // image stamp resolved LIVE at stroke start (Task 7-A); held for the whole stroke
      st.stamp = resolveStamp(opts)
      // procedural tip resolved at stroke start (Task 1-A)
      st.tipId = tipFor(opts)
      // color jitter palette (procedural tips only — stamps are images)
      st.palette = kind === 'brush' && !st.stamp && clamp(opts.jitter ?? 0, 0, 100) > 0
        ? jitterPalette(getFgColor(), opts.jitter ?? 0)
        : null
      st.filtered = { x: p.docX, y: p.docY } // reset the lazy-brush filter
      st.last = { x: p.docX, y: p.docY }
      if (st.prevRaw) { st.prevRaw.x = p.docX; st.prevRaw.y = p.docY }
      else st.prevRaw = { x: p.docX, y: p.docY }
      st.traveled = 0
      st.speed = 0
      st.lastT = performance.now()
      st.lastP = p
      st.lastDab = null
      st.dirX = 1
      st.dirY = 0
      st.hasDir = false
      if (st.airbrushPos) { st.airbrushPos.x = p.docX; st.airbrushPos.y = p.docY }
      else st.airbrushPos = { x: p.docX, y: p.docY }
      // Pulled-string: the paint point starts at first contact.
      st.pullPos = { x: p.docX, y: p.docY }

      const canConnect = p.shift && connectFrom && connectDocId === doc.id && connectLayerId === layer.id
      if (canConnect && connectFrom) {
        const spacing = strokeSpacing(opts, st.stamp)
        st.last = { ...connectFrom }
        st.filtered = { x: p.docX, y: p.docY }
        st.prevRaw = { ...connectFrom }
        const walked = walkDabsEach(connectFrom.x, connectFrom.y, p.docX, p.docY, spacing, (x, y) => stampDab(x, y, p))
        if (!walked.count || Math.hypot(walked.lastX - p.docX, walked.lastY - p.docY) > .25) stampDab(p.docX, p.docY, p)
        st.last = { x: p.docX, y: p.docY }
      } else {
        stampDab(p.docX, p.docY, p)
      }
      // All interpolated/symmetric dabs above share one render invalidation.
      engine.requestRender()
      if (opts.airbrush === true) startAirbrush()
    },

    onPointerMove(p: PointerInfo) {
      if (!st.active || !st.last || !st.filtered) return
      const opts = getOptions(toolId)
      const now = performance.now()

      // ---- smoothed pointer speed (px/ms, EMA to avoid jitter) ----
      const dt = now - st.lastT
      if (dt > 0.5 && st.prevRaw) {
        const inst = Math.hypot(p.docX - st.prevRaw.x, p.docY - st.prevRaw.y) / Math.max(1, dt)
        st.speed = ema(st.speed, inst, SPEED_EMA)
        st.lastT = now
      }
      if (st.prevRaw) { st.prevRaw.x = p.docX; st.prevRaw.y = p.docY }
      else st.prevRaw = { x: p.docX, y: p.docY }

      const mode = typeof opts.smoothingMode === 'string' ? opts.smoothingMode : 'lazy'
      if (mode === 'pulled-string') {
        // Pulled-string smoothing (Task 20-5): the paint point is the end of
        // a string the cursor pulls along; it only paints once the string is
        // taut, simplifying the stroke into smoother, corner-cutting segments.
        const target = { x: p.docX, y: p.docY }
        if (!st.pullPos) st.pullPos = { ...target }
        const maxSlack = 60
        const slack = (clamp(opts.smoothing ?? 0, 0, 90) / 100) * maxSlack
        const pdx = target.x - st.pullPos.x
        const pdy = target.y - st.pullPos.y
        const d = Math.hypot(pdx, pdy)
        st.filtered.x = target.x
        st.filtered.y = target.y
        if (st.airbrushPos) { st.airbrushPos.x = target.x; st.airbrushPos.y = target.y }
        else st.airbrushPos = { ...target }
        if (d > slack && d > 0.01) {
          const paintX = st.pullPos.x + pdx * (d - slack) / d
          const paintY = st.pullPos.y + pdy * (d - slack) / d
          const spacing = strokeSpacing(opts, st.stamp)
          const walked = walkDabsEach(st.pullPos.x, st.pullPos.y, paintX, paintY, spacing, (x, y) => stampDab(x, y, p))
          st.traveled += Math.hypot(paintX - st.pullPos.x, paintY - st.pullPos.y)
          st.pullPos.x = paintX
          st.pullPos.y = paintY
          st.last = { x: st.pullPos.x, y: st.pullPos.y }
          if (walked.count) engine.requestRender()
        }
        st.lastP = p
        return
      }
      // ---- lazy-brush smoothing: filtered cursor chases the raw pointer ----
      const follow = 1 - (clamp(opts.smoothing ?? 0, 0, 100) / 100) * 0.88
      st.filtered.x += (p.docX - st.filtered.x) * follow
      st.filtered.y += (p.docY - st.filtered.y) * follow
      if (st.airbrushPos) { st.airbrushPos.x = st.filtered.x; st.airbrushPos.y = st.filtered.y }
      else st.airbrushPos = { x: st.filtered.x, y: st.filtered.y }

      // ---- dabs along the filtered path (min step still honored) ----
      const fx = st.filtered.x, fy = st.filtered.y
      const spacing = strokeSpacing(opts, st.stamp)
      const dist = Math.hypot(fx - st.last.x, fy - st.last.y)
      if (dist > 0.01) st.traveled += dist
      if (dist > 0.01) {
        const dabs = walkDabsEach(st.last.x, st.last.y, fx, fy, spacing, (x, y) => stampDab(x, y, p))
        // One composite refresh per pointer event, not one per generated dab.
        if (dist >= spacing) { st.last.x = fx; st.last.y = fy }
        if (dabs.count) engine.requestRender()
      }
      st.lastP = p
    },

    onPointerUp() {
      if (!st.active) return
      stopAirbrush()
      const docId = engine.activeDoc?.id ?? null
      const layerId = engine.activeLayer?.id ?? null
      const opts = getOptions(toolId)
      const endpoint = st.filtered ?? st.last
      if (endpoint && docId && layerId) {
        connectFrom = { ...endpoint }
        connectDocId = docId
        connectLayerId = layerId
      }
      // Pulled string: paint the remaining slack up to the release point.
      if (opts.smoothingMode === 'pulled-string' && st.pullPos && endpoint) {
        const spacing = strokeSpacing(opts, st.stamp)
        const walked = walkDabsEach(st.pullPos.x, st.pullPos.y, endpoint.x, endpoint.y, spacing, (x, y) => stampDab(x, y, null))
        st.traveled += Math.hypot(endpoint.x - st.pullPos.x, endpoint.y - st.pullPos.y)
        if (walked.count) engine.requestRender()
      }
      st.pullPos = null
      // Transfer ramp-out / Wet Edges post-stroke pass over the stroke buffer.
      finalizeStroke(engine.activeDoc!, opts, endpoint)
      st.active = false
      st.last = null
      st.filtered = null
      st.prevRaw = null
      st.lastP = null
      st.airbrushPos = null
      st.stamp = null
      st.tipId = 'round-soft'
      st.palette = null
      st.lastDab = null
      st.hasDir = false
      st.strokeColor = null
      engine.endStroke(kind === 'pencil' ? 'Pencil Stroke' : 'Brush Stroke')
    },

    onDeactivate() {
      // tool switched mid-stroke: stop the airbrush and commit cleanly
      stopAirbrush()
      const opts = getOptions(toolId)
      const endpoint = st.filtered ?? st.last
      connectFrom = null
      connectDocId = null
      connectLayerId = null
      if (st.active) {
        // Pulled string: paint the remaining slack up to the release point.
        if (opts.smoothingMode === 'pulled-string' && st.pullPos && endpoint) {
          const spacing = strokeSpacing(opts, st.stamp)
          const walked = walkDabsEach(st.pullPos.x, st.pullPos.y, endpoint.x, endpoint.y, spacing, (x, y) => stampDab(x, y, null))
          st.traveled += Math.hypot(endpoint.x - st.pullPos.x, endpoint.y - st.pullPos.y)
          if (walked.count) engine.requestRender()
        }
        st.pullPos = null
        finalizeStroke(engine.activeDoc!, opts, endpoint)
        st.active = false
        st.last = null
        st.filtered = null
        st.prevRaw = null
        st.lastP = null
        st.airbrushPos = null
        st.stamp = null
        st.tipId = 'round-soft'
        st.palette = null
        st.lastDab = null
        st.hasDir = false
        st.strokeColor = null
        engine.endStroke(kind === 'pencil' ? 'Pencil Stroke' : 'Brush Stroke')
      }
    },

    renderOverlay(ctx, view, w, h) {
      void w; void h
      const doc = engine.activeDoc
      if (!doc) return
      const opts = getOptions(toolId)
      if (!opts.symmetry || opts.symmetry === 'off') return
      drawSymmetryOverlay(ctx, view, symmetryConfig(opts, doc.width, doc.height))
    },

    renderCursor(ctx, view, w, h, mouse) {
      void w; void h
      const doc = engine.activeDoc
      const opts = getOptions(toolId)
      if (!mouse) return
      // shape-aware cursor for procedural brush tips; circle for pencil/image stamps
      if (kind === 'brush' && !st.stamp) {
        const tipId = getTip(typeof opts.tip === 'string' ? opts.tip : 'round-soft') ? opts.tip : 'round-soft'
        const angle = dabAngle(opts)
        drawTipCursor(ctx, mouse, opts.size ?? 40, view.zoom, tipId, angle, clamp(opts.roundness ?? 100, 10, 100))
      } else {
        drawBrushCursor(ctx, mouse, opts.size ?? 40, view.zoom)
      }
      // tiny amber dot at each symmetric cursor position (2N max — cheap)
      if (!doc || !opts.symmetry || opts.symmetry === 'off') return
      const docX = (mouse.x - view.panX) / view.zoom
      const docY = (mouse.y - view.panY) / view.zoom
      const pointCount = symmetricPointsInto(docX, docY, symmetryConfig(opts, doc.width, doc.height), st.symmetryPoints)
      ctx.save()
      for (let i = 0; i < pointCount; i++) {
        const pt = st.symmetryPoints[i]
        const sx = pt.x * view.zoom + view.panX
        const sy = pt.y * view.zoom + view.panY
        ctx.beginPath()
        ctx.arc(sx, sy, 3, 0, Math.PI * 2)
        ctx.fillStyle = 'rgba(232,163,61,0.95)'
        ctx.strokeStyle = 'rgba(0,0,0,0.6)'
        ctx.lineWidth = 1
        ctx.fill()
        ctx.stroke()
      }
      ctx.restore()
    },
  }
  return tool
}

export const brushTool: Tool = makeBrush('brush')
export const pencilTool: Tool = makeBrush('pencil')

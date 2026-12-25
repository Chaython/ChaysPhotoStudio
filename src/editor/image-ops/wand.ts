// ============================================================
// Perceptual Magic Wand / "Select by Color" engine.
//
// GIMP parity notes — GIMP 3.0 unified the legacy "Fuzzy Select" and
// "Select by Color" tools into one threshold tool. Its behaviour is:
//  · colour comparison is perceptual, not raw RGB. GIMP's colour tools
//    are built around CIEDE2000, so we use the same ΔE model instead of
//    the cheaper (and noticeably worse) CIE76 distance.
//  · "Edge detection" mirrors GIMP's None / Lasso / Detach policy:
//      none   – pure similarity, no edge barrier at all
//      lasso  – the boundary is allowed to run along an image edge and
//                feathers into the neighbouring colour (GIMP's default)
//      detach – strong edges become walls; the selection is cut off
//                sharply where it crosses them
//  · the seed averages a configurable disc (GIMP's "Sample average") and
//    the accepted region may follow gentle gradients ("Adaptive region")
//    without the chain-reaction leakage of a neighbour-only flood fill.
// ============================================================
import { clamp } from '../utils/canvas'
import { rgbToLab } from './color'

export type WandEdgeDetection = 'none' | 'lasso' | 'detach'
export type WandSelectionMode = 'contiguous' | 'global' | 'background'

interface WandLabCache {
  key: string
  width: number
  height: number
  /** Interleaved CIE Lab triples; populated lazily as pixels are visited. */
  values: Float32Array
  valid: Uint8Array
}

const MAX_WAND_LAB_CACHE_PIXELS = 4_000_000
let wandLabCache: WandLabCache | null = null
let wandLabCacheHits = 0
let wandLabCacheMisses = 0

/** Test/diagnostic hook. The cache itself is bounded to one source per worker. */
export function getWandLabCacheStats(): { hits: number; misses: number; cachedPixels: number } {
  return {
    hits: wandLabCacheHits,
    misses: wandLabCacheMisses,
    cachedPixels: wandLabCache?.valid.length ?? 0,
  }
}

/** Test hook; normal document edits rotate the analysisKey and replace this entry. */
export function resetWandLabCache(): void {
  wandLabCache = null
  wandLabCacheHits = 0
  wandLabCacheMisses = 0
}

function getWandLabCache(img: ImageData, key: string | undefined): WandLabCache | null {
  const pixels = img.width * img.height
  if (!key || pixels < 300_000 || pixels > MAX_WAND_LAB_CACHE_PIXELS) return null
  if (wandLabCache?.key === key && wandLabCache.width === img.width && wandLabCache.height === img.height) {
    wandLabCacheHits++
    return wandLabCache
  }
  wandLabCacheMisses++
  wandLabCache = {
    key,
    width: img.width,
    height: img.height,
    values: new Float32Array(pixels * 3),
    valid: new Uint8Array(pixels),
  }
  return wandLabCache
}

export interface PerceptualWandOptions {
  /** User-facing 0..100 perceptual tolerance. 0 = exact-ish, 100 = broad. */
  tolerance: number
  contiguous: boolean
  /** Region scope. Overrides the legacy boolean `contiguous` when present.
   *  `background` selects the clicked connected region plus matching regions
   *  fully enclosed inside the search bounds (the document, by default). */
  selectionMode?: WandSelectionMode
  diagonal?: boolean
  antiAlias?: boolean
  /** 0=point, 1=3x3, 2=5x5, 3=7x7 */
  sampleRadius?: number
  /** How the sampled neighbourhood becomes its representative colour. */
  sampleMethod?: 'mean' | 'median' | 'weighted'
  /** Add a 3x3 Sobel gradient barrier to the local edge-crossing test. */
  edgeSnap?: boolean
  /** Keep confidently matching boundary pixels instead of cutting them off. */
  preserveThinFeatures?: boolean
  /** Edge crossing resistance, 0..100. */
  edgeAware?: number
  /** Blend seed color with running accepted-region mean. */
  adaptive?: boolean
  /** Disable adaptive drift and keep every match anchored to the original sample. */
  lockReference?: boolean
  /** Include alpha in similarity scoring. */
  matchAlpha?: boolean
  /** Pixel-art mode: compare raw channel values and produce hard edges. */
  exactPixels?: boolean
  /** GIMP's edge-detection policy. Defaults to "lasso". */
  edgeDetection?: WandEdgeDetection
  /** Optional search bounds, in image coordinates. */
  bounds?: { x: number; y: number; w: number; h: number }
  /** Extra seeds (document pixels) — the seed model averages all of them.
   *  Used by the Foreground Select tool, which strokes several marks. */
  seeds?: { x: number; y: number }[]
  /** Magic Wand multi-click samples; each sample contributes its own region. */
  samplePoints?: { x: number; y: number }[]
  /** Sample colours to remove from the combined selection. */
  excludeSamples?: { x: number; y: number }[]
  /** Independent perceptual thresholds, 0..100. */
  colorTolerance?: number
  luminanceTolerance?: number
  /** Adapt matching to robust local compression/noise variation. */
  noiseAware?: boolean
  /** Stop after this many accepted pixels to limit accidental floods. */
  maxRegionPixels?: number
  /** Stable caller revision key; allows workers to reuse lazily cached Lab pixels. */
  analysisKey?: string
}

interface SeedModel { L: number; a: number; b: number; alpha: number }

/** CIEDE2000 colour difference (kL = kC = kH = 1).
 *
 *  This is the same ΔE model GIMP's colour tools are built around. Compared
 *  with CIE76 it corrects for the non-uniformity of the Lab space: blues and
 *  near-neutrals get the smaller distance they deserve, while saturated reds
 *  and greens are no longer over- or under-penalised. For a selection tool
 *  that means far fewer "leaks" across a skin/sky boundary and far fewer
 *  holes inside a flat gradient. */
export function deltaE2000(
  L1: number, a1: number, b1: number,
  L2: number, a2: number, b2: number,
): number {
  const C1 = Math.sqrt(a1 * a1 + b1 * b1)
  const C2 = Math.sqrt(a2 * a2 + b2 * b2)
  const Cbar = (C1 + C2) * 0.5
  const Cbar7 = Math.pow(Cbar, 7)
  const G = 0.5 * (1 - Math.sqrt(Cbar7 / (Cbar7 + 6103515625)))
  const ap1 = (1 + G) * a1
  const ap2 = (1 + G) * a2
  const Cp1 = Math.sqrt(ap1 * ap1 + b1 * b1)
  const Cp2 = Math.sqrt(ap2 * ap2 + b2 * b2)
  const hp1 = Cp1 === 0 ? 0 : (Math.atan2(b1, ap1) * 180 / Math.PI + 360) % 360
  const hp2 = Cp2 === 0 ? 0 : (Math.atan2(b2, ap2) * 180 / Math.PI + 360) % 360

  const dL = L2 - L1
  const dC = Cp2 - Cp1
  let dh = 0
  if (Cp1 !== 0 && Cp2 !== 0) {
    dh = hp2 - hp1
    if (dh > 180) dh -= 360
    else if (dh < -180) dh += 360
  }
  const dH = 2 * Math.sqrt(Cp1 * Cp2) * Math.sin((dh * Math.PI / 180) / 2)

  const Lbar = (L1 + L2) * 0.5
  const Cbarp = (Cp1 + Cp2) * 0.5
  let hbarp: number
  if (Cp1 === 0 || Cp2 === 0) {
    hbarp = hp1 + hp2
  } else {
    hbarp = hp1 + hp2
    if (Math.abs(hp1 - hp2) > 180) {
      if (hp1 + hp2 < 360) hbarp += 360
      else hbarp -= 360
    }
  }
  hbarp /= 2

  const rad = Math.PI / 180
  const T = 1
    - 0.17 * Math.cos((hbarp - 30) * rad)
    + 0.24 * Math.cos(2 * hbarp * rad)
    + 0.32 * Math.cos((3 * hbarp + 6) * rad)
    - 0.20 * Math.cos((4 * hbarp - 63) * rad)
  const dTheta = 30 * Math.exp(-Math.pow((hbarp - 275) / 25, 2))
  const Rc = 2 * Math.sqrt(Math.pow(Cbarp, 7) / (Math.pow(Cbarp, 7) + 6103515625))
  const Sl = 1 + (0.015 * Math.pow(Lbar - 50, 2)) / Math.sqrt(20 + Math.pow(Lbar - 50, 2))
  const Sc = 1 + 0.045 * Cbarp
  const Sh = 1 + 0.015 * Cbarp * T
  const Rt = -Math.sin(2 * dTheta * rad) * Rc

  const dl = dL / Sl
  const dc = dC / Sc
  const dhh = dH / Sh
  return Math.sqrt(dl * dl + dc * dc + dhh * dhh + Rt * dc * dhh)
}

/** Reduce the seed neighbourhood to a representative Lab + alpha model. */
function sampledSeed(
  img: ImageData, sx: number, sy: number, radius: number,
  method: 'mean' | 'median' | 'weighted' = 'mean',
): SeedModel {
  const { width: w, height: h, data } = img
  const lab = [0, 0, 0]
  const samples: SeedModel[] = []
  let L = 0, a = 0, b = 0, alpha = 0, labWeight = 0, alphaWeight = 0
  const r = clamp(Math.round(radius), 0, 3)
  // A fully transparent click is a semantic transparency sample, not a request
  // to average the hidden matte RGB or opaque neighbours into the seed. Keep
  // the clicked pixel's alpha class so the default 3x3 sample cannot turn a
  // transparent seed into an opaque one at a cut-out boundary.
  const centreIndex = (sy * w + sx) * 4
  if (data[centreIndex + 3] < 8) {
    rgbToLab(data[centreIndex], data[centreIndex + 1], data[centreIndex + 2], lab)
    return { L: lab[0], a: lab[1], b: lab[2], alpha: data[centreIndex + 3] }
  }
  const sigma = Math.max(0.35, r * 0.35)
  for (let yy = Math.max(0, sy - r); yy <= Math.min(h - 1, sy + r); yy++) {
    for (let xx = Math.max(0, sx - r); xx <= Math.min(w - 1, sx + r); xx++) {
      const i = (yy * w + xx) * 4
      // Pixels below the visibility threshold have no meaningful colour:
      // even a tiny floor weight lets arbitrary hidden matte RGB contaminate
      // the representative colour of an opaque seed. Keep alpha in its own
      // average, but only visible samples may contribute Lab values.
      const visible = data[i + 3] >= 8
      if (method === 'median') {
        if (visible) {
          rgbToLab(data[i], data[i + 1], data[i + 2], lab)
          samples.push({ L: lab[0], a: lab[1], b: lab[2], alpha: data[i + 3] })
        }
        continue
      }
      const dx = xx - sx, dy = yy - sy
      const radialWeight = method === 'weighted'
        ? Math.exp(-(dx * dx + dy * dy) / (2 * sigma * sigma))
        : 1
      if (visible) {
        rgbToLab(data[i], data[i + 1], data[i + 2], lab)
        const weight = (data[i + 3] / 255) * radialWeight
        L += lab[0] * weight
        a += lab[1] * weight
        b += lab[2] * weight
        labWeight += weight
      }
      alpha += data[i + 3] * radialWeight
      alphaWeight += radialWeight
    }
  }
  if (method === 'median') {
    if (samples.length) {
      const middle = (values: number[]) => {
        values.sort((a, b) => a - b)
        return values[Math.floor(values.length / 2)]
      }
      return {
        L: middle(samples.map(s => s.L)),
        a: middle(samples.map(s => s.a)),
        b: middle(samples.map(s => s.b)),
        alpha: middle(samples.map(s => s.alpha)),
      }
    }
    // An entirely transparent sample disc still needs a deterministic model.
    const i = (sy * w + sx) * 4
    rgbToLab(data[i], data[i + 1], data[i + 2], lab)
    return { L: lab[0], a: lab[1], b: lab[2], alpha: data[i + 3] }
  }
  // Any visible sample contributes a strictly positive alpha weight. Do
  // not clamp that denominator: doing so darkens low-opacity but visible
  // samples and makes their colour depend on opacity rather than RGB.
  const colourDenominator = labWeight > 0 ? labWeight : 1
  return {
    L: L / colourDenominator,
    a: a / colourDenominator,
    b: b / colourDenominator,
    // A visible clicked pixel whose small sample disc mostly contains
    // transparent padding must not average below the visibility threshold:
    // that would flip the seed into the transparency class and exclude the
    // clicked pixel itself.
    alpha: Math.max(8, alpha / Math.max(1, alphaWeight)),
  }
}

/**
 * Estimate useful starting thresholds from the clicked neighbourhood.
 * The 60th percentile ignores isolated JPEG blocks while still responding
 * to a real local tonal or chroma transition. The result is a suggestion,
 * never silently applied by the matching engine.
 */
export function suggestPerceptualWandTolerances(
  img: ImageData, sx: number, sy: number, radius = 2,
): { colorTolerance: number; luminanceTolerance: number; confidence: 'low' | 'medium' | 'high' } {
  const { width, height, data } = img
  if (!width || !height) return { colorTolerance: 24, luminanceTolerance: 24, confidence: 'low' }
  const x = clamp(Math.round(sx), 0, width - 1)
  const y = clamp(Math.round(sy), 0, height - 1)
  const i = (y * width + x) * 4
  // A transparent click has no visible colour to compare against; hidden
  // matte RGB would otherwise fabricate confident broad tolerances.
  if (data[i + 3] < 8) return { colorTolerance: 2, luminanceTolerance: 2, confidence: 'low' }
  const centre = [0, 0, 0]
  rgbToLab(data[i], data[i + 1], data[i + 2], centre)
  const chroma: number[] = []
  const luma: number[] = []
  const r = clamp(Math.round(radius), 1, 4)
  for (let yy = Math.max(0, y - r); yy <= Math.min(height - 1, y + r); yy++) {
    for (let xx = Math.max(0, x - r); xx <= Math.min(width - 1, x + r); xx++) {
      if (xx === x && yy === y) continue
      const pi = (yy * width + xx) * 4
      if (data[pi + 3] < 8) continue
      const lab = [0, 0, 0]
      rgbToLab(data[pi], data[pi + 1], data[pi + 2], lab)
      luma.push(Math.abs(lab[0] - centre[0]))
      chroma.push(deltaE2000(centre[0], lab[1], lab[2], centre[0], centre[1], centre[2]))
    }
  }
  const percentile60 = (values: number[]) => {
    if (!values.length) return 0
    values.sort((a, b) => a - b)
    return values[Math.floor((values.length - 1) * 0.60)]
  }
  const toTolerance = (delta: number) => clamp(Math.round((delta * 1.35 - 0.8) / 0.38), 2, 100)
  return {
    colorTolerance: toTolerance(percentile60(chroma)),
    luminanceTolerance: toTolerance(percentile60(luma)),
    confidence: chroma.length >= 12 ? 'high' : chroma.length >= 4 ? 'medium' : 'low',
  }
}

/** Robust local noise allowance based on the median ΔE from the clicked pixel.
 *  A median ignores isolated outliers and block edges when most of the sample
 *  neighbourhood belongs to the same surface. */
function sampleNoiseAllowance(img: ImageData, sx: number, sy: number, radius: number): number {
  if (radius <= 0) return 0
  const { width, height, data } = img
  const index = (sy * width + sx) * 4
  const centre = [0, 0, 0]
  rgbToLab(data[index], data[index + 1], data[index + 2], centre)
  const distances: number[] = []
  for (let y = Math.max(0, sy - radius); y <= Math.min(height - 1, sy + radius); y++) {
    for (let x = Math.max(0, sx - radius); x <= Math.min(width - 1, sx + radius); x++) {
      const i = (y * width + x) * 4
      if (data[i + 3] < 8) continue
      const lab = [0, 0, 0]
      rgbToLab(data[i], data[i + 1], data[i + 2], lab)
      distances.push(deltaE2000(lab[0], lab[1], lab[2], centre[0], centre[1], centre[2]))
    }
  }
  if (distances.length < 3) return 0
  distances.sort((a, b) => a - b)
  return clamp(distances[Math.floor(distances.length / 2)] * 1.25, 0, 3.5)
}

/** Local luminance/chroma jump used as an edge barrier.
 *
 *  The metric works in YCbCr rather than raw RGB: chroma differences carry
 *  most of the perceptual weight of an edge, and computing them costs a
 *  fraction of a second Lab conversion per neighbour. */
function neighborEdgePenalty(data: Uint8ClampedArray, p: number, q: number): number {
  const pi = p * 4, qi = q * 4
  // RGB under zero alpha is undefined matte data, not a visible edge. Compare
  // premultiplied channels so invisible colour changes cannot split a
  // transparency selection, while partially transparent edges remain visible
  // in proportion to their coverage.
  const alpha1 = data[pi + 3] / 255
  const alpha2 = data[qi + 3] / 255
  const r1 = data[pi] * alpha1, g1 = data[pi + 1] * alpha1, b1 = data[pi + 2] * alpha1
  const r2 = data[qi] * alpha2, g2 = data[qi + 1] * alpha2, b2 = data[qi + 2] * alpha2
  const y1 = 0.299 * r1 + 0.587 * g1 + 0.114 * b1
  const y2 = 0.299 * r2 + 0.587 * g2 + 0.114 * b2
  const cb1 = -0.168736 * r1 - 0.331264 * g1 + 0.5 * b1
  const cb2 = -0.168736 * r2 - 0.331264 * g2 + 0.5 * b2
  const cr1 = 0.5 * r1 - 0.418688 * g1 - 0.081312 * b1
  const cr2 = 0.5 * r2 - 0.418688 * g2 - 0.081312 * b2
  const dChroma = Math.hypot(cb1 - cb2, cr1 - cr2)
  const dLuma = Math.abs(y1 - y2)
  const da = Math.abs(data[pi + 3] - data[qi + 3]) / 2.55
  // ~0..170 — chroma dominates, luma carries the luminance edges.
  return dChroma * 0.75 + dLuma * 0.42 + da
}


/**
 * Project Sobel luminance/chroma gradients at a candidate pixel onto the
 * travel direction. Signed directional components cancel when the path runs
 * along an edge tangent, so a diagonal feature does not block travel along
 * itself. Axis-aligned travel keeps the same axis-only projection as before.
 */
function sobelEdgeAt(
  data: Uint8ClampedArray, width: number, height: number,
  x: number, y: number, dx: number, dy: number,
): number {
  let gxY = 0, gyY = 0
  let gxCb = 0, gyCb = 0, gxCr = 0, gyCr = 0
  for (let ky = -1; ky <= 1; ky++) {
    const py = clamp(y + ky, 0, height - 1)
    for (let kx = -1; kx <= 1; kx++) {
      const px = clamp(x + kx, 0, width - 1)
      const i = (py * width + px) * 4
      // Ignore hidden matte RGB in transparent pixels here too; the pairwise
      // edge metric uses the same premultiplied-colour convention.
      const alpha = data[i + 3] / 255
      const r = data[i] * alpha, g = data[i + 1] * alpha, b = data[i + 2] * alpha
      const yy = 0.299 * r + 0.587 * g + 0.114 * b
      const cb = -0.168736 * r - 0.331264 * g + 0.5 * b
      const cr = 0.5 * r - 0.418688 * g - 0.081312 * b
      const wx = kx * (ky === 0 ? 2 : 1)
      const wy = ky * (kx === 0 ? 2 : 1)
      gxY += yy * wx; gyY += yy * wy
      gxCb += cb * wx; gyCb += cb * wy
      gxCr += cr * wx; gyCr += cr * wy
    }
  }
  const luma = Math.abs(gxY * dx + gyY * dy) / 4
  const chroma = Math.hypot(gxCb * dx + gyCb * dy, gxCr * dx + gyCr * dy) / 4
  return luma * 0.42 + chroma * 0.75
}

/** Anti-aliased transition between "inside" and "outside".
 *
 *  `band` widens the transition where the image is flat and keeps it tight
 *  where a real edge runs, which is what gives GIMP its crisp boundaries on
 *  hard-edged artwork while still feathering photographic subjects. */
function maskSoftness(score: number, threshold: number, antiAlias: boolean, band = 1): number {
  if (score <= threshold) return 255
  if (!antiAlias || threshold <= 0) return 0
  const softEnd = threshold + Math.max(2.5, threshold * 0.30) * band
  if (score >= softEnd) return 0
  const t = 1 - (score - threshold) / (softEnd - threshold)
  // smoothstep for stable, non-banded edges
  const s = t * t * (3 - 2 * t)
  return Math.max(1, Math.round(s * 254))
}

/**
 * High quality Magic Wand / Select-by-Color mask.
 *
 * The tolerance mapping intentionally does not expose raw ΔE. A tolerance of
 * 32 (the historic default) maps to roughly ΔE 13 — just above a "just
 * noticeable difference" — while 100 becomes a deliberately broad ~39.
 * This keeps existing user muscle-memory while making hue/luminance
 * consistency dramatically better than the old CIE76 comparison.
 */
export function perceptualWandMask(
  img: ImageData,
  sx: number,
  sy: number,
  options: PerceptualWandOptions,
): Uint8ClampedArray {
  const { width: w, height: h, data } = img
  const out = new Uint8ClampedArray(w * h)
  if (!w || !h) return out

  const x0 = clamp(Math.round(sx), 0, w - 1)
  const y0 = clamp(Math.round(sy), 0, h - 1)
  const b = options.bounds
  const bx = b ? clamp(Math.floor(b.x), 0, w) : 0
  const by = b ? clamp(Math.floor(b.y), 0, h) : 0
  const ex = b ? clamp(Math.ceil(b.x + b.w), 0, w) : w
  const ey = b ? clamp(Math.ceil(b.y + b.h), 0, h) : h
  if (x0 < bx || x0 >= ex || y0 < by || y0 >= ey || ex <= bx || ey <= by) return out

  // Multi-click Magic Wand samples are independent regions, not an averaged
  // colour. Shift-click can therefore add red and blue without sampling purple.
  const samplePoints = options.samplePoints
  const excludeSamples = options.excludeSamples
  if ((samplePoints?.length ?? 0) > 1 || (excludeSamples?.length ?? 0) > 0) {
    const merged = new Uint8ClampedArray(w * h)
    const points = (samplePoints?.length ? samplePoints : [{ x: x0, y: y0 }]).slice(0, 8)
    const regionLimit = Math.max(1, Math.min(w * h, Math.floor(options.maxRegionPixels ?? (w * h))))

    // A sample's own clicked pixel is always a full-strength match to its
    // seed model. Reserve these coordinates directly instead of computing
    // every full mask once just to inspect its seed; this keeps the shared-cap
    // fix from doubling the expensive flood-fill work.
    const reservedSeeds: number[] = []
    const reservedSet = new Set<number>()
    const bounds = options.bounds
    for (const point of points) {
      const sx = clamp(Math.round(point.x), 0, w - 1)
      const sy = clamp(Math.round(point.y), 0, h - 1)
      if (bounds) {
        const bx = clamp(Math.floor(bounds.x), 0, w)
        const by = clamp(Math.floor(bounds.y), 0, h)
        const ex = clamp(Math.ceil(bounds.x + bounds.w), 0, w)
        const ey = clamp(Math.ceil(bounds.y + bounds.h), 0, h)
        if (ex <= bx || ey <= by || sx < bx || sx >= ex || sy < by || sy >= ey) continue
      }
      const seedIndex = sy * w + sx
      if (!reservedSet.has(seedIndex) && reservedSeeds.length < regionLimit) {
        reservedSet.add(seedIndex)
        reservedSeeds.push(seedIndex)
      }
    }

    const mergedCount = reservedSeeds.length
    for (const seedIndex of reservedSeeds) merged[seedIndex] = 255

    let selectedCount = mergedCount
    for (const point of points) {
      const part = perceptualWandMask(img, point.x, point.y, {
        ...options, samplePoints: undefined, excludeSamples: undefined, seeds: undefined,
      })
      for (let i = 0; i < merged.length; i++) {
        if (part[i] <= merged[i]) continue
        const wasSelected = merged[i] >= 128
        if (part[i] >= 128 && !wasSelected) {
          if (selectedCount >= regionLimit) continue
          selectedCount++
        }
        merged[i] = part[i]
      }
    }
    for (const point of (excludeSamples ?? []).slice(0, 8)) {
      const excluded = perceptualWandMask(img, point.x, point.y, {
        ...options, samplePoints: undefined, excludeSamples: undefined, seeds: undefined,
      })
      for (let i = 0; i < merged.length; i++) merged[i] = Math.max(0, merged[i] - excluded[i])
    }
    return merged
  }

  const exactPixels = options.exactPixels === true
  const edgeMode: WandEdgeDetection = options.edgeDetection ?? 'lasso'
  const selectionMode: WandSelectionMode = options.selectionMode === 'global'
    || options.selectionMode === 'background'
    || options.selectionMode === 'contiguous'
    ? options.selectionMode
    : options.contiguous ? 'contiguous' : 'global'
  const sampleRadius = options.sampleRadius ?? 1
  const sampleMethod = options.sampleMethod ?? 'mean'

  // ---- seed model (one or many seeds, averaged) ----
  const seedList = options.seeds?.length
    ? options.seeds.map(s => ({ x: clamp(Math.round(s.x), bx, ex - 1), y: clamp(Math.round(s.y), by, ey - 1) }))
    : [{ x: x0, y: y0 }]
  let seed: SeedModel = { L: 0, a: 0, b: 0, alpha: 0 }
  {
    let L = 0, a = 0, b = 0, alpha = 0
    for (const s of seedList) {
      const m = sampledSeed(img, s.x, s.y, sampleRadius, exactPixels ? 'mean' : sampleMethod)
      L += m.L; a += m.a; b += m.b; alpha += m.alpha
    }
    seed = {
      L: L / seedList.length,
      a: a / seedList.length,
      b: b / seedList.length,
      alpha: alpha / seedList.length,
    }
  }

  const threshold = exactPixels
    ? clamp(options.tolerance, 0, 100) * 2.55
    : 0.8 + clamp(options.tolerance, 0, 100) * 0.38
  const colorThreshold = exactPixels ? threshold
    : 0.8 + clamp(options.colorTolerance ?? options.tolerance, 0, 100) * 0.38
  const luminanceThreshold = exactPixels ? threshold
    : 0.8 + clamp(options.luminanceTolerance ?? options.tolerance, 0, 100) * 0.38
  const splitThresholds = !exactPixels && (
    (options.colorTolerance !== undefined && options.colorTolerance !== options.tolerance) ||
    (options.luminanceTolerance !== undefined && options.luminanceTolerance !== options.tolerance)
  )
  const noiseAllowance = options.noiseAware && !exactPixels
    ? sampleNoiseAllowance(img, x0, y0, sampleRadius)
    : 0
  const selectionThreshold = threshold + noiseAllowance
  const maxRegionPixels = Math.max(1, Math.min(w * h, Math.floor(options.maxRegionPixels ?? (w * h))))
  const adaptive = options.adaptive !== false && options.lockReference !== true
  const matchAlpha = options.matchAlpha === true
  const antiAlias = !exactPixels && options.antiAlias !== false
  const diagonal = options.diagonal === true
  // Edge barrier strength. "none" disables it outright; "detach" roughly
  // doubles it so strong edges really do wall the selection off.
  const edgeK = edgeMode === 'none'
    ? 0
    : clamp(options.edgeAware ?? 35, 0, 100) / 100 * (edgeMode === 'detach' ? 2 : 1)
  // "lasso" lets the boundary feather along an edge (wider soft band),
  // "detach" cuts hard (no soft band across the wall).
  const edgeBand = edgeMode === 'lasso' ? 1.6 : 1
  const hardEdge = edgeMode === 'detach'
  const preserveThinFeatures = options.preserveThinFeatures === true
  const edgeSnap = edgeK > 0 && options.edgeSnap === true
  // Reused for candidate-side Sobel calculations; no full-canvas edge buffer.
  const lab = [0, 0, 0]

  const seedIndex = (y0 * w + x0) * 4
  const labCache = exactPixels ? null : getWandLabCache(img, options.analysisKey)
  const computedLab = [0, 0, 0]
  const readLabAt = (p: number, target: number[]) => {
    if (!labCache) {
      const i = p * 4
      rgbToLab(data[i], data[i + 1], data[i + 2], target)
      return
    }
    const at = p * 3
    if (!labCache.valid[p]) {
      const i = p * 4
      rgbToLab(data[i], data[i + 1], data[i + 2], computedLab)
      labCache.values[at] = computedLab[0]
      labCache.values[at + 1] = computedLab[1]
      labCache.values[at + 2] = computedLab[2]
      labCache.valid[p] = 1
    }
    target[0] = labCache.values[at]
    target[1] = labCache.values[at + 1]
    target[2] = labCache.values[at + 2]
  }
  const scoreAt = (p: number, model: SeedModel) => {
    const i = p * 4
    // Fully transparent pixels have no visible colour. Their stored RGB is
    // undefined image data (often stale matte colour), so never let it affect
    // perceptual matching. Conversely, an opaque seed must not leak through
    // transparent padding even at the maximum tolerance.
    if (!exactPixels) {
      const candidateAlpha = data[i + 3]
      if (model.alpha < 8) return candidateAlpha < 8 ? 0 : 1_000_000
      if (model.alpha >= 8 && candidateAlpha < 8) return 1_000_000
    }
    if (exactPixels) {
      let d = Math.max(Math.abs(data[i] - data[seedIndex]), Math.abs(data[i + 1] - data[seedIndex + 1]), Math.abs(data[i + 2] - data[seedIndex + 2]))
      if (matchAlpha) d = Math.max(d, Math.abs(data[i + 3] - data[seedIndex + 3]))
      return d
    }
    readLabAt(p, lab)
    let d = deltaE2000(lab[0], lab[1], lab[2], model.L, model.a, model.b)
    if (splitThresholds) {
      const dL = Math.abs(lab[0] - model.L) * threshold / Math.max(0.8, luminanceThreshold)
      const dC = deltaE2000(lab[0], lab[1], lab[2], lab[0], model.a, model.b)
        * threshold / Math.max(0.8, colorThreshold)
      d = Math.hypot(dL, dC)
    }
    if (matchAlpha) d += Math.abs(data[i + 3] - model.alpha) / 255 * 12
    // Strongly reject invisible pixels when the sampled seed is opaque; this
    // stops wand leakage through transparent padding around cut-out layers.
    if (seed.alpha > 220 && data[i + 3] < 8) d += 30
    return d
  }

  if (selectionMode === 'global') {
    // "Select by Color" — every pixel of the image is compared against the
    // seed model; no connectivity, no edge barrier. If the safety cap is hit,
    // keep the closest matches rather than biasing the selection toward the
    // top-left of the image due to raster traversal order.
    const bucketCount = 16_384
    const softWidth = antiAlias && selectionThreshold > 0
      ? Math.max(2.5, selectionThreshold * 0.30)
      : 0
    const maxCandidateScore = selectionThreshold + softWidth * 0.5 + 0.01
    const bucketFor = (score: number) => clamp(
      Math.floor(score / Math.max(0.01, maxCandidateScore) * (bucketCount - 1)),
      0, bucketCount - 1,
    )
    const histogram = new Uint32Array(bucketCount)
    const seedPixelIndex = y0 * w + x0
    const seedScore = scoreAt(seedPixelIndex, seed)
    const seedAlpha = maskSoftness(seedScore, selectionThreshold, antiAlias)
    const seedIsSolid = seedAlpha >= 128
    let candidateCount = 0
    for (let y = by; y < ey; y++) {
      for (let x = bx; x < ex; x++) {
        const p = y * w + x
        const score = scoreAt(p, seed)
        const alpha = maskSoftness(score, selectionThreshold, antiAlias)
        out[p] = alpha
        if (alpha >= 128 && p !== seedPixelIndex) {
          histogram[bucketFor(score)]++
          candidateCount++
        }
      }
    }
    const remainingBudget = Math.max(0, maxRegionPixels - (seedIsSolid ? 1 : 0))
    if (candidateCount <= remainingBudget) return out

    // The first pass wrote the uncapped mask. Rebuild it only when ranking is
    // necessary, so the common uncapped case performs one perceptual scan.
    out.fill(0)

    // Find the score bucket containing the final allowed match. The histogram
    // is fixed-size (64 KiB), avoiding a candidate-sized allocation on large
    // photos. Only equal/near-equal scores in the boundary bucket use raster
    // order as a deterministic tie-break.
    let cumulative = 0
    let cutoffBucket = -1
    if (remainingBudget > 0) {
      cutoffBucket = 0
      for (; cutoffBucket < bucketCount; cutoffBucket++) {
        cumulative += histogram[cutoffBucket]
        if (cumulative >= remainingBudget) break
      }
    }
    // Reserve one slot for the actual click. Without this explicit priority,
    // an equally good pixel earlier in raster order can displace the seed.
    let selected = seedIsSolid ? 1 : 0
    if (seedAlpha > 0) out[seedPixelIndex] = seedAlpha
    for (let y = by; y < ey; y++) {
      for (let x = bx; x < ex; x++) {
        const p = y * w + x
        if (p === seedPixelIndex) continue
        const score = scoreAt(p, seed)
        const alpha = maskSoftness(score, selectionThreshold, antiAlias)
        if (alpha === 0) continue
        // The safety budget counts fully selected pixels. Keep the soft
        // anti-aliased fringe as well: dropping it only when the solid core
        // exceeds the cap creates a visibly jagged edge at the cutoff.
        if (alpha < 128) {
          out[p] = alpha
          continue
        }
        if (selected >= maxRegionPixels || bucketFor(score) > cutoffBucket) continue
        out[p] = alpha
        selected++
      }
    }
    return out
  }

  // Pixel queue with a fixed typed-array backing avoids millions of temporary
  // arrays on large photos. When the caller provides search bounds (Object
  // Select/click detection, etc.), queue/visited storage is region-sized rather
  // than document-sized. The output mask remains document-space for API
  // compatibility.
  const n = w * h
  const bw = ex - bx
  const bh = ey - by
  const queue = new Int32Array(Math.max(1, bw * bh))
  const seen = new Uint8Array(Math.max(1, bw * bh))
  const localIndex = (x: number, y: number) => (y - by) * bw + (x - bx)
  let qh = 0, qt = 0
  for (const s of seedList) {
    const p = s.y * w + s.x
    if (seen[localIndex(s.x, s.y)]) continue
    seen[localIndex(s.x, s.y)] = 1
    queue[qt++] = p
  }

  // Running model: starts at the sampled seed; accepted pixels update it with
  // a capped EMA. This lets gradual gradients remain connected without the
  // "chain reaction" leakage of a pure neighbor-based flood fill.
  const region: SeedModel = { ...seed }
  // The model may never drift further than this from the original seed, so a
  // long chain of ever-slightly-different pixels cannot walk the selection
  // into a completely unrelated part of the image.
  const driftLimit = Math.max(2, selectionThreshold * 0.45)
  let accepted = 0
  let selectedCount = 0
  /** Write a contiguous mask pixel and keep the solid-pixel budget exact. */
  const writeAlpha = (p: number, value: number) => {
    const wasSelected = out[p] >= 128
    out[p] = value
    const isSelected = value >= 128
    if (isSelected !== wasSelected) selectedCount += isSelected ? 1 : -1
  }
  const currentLab = [0, 0, 0]
  const dirs4 = [-1, 1, -w, w]
  const dirs8 = diagonal ? [-1, 1, -w, w, -w - 1, -w + 1, w - 1, w + 1] : dirs4

  while (qh < qt && selectedCount < maxRegionPixels) {
    const p = queue[qh++]
    const x = p % w, y = (p / w) | 0
    const useRegion = adaptive && accepted > 8
    const base = scoreAt(p, useRegion ? region : seed)
    // Blend seed and running-region scores. Seed remains dominant so gradual
    // adaptation cannot walk indefinitely into an unrelated area.
    const seedScore = useRegion ? scoreAt(p, seed) : base
    const colorScore = useRegion ? base * 0.42 + seedScore * 0.58 : base
    const alpha = maskSoftness(colorScore, selectionThreshold, antiAlias, edgeBand)
    if (alpha === 0) continue
    writeAlpha(p, alpha)

    if (alpha >= 128 && adaptive) {
      const i = p * 4
      readLabAt(p, currentLab)
      const rate = Math.min(0.025, 1 / Math.max(12, accepted + 1))
      // Clamp the drift so the region model stays anchored to the seed.
      let nL = region.L + (currentLab[0] - region.L) * rate
      let na = region.a + (currentLab[1] - region.a) * rate
      let nb = region.b + (currentLab[2] - region.b) * rate
      const drift = deltaE2000(nL, na, nb, seed.L, seed.a, seed.b)
      if (drift > driftLimit) {
        const k = driftLimit / drift
        nL = seed.L + (nL - seed.L) * k
        na = seed.a + (na - seed.a) * k
        nb = seed.b + (nb - seed.b) * k
      }
      region.L = nL
      region.a = na
      region.b = nb
      region.alpha += (data[i + 3] - region.alpha) * rate
      accepted++
    }
    if (selectedCount >= maxRegionPixels) break

    // Soft edge-band pixels should not propagate the flood: they render the
    // anti-aliased transition but don't become bridges into another region.
    if (alpha < 128) continue

    for (const d of dirs8) {
      const q = p + d
      if (q < 0 || q >= n) continue
      const qx = q % w, qy = (q / w) | 0
      if (qx < bx || qx >= ex || qy < by || qy >= ey) continue
      // Prevent row wrapping for +/-1 and diagonal offsets.
      if (Math.abs(qx - x) > 1 || Math.abs(qy - y) > 1) continue
      const qi = localIndex(qx, qy)
      if (seen[qi]) continue
      if (edgeK > 0) {
        const pairEdge = neighborEdgePenalty(data, p, q)
        const qScore = scoreAt(q, adaptive && accepted > 8 ? region : seed)
        const edgeLimit = selectionThreshold + Math.max(2.5, selectionThreshold * 0.30)
        let edge = pairEdge
        // Only compute the more expensive 3x3 gradient when pair contrast did
        // not already cross the barrier. Rejected candidates can be checked
        // from alternate approaches; accepted candidates are queued only once.
        if (edgeSnap && qScore + edge * edgeK * 0.38 <= edgeLimit) {
          const length = Math.hypot(qx - x, qy - y) || 1
          const gradientEdge = sobelEdgeAt(
            data, w, h, qx, qy, (qx - x) / length, (qy - y) / length,
          )
          edge = Math.max(edge, gradientEdge)
        }
        // Pair contrast catches abrupt jumps; directional Sobel gradients
        // strengthen boundaries only when the path crosses their orientation.
        if (qScore + edge * edgeK * 0.38 > edgeLimit) {
          // Keep a confidently matching edge pixel, but never let it become a
          // bridge through a one-pixel feature into the background.
          if (preserveThinFeatures && qScore <= selectionThreshold * 0.75) {
            seen[qi] = 1
            const wasSelected = out[q] >= 128
            if (wasSelected || selectedCount < maxRegionPixels) {
              writeAlpha(q, Math.max(out[q], 255))
              if (!wasSelected && selectedCount >= maxRegionPixels) break
            }
            continue
          }
          // "detach" refuses the neighbour outright and leaves a hard edge.
          if (hardEdge) continue
          // "lasso" keeps a soft transition at the cut line. A not-yet-visited
          // boundary pixel starts at zero, so assigning must not use min(0, a).
          const soft = maskSoftness(qScore, selectionThreshold, antiAlias, edgeBand)
          const boundaryAlpha = Math.round(soft * 0.75)
          if (boundaryAlpha > 0) {
            const next = out[q] === 0 ? boundaryAlpha : Math.min(out[q], boundaryAlpha)
            // Boundary pixels at or above half alpha are part of the final
            // selection; they consume the same region budget as flood pixels.
            if (next >= 128 && out[q] < 128 && selectedCount >= maxRegionPixels) continue
            writeAlpha(q, next)
          }
          continue
        }
      }
      seen[qi] = 1
      queue[qt++] = q
    }
  }

  // Background mode: in addition to the clicked connected region, include
  // every matching solid component fully enclosed inside the search bounds.
  // This fills counters such as the inside of an "o" without pulling in
  // unrelated matching regions that touch the canvas edge. Components already
  // covered by the clicked flood stay untouched so edge barriers and adaptive
  // behavior remain identical to Connected mode.
  if (selectionMode === 'background' && selectedCount < maxRegionPixels) {
    const candidate = new Uint8ClampedArray(Math.max(1, bw * bh))
    for (let y = by; y < ey; y++) {
      for (let x = bx; x < ex; x++) {
        const p = y * w + x
        candidate[localIndex(x, y)] = maskSoftness(
          scoreAt(p, seed), selectionThreshold, antiAlias,
        )
      }
    }
    seen.fill(0)
    for (let y = by; y < ey && selectedCount < maxRegionPixels; y++) {
      for (let x = bx; x < ex && selectedCount < maxRegionPixels; x++) {
        const start = localIndex(x, y)
        if (seen[start] || candidate[start] < 128) continue
        let cqh = 0, cqt = 0
        queue[cqt++] = y * w + x
        seen[start] = 1
        let touchesBorder = false
        let alreadySelected = false
        while (cqh < cqt) {
          const p = queue[cqh++]
          const px = p % w, py = (p / w) | 0
          if (px === bx || px === ex - 1 || py === by || py === ey - 1) {
            touchesBorder = true
          }
          if (out[p] >= 128) alreadySelected = true
          for (const d of dirs8) {
            const q = p + d
            if (q < 0 || q >= n) continue
            const qx = q % w, qy = (q / w) | 0
            if (qx < bx || qx >= ex || qy < by || qy >= ey) continue
            if (Math.abs(qx - px) > 1 || Math.abs(qy - py) > 1) continue
            const qi = localIndex(qx, qy)
            if (seen[qi] || candidate[qi] < 128) continue
            seen[qi] = 1
            queue[cqt++] = q
          }
        }
        if (touchesBorder || alreadySelected) continue
        // Solid pixels consume the shared maximum-region budget; soft
        // anti-aliased fringe pixels are kept without consuming it.
        for (let k = 0; k < cqt && selectedCount < maxRegionPixels; k++) {
          const p = queue[k]
          const px = p % w, py = (p / w) | 0
          writeAlpha(p, Math.max(out[p], candidate[localIndex(px, py)]))
          for (const d of dirs8) {
            const q = p + d
            if (q < 0 || q >= n) continue
            const qx = q % w, qy = (q / w) | 0
            if (qx < bx || qx >= ex || qy < by || qy >= ey) continue
            if (Math.abs(qx - px) > 1 || Math.abs(qy - py) > 1) continue
            const fringe = candidate[localIndex(qx, qy)]
            if (fringe === 0 || fringe >= 128 || out[q] >= 128) continue
            out[q] = Math.max(out[q], fringe)
          }
        }
      }
    }
  }

  return out
}

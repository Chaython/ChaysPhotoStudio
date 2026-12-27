// Spot / swatch color library (open, non-trademarked).
// NOT the Pantone library — a curated set of common process + spot-style colors
// with CMYK build values as the source of truth; RGB is derived via cmykToRgb so
// the two stay consistent by construction. Editing these is display/editing only:
// the document model stays RGB and there is no separable/overprint/spot-plate output.

import { rgbToLab, deltaE2000 } from '../image-ops/color'
import { rgbCmyk } from '../tools/color-readout'

export interface SpotColor {
  id: string
  name: string
  /** CMYK build, 0-100. */
  cmyk: { c: number; m: number; y: number; k: number }
  /** sRGB 0-255, derived from cmyk via cmykToRgb. */
  rgb: { r: number; g: number; b: number }
}

/** Standard CMYK (0-100) -> sRGB (0-255), no color management (display approximation). */
export function cmykToRgb(c: number, m: number, y: number, k: number): { r: number; g: number; b: number } {
  const cc = c / 100, mm = m / 100, yy = y / 100, kk = k / 100
  return {
    r: Math.round(255 * (1 - cc) * (1 - kk)),
    g: Math.round(255 * (1 - mm) * (1 - kk)),
    b: Math.round(255 * (1 - yy) * (1 - kk)),
  }
}

/** Standard sRGB (0-255) -> CMYK (0-100). */
export function rgbToCmyk(r: number, g: number, b: number): { c: number; m: number; y: number; k: number } {
  // Single source: the readout's naive display CMYK conversion, rounded to the
  // integer percentages the swatch build values use.
  const [c, m, y, k] = rgbCmyk(r, g, b)
  return { c: Math.round(c), m: Math.round(m), y: Math.round(y), k: Math.round(k) }
}

export interface CmykInk { c: number; m: number; y: number; k: number }

/** Combine an overprinting ink laid over an underlying ink. Knockout (overprint
 *  false) replaces the destination; overprint sums the per-channel ink densities,
 *  capped at 100% each. Pure 0-100 percentage math, no canvas. */
export function overprintCombine(under: CmykInk, over: CmykInk, overprint: boolean): CmykInk {
  if (!overprint) return { ...over }
  return {
    c: Math.min(100, under.c + over.c),
    m: Math.min(100, under.m + over.m),
    y: Math.min(100, under.y + over.y),
    k: Math.min(100, under.k + over.k),
  }
}

/** Build a tint of an ink: every CMYK density is scaled by `percent` percent
 *  (a 50% tint of 100% cyan is 50% cyan). Percent clamps to 0-100; results are
 *  rounded to integer densities. Pure percentage math, no canvas. */
export function tintCmyk(ink: CmykInk, percent: number): CmykInk {
  const p = Math.min(100, Math.max(0, percent)) / 100
  return {
    c: Math.round(ink.c * p),
    m: Math.round(ink.m * p),
    y: Math.round(ink.y * p),
    k: Math.round(ink.k * p),
  }
}

const RAW: Array<{ id: string; name: string; cmyk: [number, number, number, number] }> = [
  { id: 'process-cyan', name: 'Process Cyan', cmyk: [100, 0, 0, 0] },
  { id: 'process-magenta', name: 'Process Magenta', cmyk: [0, 100, 0, 0] },
  { id: 'process-yellow', name: 'Process Yellow', cmyk: [0, 0, 100, 0] },
  { id: 'process-black', name: 'Process Black', cmyk: [0, 0, 0, 100] },
  { id: 'rich-black', name: 'Rich Black', cmyk: [75, 66, 67, 90] },
  { id: 'brick-red', name: 'Brick Red', cmyk: [20, 90, 90, 25] },
  { id: 'crimson', name: 'Crimson', cmyk: [0, 95, 65, 10] },
  { id: 'maroon', name: 'Maroon', cmyk: [25, 95, 80, 40] },
  { id: 'burnt-sienna', name: 'Burnt Sienna', cmyk: [20, 75, 95, 35] },
  { id: 'chocolate', name: 'Chocolate', cmyk: [30, 80, 100, 35] },
  { id: 'copper', name: 'Copper', cmyk: [25, 65, 75, 25] },
  { id: 'orange', name: 'Orange', cmyk: [0, 55, 95, 0] },
  { id: 'coral', name: 'Coral', cmyk: [0, 70, 60, 0] },
  { id: 'gold', name: 'Gold', cmyk: [15, 35, 85, 10] },
  { id: 'yellow', name: 'Yellow', cmyk: [0, 0, 90, 0] },
  { id: 'olive', name: 'Olive', cmyk: [35, 30, 90, 40] },
  { id: 'forest-green', name: 'Forest Green', cmyk: [85, 25, 90, 35] },
  { id: 'kelly-green', name: 'Kelly Green', cmyk: [85, 15, 95, 5] },
  { id: 'mint', name: 'Mint', cmyk: [60, 0, 45, 0] },
  { id: 'teal', name: 'Teal', cmyk: [80, 25, 45, 20] },
  { id: 'turquoise', name: 'Turquoise', cmyk: [65, 0, 30, 0] },
  { id: 'navy', name: 'Navy Blue', cmyk: [95, 70, 30, 30] },
  { id: 'royal-blue', name: 'Royal Blue', cmyk: [90, 75, 10, 5] },
  { id: 'indigo', name: 'Indigo', cmyk: [75, 90, 20, 20] },
  { id: 'slate', name: 'Slate', cmyk: [60, 45, 40, 25] },
  { id: 'charcoal', name: 'Charcoal', cmyk: [45, 35, 35, 55] },
  { id: 'silver', name: 'Silver', cmyk: [15, 8, 10, 10] },
  { id: 'ivory', name: 'Ivory', cmyk: [5, 5, 15, 0] },
  { id: 'sand', name: 'Sand', cmyk: [10, 20, 40, 10] },
  { id: 'pink', name: 'Pink', cmyk: [0, 60, 20, 0] },
  { id: 'lavender', name: 'Lavender', cmyk: [20, 20, 0, 0] },
  { id: 'purple', name: 'Purple', cmyk: [50, 90, 10, 10] },
  { id: 'violet', name: 'Violet', cmyk: [60, 80, 10, 5] },
]

let cache: SpotColor[] | null = null

/** The curated spot/swatch set (CMYK source of truth, RGB derived). */
export function getSpotSwatches(): SpotColor[] {
  if (cache) return cache
  cache = RAW.map(s => ({
    id: s.id,
    name: s.name,
    cmyk: { c: s.cmyk[0], m: s.cmyk[1], y: s.cmyk[2], k: s.cmyk[3] },
    rgb: cmykToRgb(s.cmyk[0], s.cmyk[1], s.cmyk[2], s.cmyk[3]),
  }))
  return cache
}

/** Look up a swatch by id or (case-insensitive) name; null when absent. */
export function lookupSpot(key: string): SpotColor | null {
  const k = key.trim().toLowerCase()
  return getSpotSwatches().find(s => s.id === k || s.name.toLowerCase() === k) ?? null
}

/** The spot swatch perceptually nearest (CIEDE2000) to an sRGB color — maps an
 *  arbitrary color onto the closest spot/swatch build. */
export function nearestSpot(r: number, g: number, b: number): SpotColor {
  const target: number[] = [0, 0, 0]
  rgbToLab(r, g, b, target)
  const swatches = getSpotSwatches()
  let best = swatches[0]
  let bestD = Infinity
  for (const s of swatches) {
    const lab: number[] = [0, 0, 0]
    rgbToLab(s.rgb.r, s.rgb.g, s.rgb.b, lab)
    const d = deltaE2000(target[0], target[1], target[2], lab[0], lab[1], lab[2])
    if (d < bestD) { bestD = d; best = s }
  }
  return best
}

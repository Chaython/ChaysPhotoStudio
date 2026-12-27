// Shared color readout math for Eyedropper, Color Sampler and Info panel.
import { rgbToLab } from '../image-ops/color'

export interface ColorReadout {
  hex: string
  rgb: [number, number, number]
  hsl: [number, number, number]
  lab: [number, number, number]
  cmyk: [number, number, number, number]
  totalInk: number
}

export function hexRgb(hex: string): [number, number, number] {
  const s = hex.replace('#', '')
  const normalized = s.length === 3 ? s.split('').map(ch => ch + ch).join('') : s.padEnd(6, '0').slice(0, 6)
  const n = Number.parseInt(normalized, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

export function rgbHsl(r: number, g: number, b: number): [number, number, number] {
  const rr = r / 255, gg = g / 255, bb = b / 255
  const max = Math.max(rr, gg, bb), min = Math.min(rr, gg, bb)
  let h = 0, s = 0
  const l = (max + min) / 2
  const d = max - min
  if (d > 1e-9) {
    s = d / Math.max(1e-9, 1 - Math.abs(2 * l - 1))
    if (max === rr) h = 60 * (((gg - bb) / d) % 6)
    else if (max === gg) h = 60 * (((bb - rr) / d) + 2)
    else h = 60 * (((rr - gg) / d) + 4)
    if (h < 0) h += 360
  }
  return [h, s * 100, l * 100]
}

/** Device-independent-ish display CMYK conversion from sRGB. */
export function rgbCmyk(r: number, g: number, b: number): [number, number, number, number] {
  const rr = r / 255, gg = g / 255, bb = b / 255
  const k = 1 - Math.max(rr, gg, bb)
  if (k >= .999999) return [0, 0, 0, 100]
  const c = (1 - rr - k) / (1 - k)
  const m = (1 - gg - k) / (1 - k)
  const y = (1 - bb - k) / (1 - k)
  return [c * 100, m * 100, y * 100, k * 100]
}

/** Total ink coverage = C + M + Y + K (sum of the four ink percentages).
 *  Print shops cap this (typical offset-press limit ~240-320%); over-limit ink
 *  risks show-through, slow drying and set-off. */
export function totalInkCoverage(cmyk: [number, number, number, number]): number {
  return cmyk[0] + cmyk[1] + cmyk[2] + cmyk[3]
}

/** Default total-ink cap for the color-panel readout (~offset press comfort limit). */
export const INK_LIMIT_DEFAULT = 300

/** Evaluate total ink coverage against an editable cap. The cap is clamped to
 *  a sane 10-400% band so a bad input cannot disable the warning. Returns the
 *  over-limit flag, a display label and the effective (clamped) cap. */
export function evaluateInkLimit(totalInk: number, limit = INK_LIMIT_DEFAULT): { over: boolean; label: string; limit: number } {
  const safeLimit = Math.max(10, Math.min(400, Math.round(limit)))
  const over = totalInk > safeLimit
  return { over, label: `${Math.round(totalInk)}%${over ? ` — over limit (${safeLimit}%)` : ''}`, limit: safeLimit }
}

/** Print separations: split an RGBA buffer into four 8-bit C/M/Y/K plates.
 *  Each plate is a grayscale Uint8ClampedArray (pixels*4) whose value is the
 *  plate density (0-255) in every channel — the per-plate raster a separations
 *  preview or plate export would use. Pure buffer math, no canvas.
 *  */
export function cmykSeparationPlates(
  rgba: Uint8ClampedArray,
  pixels: number,
): [Uint8ClampedArray, Uint8ClampedArray, Uint8ClampedArray, Uint8ClampedArray] {
  const plates = [0, 1, 2, 3].map(() => new Uint8ClampedArray(pixels * 4))
  for (let p = 0; p < pixels; p++) {
    const i = p * 4
    const [c, m, y, k] = rgbCmyk(rgba[i], rgba[i + 1], rgba[i + 2])
    const densities = [c, m, y, k].map(v => Math.round(v * 2.55))
    for (let plate = 0; plate < 4; plate++) {
      const d = densities[plate]
      const buf = plates[plate]
      buf[i] = buf[i + 1] = buf[i + 2] = buf[i + 3] = d
    }
  }
  return plates as [Uint8ClampedArray, Uint8ClampedArray, Uint8ClampedArray, Uint8ClampedArray]
}

export function readColor(hex: string): ColorReadout {
  const rgb = hexRgb(hex)
  const hsl = rgbHsl(...rgb)
  const labOut = [0, 0, 0]
  rgbToLab(rgb[0], rgb[1], rgb[2], labOut)
  const cmyk = rgbCmyk(...rgb)
  return {
    hex: hex.toUpperCase(),
    rgb,
    hsl,
    lab: [labOut[0], labOut[1], labOut[2]],
    cmyk,
    totalInk: totalInkCoverage(cmyk),
  }
}

export function colorReadoutLines(hex: string, mode = 'all'): string[] {
  const v = readColor(hex)
  const [r, g, b] = v.rgb
  const [h, s, l] = v.hsl
  const [ll, aa, bb] = v.lab
  const [c, m, y, k] = v.cmyk
  if (mode === 'hex') return [v.hex]
  if (mode === 'rgb') return [`RGB ${r}, ${g}, ${b}`]
  if (mode === 'hsl') return [`HSL ${Math.round(h)}°, ${Math.round(s)}%, ${Math.round(l)}%`]
  if (mode === 'lab') return [`Lab ${ll.toFixed(1)}, ${aa.toFixed(1)}, ${bb.toFixed(1)}`]
  if (mode === 'cmyk') return [`CMYK ${Math.round(c)}%, ${Math.round(m)}%, ${Math.round(y)}%, ${Math.round(k)}%`, `Total ink ${Math.round(totalInkCoverage(v.cmyk))}%`]
  return [
    v.hex,
    `RGB ${r}, ${g}, ${b}`,
    `HSL ${Math.round(h)}°, ${Math.round(s)}%, ${Math.round(l)}%`,
    `Lab ${ll.toFixed(1)}, ${aa.toFixed(1)}, ${bb.toFixed(1)}`,
    `CMYK ${Math.round(c)}%, ${Math.round(m)}%, ${Math.round(y)}%, ${Math.round(k)}%`,
    `Total ink ${Math.round(totalInkCoverage(v.cmyk))}%`,
  ]
}

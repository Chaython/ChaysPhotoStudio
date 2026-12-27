// Pure CMYK black-generation conversion (parity row 78 — CMYK/Lab color
// management). Converts sRGB to CMYK with a configurable gray-component
// removal (black generation): 0 = naive (no K), 1 = full UCR (all neutral
// ink moved to K); the inverse reconstructs sRGB exactly because C+K is
// invariant. Percent-free 0..1 floats. Pure data; no canvas.

const clamp01 = (v: number) => Math.max(0, Math.min(1, v))

/** sRGB (0..255) -> CMYK (0..1) with gray-component removal `bg` (0..1). */
export function rgbToCmykBg(
  r: number, g: number, b: number, bg = 1,
): [number, number, number, number] {
  const amount = clamp01(bg)
  const c0 = 1 - clamp01(r / 255)
  const m0 = 1 - clamp01(g / 255)
  const y0 = 1 - clamp01(b / 255)
  const k = Math.min(c0, m0, y0) * amount
  return [Math.max(0, c0 - k), Math.max(0, m0 - k), Math.max(0, y0 - k), k]
}

/** CMYK (0..1) -> sRGB (0..255), rounded; C+K reconstruction is exact. */
export function cmykToRgbBg(
  c: number, m: number, y: number, k: number,
): [number, number, number] {
  const round = (v: number) => Math.max(0, Math.min(255, Math.round(v)))
  return [
    round(255 * (1 - clamp01(c + k))),
    round(255 * (1 - clamp01(m + k))),
    round(255 * (1 - clamp01(y + k))),
  ]
}

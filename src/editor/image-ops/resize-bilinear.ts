// Pure bilinear resize (parity: image scaling without the canvas-bound
// upscale path). Resamples an RGBA buffer to new dimensions with bilinear
// interpolation and pixel-centre mapping. Pure data; no canvas.

/** Bilinearly resample `src` (sw*sh*4 RGBA) to dw*dh; null for non-positive
 *  dimensions or a buffer shorter than sw*sh*4. Identity dimensions reproduce
 *  the source exactly; alpha is interpolated with the colour channels. */
export function resizePixelsBilinear(
  src: Uint8ClampedArray, srcW: number, srcH: number, dstW: number, dstH: number,
): Uint8ClampedArray | null {
  const sw = Math.floor(srcW), sh = Math.floor(srcH), dw = Math.floor(dstW), dh = Math.floor(dstH)
  if (!(sw > 0 && sh > 0 && dw > 0 && dh > 0)) return null
  if (src.length < sw * sh * 4) return null
  const out = new Uint8ClampedArray(dw * dh * 4)
  const sample = (x: number, y: number, ch: number) => src[(y * sw + x) * 4 + ch]
  for (let y = 0; y < dh; y++) {
    const sy = Math.max(0, Math.min(sh - 1, (y + 0.5) * (sh / dh) - 0.5))
    const y0 = Math.floor(sy), y1 = Math.min(sh - 1, y0 + 1), fy = sy - y0
    for (let x = 0; x < dw; x++) {
      const sx = Math.max(0, Math.min(sw - 1, (x + 0.5) * (sw / dw) - 0.5))
      const x0 = Math.floor(sx), x1 = Math.min(sw - 1, x0 + 1), fx = sx - x0
      const o = (y * dw + x) * 4
      for (let ch = 0; ch < 4; ch++) {
        const top = sample(x0, y0, ch) * (1 - fx) + sample(x1, y0, ch) * fx
        const bot = sample(x0, y1, ch) * (1 - fx) + sample(x1, y1, ch) * fx
        out[o + ch] = top * (1 - fy) + bot * fy
      }
    }
  }
  return out
}

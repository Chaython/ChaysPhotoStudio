// Pure box/area-average resize (parity: aliasing-free image scaling
// without the canvas). Each output pixel averages the source pixels in its
// footprint — area-averaging when downscaling, nearest duplication when
// upscaling. Pure data; no canvas.

/** Area-average resample `src` (sw*sh*4 RGBA) to dw*dh; null for non-positive
 *  dimensions or a buffer shorter than sw*sh*4. Identity dimensions reproduce
 *  the source exactly; alpha is averaged with the colour channels. */
export function resizeBoxPixels(
  src: Uint8ClampedArray, srcW: number, srcH: number, dstW: number, dstH: number,
): Uint8ClampedArray | null {
  const sw = Math.floor(srcW), sh = Math.floor(srcH), dw = Math.floor(dstW), dh = Math.floor(dstH)
  if (!(sw > 0 && sh > 0 && dw > 0 && dh > 0)) return null
  if (src.length < sw * sh * 4) return null
  const out = new Uint8ClampedArray(dw * dh * 4)
  for (let y = 0; y < dh; y++) {
    const sy0 = Math.floor((y * sh) / dh)
    const sy1 = Math.max(sy0 + 1, Math.ceil(((y + 1) * sh) / dh))
    const yEnd = Math.min(sh, sy1)
    for (let x = 0; x < dw; x++) {
      const sx0 = Math.floor((x * sw) / dw)
      const sx1 = Math.max(sx0 + 1, Math.ceil(((x + 1) * sw) / dw))
      const xEnd = Math.min(sw, sx1)
      let r = 0, g = 0, b = 0, a = 0, n = 0
      for (let sy = sy0; sy < yEnd; sy++) {
        for (let sx = sx0; sx < xEnd; sx++) {
          const s = (sy * sw + sx) * 4
          r += src[s]; g += src[s + 1]; b += src[s + 2]; a += src[s + 3]; n++
        }
      }
      const o = (y * dw + x) * 4
      out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = a / n
    }
  }
  return out
}

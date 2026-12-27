// Pure nearest-neighbour resize (parity: fast image scaling without the
// canvas). Resamples an RGBA buffer to new dimensions by nearest-pixel
// sampling — no interpolation, so it stays crisp and is cheap. Pure data;
// no canvas.

/** Nearest-neighbour resample `src` (sw*sh*4 RGBA) to dw*dh; null for
 *  non-positive dimensions or a buffer shorter than sw*sh*4. Identity
 *  dimensions reproduce the source exactly; alpha is sampled with colour. */
export function resizePixelsNearest(
  src: Uint8ClampedArray, srcW: number, srcH: number, dstW: number, dstH: number,
): Uint8ClampedArray | null {
  const sw = Math.floor(srcW), sh = Math.floor(srcH), dw = Math.floor(dstW), dh = Math.floor(dstH)
  if (!(sw > 0 && sh > 0 && dw > 0 && dh > 0)) return null
  if (src.length < sw * sh * 4) return null
  const out = new Uint8ClampedArray(dw * dh * 4)
  for (let y = 0; y < dh; y++) {
    const sy = Math.min(sh - 1, Math.floor(y * (sh / dh)))
    for (let x = 0; x < dw; x++) {
      const sx = Math.min(sw - 1, Math.floor(x * (sw / dw)))
      const s = (sy * sw + sx) * 4, o = (y * dw + x) * 4
      out[o] = src[s]; out[o + 1] = src[s + 1]; out[o + 2] = src[s + 2]; out[o + 3] = src[s + 3]
    }
  }
  return out
}

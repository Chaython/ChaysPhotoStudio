// Pure median filter (parity: a median denoise pass without the canvas).
// Replaces each pixel's RGB with the median of its 3x3 neighbourhood
// (edge-clamped); alpha is preserved. Pure data; no canvas.

/** 3x3 median filter over the RGB channels of an RGBA buffer (edge-clamped
 *  sampling, alpha preserved); null for an empty buffer or a non-multiple-of-4
 *  length. A uniform neighbourhood is unchanged. */
export function medianPixels(pixels: Uint8ClampedArray, w: number, h: number): Uint8ClampedArray | null {
  const sw = Math.floor(w), sh = Math.floor(h)
  if (pixels.length === 0 || pixels.length % 4 !== 0) return null
  if (sw <= 0 || sh <= 0 || pixels.length < sw * sh * 4) return null
  const out = new Uint8ClampedArray(pixels.length)
  const gather = (cx: number, cy: number, ch: number) => {
    const x = Math.max(0, Math.min(sw - 1, cx)), y = Math.max(0, Math.min(sh - 1, cy))
    return pixels[(y * sw + x) * 4 + ch]
  }
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const o = (y * sw + x) * 4
      for (let ch = 0; ch < 3; ch++) {
        const vals: number[] = []
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) vals.push(gather(x + dx, y + dy, ch))
        vals.sort((a, b) => a - b)
        out[o + ch] = vals[4]
      }
      out[o + 3] = pixels[o + 3]
    }
  }
  return out
}

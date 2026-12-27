// Pure posterize (the "posterize" adjustment layer is currently approximated
// with a CSS contrast filter). Quantizes each RGB channel to `levels` evenly
// spaced levels over 0..255 (Photoshop semantics: N levels are
// 0, 255/(N-1), ..., 255); alpha is preserved. Pure data; no canvas.

/** Quantize one channel to `levels` evenly spaced levels (clamped 2..255). */
export function posterizeChannel(value: number, levels: number): number {
  const n = Math.max(2, Math.min(255, Math.floor(levels)))
  const step = 255 / (n - 1)
  return Math.round(Math.round(value / step) * step)
}

/** Posterize every pixel's RGB to `levels` levels (alpha preserved); returns
 *  a new buffer of the same length. levels < 2 clamps to 2. */
export function posterizePixels(pixels: Uint8ClampedArray, levels: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(pixels.length)
  const n = Math.max(2, Math.min(255, Math.floor(levels)))
  const step = 255 / (n - 1)
  for (let i = 0; i < pixels.length; i += 4) {
    out[i] = Math.round(Math.round(pixels[i] / step) * step)
    out[i + 1] = Math.round(Math.round(pixels[i + 1] / step) * step)
    out[i + 2] = Math.round(Math.round(pixels[i + 2] / step) * step)
    out[i + 3] = pixels[i + 3]
  }
  return out
}

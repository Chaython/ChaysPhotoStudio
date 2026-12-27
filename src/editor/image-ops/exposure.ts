// Pure exposure (parity: the Exposure adjustment without the canvas). Scales
// pixel values by 2^stops (each stop doubles). Pure data; no canvas.

/** Scale every RGB channel of an RGBA buffer by 2^stops (alpha preserved);
 *  null for an empty buffer or a non-multiple-of-4 length. stops 0 reproduces
 *  the source. */
export function exposurePixels(pixels: Uint8ClampedArray, stops: number): Uint8ClampedArray | null {
  if (pixels.length === 0 || pixels.length % 4 !== 0) return null
  const gain = Math.pow(2, stops)
  const out = new Uint8ClampedArray(pixels.length)
  for (let i = 0; i < pixels.length; i += 4) {
    out[i] = pixels[i] * gain
    out[i + 1] = pixels[i + 1] * gain
    out[i + 2] = pixels[i + 2] * gain
    out[i + 3] = pixels[i + 3]
  }
  return out
}

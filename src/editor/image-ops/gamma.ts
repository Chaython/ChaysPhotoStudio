// Pure gamma correction (parity: the Gamma adjustment without the canvas).
// Applies out = 255 * (v/255)^gamma per channel. Pure data; no canvas.

/** Apply gamma correction to the RGB channels of an RGBA buffer (alpha
 *  preserved); null for an empty buffer or a non-multiple-of-4 length.
 *  gamma 1 (or non-positive) reproduces the source. */
export function gammaPixels(pixels: Uint8ClampedArray, gamma: number): Uint8ClampedArray | null {
  if (pixels.length === 0 || pixels.length % 4 !== 0) return null
  const g = gamma > 0 ? gamma : 1
  const out = new Uint8ClampedArray(pixels.length)
  for (let i = 0; i < pixels.length; i += 4) {
    out[i] = 255 * Math.pow(pixels[i] / 255, g)
    out[i + 1] = 255 * Math.pow(pixels[i + 1] / 255, g)
    out[i + 2] = 255 * Math.pow(pixels[i + 2] / 255, g)
    out[i + 3] = pixels[i + 3]
  }
  return out
}

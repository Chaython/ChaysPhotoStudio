// Pure grey-world auto white balance (parity: the Auto White Balance
// adjustment without the canvas). Scales each channel so the image means
// become neutral grey. Pure data; no canvas.

/** Grey-world white balance: scale R/G/B so their means converge on the
 *  overall mean grey (alpha preserved); null for an empty buffer or a non-
 *  multiple-of-4 length. A already-neutral image is unchanged; a channel
 *  with a zero mean is left unscaled. */
export function whiteBalancePixels(pixels: Uint8ClampedArray): Uint8ClampedArray | null {
  if (pixels.length === 0 || pixels.length % 4 !== 0) return null
  const n = pixels.length / 4
  let sumR = 0, sumG = 0, sumB = 0
  for (let i = 0; i < pixels.length; i += 4) { sumR += pixels[i]; sumG += pixels[i + 1]; sumB += pixels[i + 2] }
  const meanR = sumR / n, meanG = sumG / n, meanB = sumB / n
  const grey = (meanR + meanG + meanB) / 3
  const scaleR = meanR > 0 ? grey / meanR : 1
  const scaleG = meanG > 0 ? grey / meanG : 1
  const scaleB = meanB > 0 ? grey / meanB : 1
  const out = new Uint8ClampedArray(pixels.length)
  for (let i = 0; i < pixels.length; i += 4) {
    out[i] = pixels[i] * scaleR
    out[i + 1] = pixels[i + 1] * scaleG
    out[i + 2] = pixels[i + 2] * scaleB
    out[i + 3] = pixels[i + 3]
  }
  return out
}

// Pure alpha premultiplication (parity: correct-compositing prep without
// the canvas). Premultiplied alpha stores RGB*alpha so blending is linear;
// unpremultiplication recovers straight alpha. Pure data; no canvas.

/** Premultiply the RGB channels of an RGBA buffer by alpha/255 (alpha
 *  unchanged); null for an empty buffer or a non-multiple-of-4 length.
 *  Opaque pixels are unchanged. */
export function premultiplyPixels(pixels: Uint8ClampedArray): Uint8ClampedArray | null {
  if (pixels.length === 0 || pixels.length % 4 !== 0) return null
  const out = new Uint8ClampedArray(pixels.length)
  for (let i = 0; i < pixels.length; i += 4) {
    const a = pixels[i + 3] / 255
    out[i] = pixels[i] * a
    out[i + 1] = pixels[i + 1] * a
    out[i + 2] = pixels[i + 2] * a
    out[i + 3] = pixels[i + 3]
  }
  return out
}

/** Unpremultiply the RGB channels of an RGBA buffer by alpha/255 (alpha
 *  unchanged); null for an empty buffer or a non-multiple-of-4 length.
 *  Fully transparent pixels (alpha 0) keep their RGB (unrecoverable). */
export function unpremultiplyPixels(pixels: Uint8ClampedArray): Uint8ClampedArray | null {
  if (pixels.length === 0 || pixels.length % 4 !== 0) return null
  const out = new Uint8ClampedArray(pixels.length)
  for (let i = 0; i < pixels.length; i += 4) {
    const a = pixels[i + 3]
    if (a > 0) {
      const f = 255 / a
      out[i] = pixels[i] * f
      out[i + 1] = pixels[i + 1] * f
      out[i + 2] = pixels[i + 2] * f
    } else {
      out[i] = pixels[i]; out[i + 1] = pixels[i + 1]; out[i + 2] = pixels[i + 2]
    }
    out[i + 3] = a
  }
  return out
}

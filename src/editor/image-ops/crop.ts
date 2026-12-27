// Pure crop (parity: image cropping without the canvas). Extracts a
// sub-rectangle from an RGBA buffer. Pure data; no canvas.

/** Crop the (x, y, w, h) rectangle from an RGBA buffer of size srcW*srcH;
 *  null for non-positive dimensions, an out-of-bounds region, or a buffer
 *  shorter than srcW*srcH*4. */
export function cropPixels(src: Uint8ClampedArray, srcW: number, srcH: number, x: number, y: number, w: number, h: number): Uint8ClampedArray | null {
  const sw = Math.floor(srcW), sh = Math.floor(srcH), cw = Math.floor(w), ch = Math.floor(h)
  const cx = Math.floor(x), cy = Math.floor(y)
  if (!(sw > 0 && sh > 0 && cw > 0 && ch > 0)) return null
  if (cx < 0 || cy < 0 || cx + cw > sw || cy + ch > sh) return null
  if (src.length < sw * sh * 4) return null
  const out = new Uint8ClampedArray(cw * ch * 4)
  for (let row = 0; row < ch; row++) {
    for (let col = 0; col < cw; col++) {
      const s = ((cy + row) * sw + (cx + col)) * 4
      const d = (row * cw + col) * 4
      out[d] = src[s]; out[d + 1] = src[s + 1]; out[d + 2] = src[s + 2]; out[d + 3] = src[s + 3]
    }
  }
  return out
}

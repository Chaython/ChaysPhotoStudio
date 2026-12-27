// Pure pixel orientation (parity: image rotation/flipping without the
// canvas). Rotates an RGBA buffer by 90/180/270 degrees and flips it on an
// axis. Pure data; no canvas.

/** Rotate RGBA buffer by 'cw' (90° clockwise), '180' or 'ccw'; null for
 *  non-positive dimensions or a buffer shorter than w*h*4. cw/ccw swap the
 *  output dimensions; 180 keeps them. */
export function rotatePixels(src: Uint8ClampedArray, w: number, h: number, dir: 'cw' | '180' | 'ccw'): Uint8ClampedArray | null {
  const sw = Math.floor(w), sh = Math.floor(h)
  if (!(sw > 0 && sh > 0) || src.length < sw * sh * 4) return null
  const outW = dir === '180' ? sw : sh
  const outH = dir === '180' ? sh : sw
  const out = new Uint8ClampedArray(outW * outH * 4)
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const s = (y * sw + x) * 4
      let dx: number, dy: number
      if (dir === 'cw') { dx = sh - 1 - y; dy = x }
      else if (dir === 'ccw') { dx = y; dy = sw - 1 - x }
      else { dx = sw - 1 - x; dy = sh - 1 - y }
      const d = (dy * outW + dx) * 4
      out[d] = src[s]; out[d + 1] = src[s + 1]; out[d + 2] = src[s + 2]; out[d + 3] = src[s + 3]
    }
  }
  return out
}

/** Flip RGBA buffer on 'horizontal' (mirror left-right) or 'vertical'
 *  (mirror top-bottom); null for non-positive dimensions or a short buffer. */
export function flipPixels(src: Uint8ClampedArray, w: number, h: number, axis: 'horizontal' | 'vertical'): Uint8ClampedArray | null {
  const sw = Math.floor(w), sh = Math.floor(h)
  if (!(sw > 0 && sh > 0) || src.length < sw * sh * 4) return null
  const out = new Uint8ClampedArray(sw * sh * 4)
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const s = (y * sw + x) * 4
      const dx = axis === 'horizontal' ? sw - 1 - x : x
      const dy = axis === 'vertical' ? sh - 1 - y : y
      const d = (dy * sw + dx) * 4
      out[d] = src[s]; out[d + 1] = src[s + 1]; out[d + 2] = src[s + 2]; out[d + 3] = src[s + 3]
    }
  }
  return out
}

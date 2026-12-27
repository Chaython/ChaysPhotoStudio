// Pure checkerboard pattern fill (parity: a checkerboard pattern fill
// without the canvas). Generates a two-colour checkerboard into an RGBA
// buffer. Pure data; no canvas.

/** Generate a checkerboard of `cell`-pixel cells alternating `a` and `b`
 *  across a w*h opaque RGBA buffer; null for non-positive dimensions or
 *  cell size. Cells alternate by (col + row) parity. */
export function checkerboardPixels(w: number, h: number, cell: number, a: readonly [number, number, number], b: readonly [number, number, number]): Uint8ClampedArray | null {
  const sw = Math.floor(w), sh = Math.floor(h), c = Math.floor(cell)
  if (!(sw > 0 && sh > 0 && c > 0)) return null
  const out = new Uint8ClampedArray(sw * sh * 4)
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const on = ((Math.floor(x / c) + Math.floor(y / c)) & 1) === 0
      const col = on ? a : b
      const i = (y * sw + x) * 4
      out[i] = col[0]; out[i + 1] = col[1]; out[i + 2] = col[2]; out[i + 3] = 255
    }
  }
  return out
}

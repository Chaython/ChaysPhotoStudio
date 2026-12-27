// Pure plus-fill (parity: a plus-shaped region without the canvas).
// Fills vertical and horizontal bars into a transparent RGBA buffer using
// integer-lattice arithmetic. Pure data; no canvas.

/** Fill a plus-shaped region centred at (cx,cy): vertical and horizontal bars
 *  with half-width `armHalfWidth` and half-length `armLength`. Pixels inside
 *  either bar get `colour` at alpha 255; outside remain fully transparent;
 *  null for non-positive dimensions or negative arm parameters. */
export function plusFillPixels(w: number, h: number, cx: number, cy: number, armLength: number, armHalfWidth: number, colour: readonly [number, number, number]): Uint8ClampedArray | null {
  const sw = Math.floor(w), sh = Math.floor(h)
  const ccx = Math.floor(cx), ccy = Math.floor(cy)
  const al = Math.floor(armLength), aw = Math.floor(armHalfWidth)
  if (!(sw > 0 && sh > 0 && al >= 0 && aw >= 0)) return null
  const out = new Uint8ClampedArray(sw * sh * 4)
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const dx = x - ccx, dy = y - ccy
      const vertical = Math.abs(dx) <= aw && Math.abs(dy) <= al
      const horizontal = Math.abs(dy) <= aw && Math.abs(dx) <= al
      if (vertical || horizontal) {
        const i = (y * sw + x) * 4
        out[i] = colour[0]; out[i + 1] = colour[1]; out[i + 2] = colour[2]; out[i + 3] = 255
      }
    }
  }
  return out
}

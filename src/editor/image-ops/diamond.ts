// Pure diamond fill (parity: a diamond shape primitive without the canvas).
// Fills an axis-aligned diamond into a transparent RGBA buffer using
// integer-lattice arithmetic. Pure data; no canvas.

/** Fill an axis-aligned diamond centred at (cx,cy) with semi-axes rx,ry into
 *  a w*h RGBA buffer (inside: colour at alpha 255; outside: fully transparent);
 *  null for non-positive dimensions or semi-axes. Semi-axes are absolute values
 *  floored to integers; the centre and axis endpoints are always inside. */
export function diamondPixels(w: number, h: number, cx: number, cy: number, rx: number, ry: number, colour: readonly [number, number, number]): Uint8ClampedArray | null {
  const sw = Math.floor(w), sh = Math.floor(h)
  const ccx = Math.floor(cx), ccy = Math.floor(cy)
  const arx = Math.floor(Math.abs(rx)), ary = Math.floor(Math.abs(ry))
  if (!(sw > 0 && sh > 0 && arx > 0 && ary > 0)) return null
  const out = new Uint8ClampedArray(sw * sh * 4)
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const dx = Math.abs(x - ccx), dy = Math.abs(y - ccy)
      if (dx * ary + dy * arx <= arx * ary) {
        const i = (y * sw + x) * 4
        out[i] = colour[0]; out[i + 1] = colour[1]; out[i + 2] = colour[2]; out[i + 3] = 255
      }
    }
  }
  return out
}

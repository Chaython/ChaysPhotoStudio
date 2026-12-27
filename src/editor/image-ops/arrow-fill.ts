// Pure arrow fill (parity: a right-pointing arrow shape without the canvas).
// Fills a shaft rectangle and triangular head into a transparent RGBA buffer
// using integer-lattice arithmetic. Pure data; no canvas.

/** Fill a right-pointing arrow centred at (cx,cy): a shaft rectangle extending
 *  `length` pixels left from the centre with half-height 1, plus a triangular
 *  head with vertices (cx,cy-headWidth), (cx+length,cy), (cx,cy+headWidth).
 *  Inside either region gets `colour` at alpha 255; outside remains transparent;
 *  null for non-positive dimensions, length, or headWidth. */
export function arrowFillPixels(w: number, h: number, cx: number, cy: number, length: number, headWidth: number, colour: readonly [number, number, number]): Uint8ClampedArray | null {
  const sw = Math.floor(w), sh = Math.floor(h)
  const ccx = Math.floor(cx), ccy = Math.floor(cy)
  const len = Math.floor(length), hw = Math.floor(headWidth)
  if (!(sw > 0 && sh > 0 && len > 0 && hw > 0)) return null
  const ax0 = ccx, ay0 = ccy - hw, bx0 = ccx + len, by0 = ccy, cx0 = ccx, cy0 = ccy + hw
  const orient = (ax: number, ay: number, bx: number, by: number, px: number, py: number) =>
    (bx - ax) * (py - ay) - (by - ay) * (px - ax)
  const area = orient(ax0, ay0, bx0, by0, cx0, cy0)
  if (area === 0) return null
  const out = new Uint8ClampedArray(sw * sh * 4)
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const inShaft = x >= ccx - len && x <= ccx && Math.abs(y - ccy) <= 1
      let inHead = false
      if (!inShaft) {
        const e1 = orient(ax0, ay0, bx0, by0, x, y)
        const e2 = orient(bx0, by0, cx0, cy0, x, y)
        const e3 = orient(cx0, cy0, ax0, ay0, x, y)
        inHead = area > 0
          ? (e1 >= 0 && e2 >= 0 && e3 >= 0)
          : (e1 <= 0 && e2 <= 0 && e3 <= 0)
      }
      if (inShaft || inHead) {
        const i = (y * sw + x) * 4
        out[i] = colour[0]; out[i + 1] = colour[1]; out[i + 2] = colour[2]; out[i + 3] = 255
      }
    }
  }
  return out
}

// Pure separations overprint preview (parity row 206 — "overprint preview",
// alongside the per-pixel overprintCombine primitive). Composites an over
// plate layer onto base plates: overprint pixels sum per-channel densities
// (capped at 255), knockout pixels replace the base. Pure data; no canvas.
import type { CmykPlates } from './separations'

/** Composite over plates onto base plates for a separations preview.
 *  `overprintMask` nonzero marks overprint pixels (densities sum, capped);
 *  zero marks knockout (the over layer replaces the base). Omitted mask
 *  means every pixel overprints; mask pixels beyond its length knock out.
 *  Non-positive pixel count yields empty plates. */
export function compositeOverprintPlates(
  base: CmykPlates, over: CmykPlates, pixelCount: number, overprintMask?: Uint8Array,
): CmykPlates {
  const n = pixelCount > 0 ? pixelCount : 0
  const c = new Uint8Array(n), m = new Uint8Array(n)
  const y = new Uint8Array(n), k = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    const overprint = overprintMask ? (overprintMask[i] ?? 0) !== 0 : true
    if (overprint) {
      c[i] = Math.min(255, base.c[i] + over.c[i])
      m[i] = Math.min(255, base.m[i] + over.m[i])
      y[i] = Math.min(255, base.y[i] + over.y[i])
      k[i] = Math.min(255, base.k[i] + over.k[i])
    } else {
      c[i] = over.c[i]; m[i] = over.m[i]; y[i] = over.y[i]; k[i] = over.k[i]
    }
  }
  return { c, m, y, k }
}

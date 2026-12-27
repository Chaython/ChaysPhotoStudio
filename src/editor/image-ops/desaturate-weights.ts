// Pure per-channel desaturate weights (parity line 71 — "per-channel
// desaturate weights"). Computes a weighted luminance from per-channel
// weights (Rec.709 by default) and blends each pixel toward that grey by
// `amount`. Pure data; no canvas (the adjustment layer is PixelImage-bound).

export type DesaturateWeights = [number, number, number]

/** Rec.709 luminance weights (the adjustment layer's default neutral). */
export const REC709_WEIGHTS: DesaturateWeights = [0.2126, 0.7152, 0.0722]

/** Weighted luminance: (wr*r + wg*g + wb*b) / (wr+wg+wb); 0 for a zero-sum
 *  weight set. */
export function weightedLuminance(
  r: number, g: number, b: number, weights: DesaturateWeights = REC709_WEIGHTS,
): number {
  const sum = weights[0] + weights[1] + weights[2]
  if (!(sum > 0)) return 0
  return (weights[0] * r + weights[1] * g + weights[2] * b) / sum
}

/** Desaturate one pixel toward its weighted luminance by `amount` clamped
 *  0..1: amount 0 leaves the pixel unchanged, amount 1 yields full grey. */
export function desaturatePixel(
  r: number, g: number, b: number, amount: number,
  weights: DesaturateWeights = REC709_WEIGHTS,
): [number, number, number] {
  const a = Math.max(0, Math.min(1, amount))
  const y = weightedLuminance(r, g, b, weights)
  return [r + (y - r) * a, g + (y - g) * a, b + (y - b) * a]
}

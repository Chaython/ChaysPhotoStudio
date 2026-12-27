// Pure mask feathering for vector/raster mask edges (parity line 182).
// Composes the pure image-ops helpers (maskToFloat + gaussianBlurChannel) so
// feathering is a reusable, fixture-tested primitive instead of a private
// selection-tool detail. Pure math; no canvas.
import { maskToFloat } from '../image-ops/blur'
import { gaussianBlurChannel } from '../image-ops/core'

/** Gaussian-feather a mask alpha array (0..255), returning a new array.
 *  radius < 0.5 returns the input untouched; otherwise every pixel is blurred
 *  with a Gaussian of the given sigma and rescaled to 0..255. */
export function featherMaskPixels(
  mask: Uint8ClampedArray, w: number, h: number, radius: number,
): Uint8ClampedArray {
  if (radius < 0.5) return mask
  const f = maskToFloat(mask)
  const blurred = gaussianBlurChannel(f, w, h, radius)
  const out = new Uint8ClampedArray(mask.length)
  for (let i = 0; i < mask.length; i++) out[i] = blurred[i] * 255
  return out
}

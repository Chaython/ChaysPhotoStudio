// Pure source-over alpha compositing (parity: layer compositing without the
// canvas). Composites a source RGBA buffer over a destination buffer of the
// same size with the standard Porter-Duff source-over operator. Pure data;
// no canvas.

/** Source-over composite of `src` over `dst` (both RGBA, equal length);
 *  returns a new buffer. Null when the lengths differ or are not a multiple
 *  of 4. Fully opaque src yields src; fully transparent src yields dst. */
export function compositeOver(src: Uint8ClampedArray, dst: Uint8ClampedArray): Uint8ClampedArray | null {
  if (src.length !== dst.length || src.length % 4 !== 0) return null
  const out = new Uint8ClampedArray(dst.length)
  for (let i = 0; i < src.length; i += 4) {
    const sa = src[i + 3] / 255
    const da = dst[i + 3] / 255
    const oa = sa + da * (1 - sa)
    if (oa <= 0) { out[i] = 0; out[i + 1] = 0; out[i + 2] = 0; out[i + 3] = 0; continue }
    out[i] = (src[i] * sa + dst[i] * da * (1 - sa)) / oa
    out[i + 1] = (src[i + 1] * sa + dst[i + 1] * da * (1 - sa)) / oa
    out[i + 2] = (src[i + 2] * sa + dst[i + 2] * da * (1 - sa)) / oa
    out[i + 3] = oa * 255
  }
  return out
}

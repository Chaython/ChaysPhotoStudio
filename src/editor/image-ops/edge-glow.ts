// Pure HDR edge-glow pass (parity line 70 — "separate edge-glow pass").
// Detects luminance edges with a 3x3 Sobel magnitude, blurs the edge mask
// by a box radius and adds strength * mask to every pixel's RGB, so edges
// bloom outward. Operates on Float32Array RGBA buffers; pure data, no
// canvas.

export interface EdgeGlowOptions {
  /** Glow strength multiplier; 0 leaves the buffer unchanged. */
  strength?: number
  /** Box-blur radius in pixels for the edge mask; 0 = glow only on edges. */
  radius?: number
}

/** Sobel luminance-edge magnitude per pixel (length w*h); empty for
 *  non-positive dimensions. */
export function sobelEdgeMagnitude(pixels: Float32Array, width: number, height: number): Float32Array {
  const w = Math.floor(width), h = Math.floor(height)
  if (!(w > 0 && h > 0)) return new Float32Array(0)
  const lum = new Float32Array(w * h)
  for (let i = 0; i < w * h; i++) lum[i] = 0.2126 * pixels[i * 4] + 0.7152 * pixels[i * 4 + 1] + 0.0722 * pixels[i * 4 + 2]
  const out = new Float32Array(w * h)
  const at = (x: number, y: number) => lum[Math.max(0, Math.min(h - 1, y)) * w + Math.max(0, Math.min(w - 1, x))]
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const gx = at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)
        - at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1)
      const gy = at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)
        - at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1)
      out[y * w + x] = Math.sqrt(gx * gx + gy * gy)
    }
  }
  return out
}

/** Box-blur `mask` with radius r (0 = identity); clamped at the borders. */
export function boxBlurMask(mask: Float32Array, width: number, height: number, radius: number): Float32Array {
  const w = Math.floor(width), h = Math.floor(height)
  if (!(w > 0 && h > 0)) return new Float32Array(0)
  const r = Math.max(0, Math.floor(radius))
  if (r === 0) return mask.slice()
  const out = new Float32Array(w * h)
  const span = 2 * r + 1
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          sum += mask[Math.max(0, Math.min(h - 1, y + dy)) * w + Math.max(0, Math.min(w - 1, x + dx))]
        }
      }
      out[y * w + x] = sum / (span * span)
    }
  }
  return out
}

/** Add strength * blurred-edge-mask to every pixel's RGB (alpha untouched),
 *  clamped to 0..1; returns a new buffer. strength 0 yields a copy. */
export function applyEdgeGlow(pixels: Float32Array, width: number, height: number, opts: EdgeGlowOptions = {}): Float32Array {
  const w = Math.floor(width), h = Math.floor(height)
  if (!(w > 0 && h > 0)) return new Float32Array(0)
  const strength = opts.strength ?? 0
  const radius = opts.radius ?? 0
  const out = pixels.slice()
  if (!(strength > 0)) return out
  const mask = boxBlurMask(sobelEdgeMagnitude(pixels, w, h), w, h, radius)
  for (let i = 0; i < w * h; i++) {
    const glow = strength * mask[i]
    for (let c = 0; c < 3; c++) out[i * 4 + c] = Math.max(0, Math.min(1, out[i * 4 + c] + glow))
  }
  return out
}

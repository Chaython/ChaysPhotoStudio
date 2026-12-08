import assert from 'node:assert/strict'
import { traceRasterToPaths } from '../src/editor/image-ops/vector-trace'

function raster(width: number, height: number, fill = 255) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = fill
    data[i * 4 + 3] = 255
  }
  return { width, height, data }
}
function rect(image: ReturnType<typeof raster>, x: number, y: number, w: number, h: number, value = 0) {
  for (let py = y; py < y + h; py++) for (let px = x; px < x + w; px++) {
    const i = (py * image.width + px) * 4
    image.data[i] = image.data[i + 1] = image.data[i + 2] = value
  }
}
function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`Vector trace validation failed: ${message}`)
}

// Two disconnected ink regions become two independent, closed editable paths.
const twoShapes = raster(40, 24)
rect(twoShapes, 3, 4, 10, 8)
rect(twoShapes, 25, 6, 8, 12)
const separated = traceRasterToPaths(twoShapes, { threshold: 127, minArea: 4, simplify: 0 })
check(separated.paths.length === 2, 'separate components must remain separate paths')
check(separated.paths.every(path => path.anchors.length >= 4), 'each contour must contain editable anchors')
check(separated.paths.every(path => path.anchors.every(a => Number.isFinite(a.x) && Number.isFinite(a.y))), 'anchors must be finite')

// A ring creates an outer contour and a reversed inner contour (hole).
const ring = raster(24, 24)
rect(ring, 3, 3, 18, 18)
rect(ring, 8, 8, 8, 8, 255)
const ringResult = traceRasterToPaths(ring, { threshold: 127, minArea: 4, simplify: 0 })
check(ringResult.paths.length === 2, 'ring must retain its inner contour')
check(ringResult.paths.some(path => path.isHole), 'inner contour must be marked as a hole')
check(ringResult.paths.some(path => !path.isHole), 'outer contour must be marked as an outer boundary')

// Diagonal contact must not merge independent 4-connected pixels.
const diagonal = raster(4, 4)
rect(diagonal, 0, 0, 1, 1)
rect(diagonal, 1, 1, 1, 1)
const diagonalResult = traceRasterToPaths(diagonal, { threshold: 127, minArea: 0, simplify: 0 })
check(diagonalResult.paths.length === 2, 'diagonal-only contact must remain separate')

// Light foreground mode, alpha exclusion and auto-threshold are deterministic.
const light = raster(12, 12, 0)
rect(light, 4, 4, 4, 4, 255)
const lightResult = traceRasterToPaths(light, { darkForeground: false, minArea: 1 })
check(lightResult.paths.length === 1, 'light-on-dark mode must trace the light component')
check(Math.abs(Math.abs(lightResult.paths[0].area) - 16) <= 1,
  'light-on-dark mode must trace only the light component, not the black background')
check(lightResult.paths[0].anchors.every(a => a.x >= 4 && a.x <= 8 && a.y >= 4 && a.y <= 8),
  'light-on-dark anchors must stay on the light component')
check(lightResult.threshold >= 0 && lightResult.threshold <= 255, 'auto threshold must be a byte value')

const transparent = raster(8, 8)
rect(transparent, 2, 2, 4, 4, 0)
for (let y = 2; y < 6; y++) for (let x = 2; x < 6; x++) transparent.data[(y * 8 + x) * 4 + 3] = 0
check(traceRasterToPaths(transparent, { threshold: 127, minArea: 0 }).paths.length === 0,
  'fully transparent foreground must be ignored')

assert.throws(() => traceRasterToPaths(raster(8, 8), { maxPixels: 16 }), /limited to/)
const noisy = raster(8, 8)
for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if ((x + y) % 2 === 0) rect(noisy, x, y, 1, 1)
assert.throws(() => traceRasterToPaths(noisy, { threshold: 127, minArea: 0, maxEdges: 8 }), /complexity limit/)
assert.throws(() => traceRasterToPaths({ width: 1, height: 1, data: new Uint8ClampedArray(3) }), /data length/)
console.log('Raster-to-editable-vector tracing: OK')

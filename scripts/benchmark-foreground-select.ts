import fs from 'node:fs/promises'
import path from 'node:path'
import { performance } from 'node:perf_hooks'
import sharp from 'sharp'
import { segmentForegroundGraphCut } from '../src/editor/image-ops/foreground-graphcut'

type Plane = { data: Uint8Array; width: number; height: number }

async function readPlane(file: string): Promise<Plane> {
  const { data, info } = await sharp(file).removeAlpha().greyscale().raw().toBuffer({ resolveWithObject: true })
  return { data: new Uint8Array(data), width: info.width, height: info.height }
}

async function readImage(file: string): Promise<ImageData> {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  return { width: info.width, height: info.height, data: new Uint8ClampedArray(data) } as ImageData
}

function assertSameSize(name: string, plane: Plane, width: number, height: number): void {
  if (plane.width !== width || plane.height !== height) {
    throw new Error(`${name} is ${plane.width}x${plane.height}; expected ${width}x${height}`)
  }
}

function measure(predicted: Uint8ClampedArray, expected: Uint8Array) {
  let absolute = 0
  let squared = 0
  let intersection = 0
  let union = 0
  let truePositive = 0
  let falsePositive = 0
  let falseNegative = 0
  for (let i = 0; i < expected.length; i++) {
    const a = predicted[i] / 255
    const b = expected[i] / 255
    const delta = Math.abs(a - b)
    absolute += delta
    squared += delta * delta
    const p = predicted[i] >= 128
    const g = expected[i] >= 128
    if (p && g) { intersection++; truePositive++ }
    if (p || g) union++
    if (p && !g) falsePositive++
    if (!p && g) falseNegative++
  }
  let gradientError = 0
  let gradientSamples = 0
  const width = Math.sqrt(expected.length)
  void width
  return {
    sadPerPixel: absolute / expected.length,
    mse: squared / expected.length,
    iou: intersection / Math.max(1, union),
    precision: truePositive / Math.max(1, truePositive + falsePositive),
    recall: truePositive / Math.max(1, truePositive + falseNegative),
    gradientError,
    gradientSamples,
  }
}

function gradientMae(predicted: Uint8ClampedArray, expected: Uint8Array, width: number, height: number): number {
  let error = 0
  let samples = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      if (x + 1 < width) {
        error += Math.abs((predicted[i + 1] - predicted[i]) - (expected[i + 1] - expected[i])) / 255
        samples++
      }
      if (y + 1 < height) {
        error += Math.abs((predicted[i + width] - predicted[i]) - (expected[i + width] - expected[i])) / 255
        samples++
      }
    }
  }
  return error / Math.max(1, samples)
}

async function runSample(directory: string) {
  const files = {
    image: path.join(directory, 'image.png'),
    alpha: path.join(directory, 'alpha.png'),
    foreground: path.join(directory, 'foreground.png'),
    background: path.join(directory, 'background.png'),
  }
  const [image, alpha, foreground, background] = await Promise.all([
    readImage(files.image),
    readPlane(files.alpha),
    readPlane(files.foreground),
    readPlane(files.background),
  ])
  for (const [name, plane] of [['alpha', alpha], ['foreground', foreground], ['background', background]] as const) {
    assertSameSize(name, plane, image.width, image.height)
  }
  const regionPath = path.join(directory, 'region.png')
  let region: Uint8ClampedArray
  try {
    const plane = await readPlane(regionPath)
    assertSameSize('region', plane, image.width, image.height)
    region = Uint8ClampedArray.from(plane.data)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    region = new Uint8ClampedArray(image.width * image.height).fill(255)
  }
  const foregroundSeeds = Uint8Array.from(foreground.data, value => value >= 128 ? 1 : 0)
  const backgroundSeeds = Uint8Array.from(background.data, value => value >= 128 ? 1 : 0)
  const started = performance.now()
  const result = segmentForegroundGraphCut(image, region, foregroundSeeds, backgroundSeeds, 1)
  const elapsedMs = performance.now() - started
  if (!result) throw new Error('Graph cut returned null; check that both seed masks contain painted pixels')
  const metrics = measure(result, alpha.data)
  metrics.gradientError = gradientMae(result, alpha.data, image.width, image.height)
  return {
    sample: path.basename(directory),
    width: image.width,
    height: image.height,
    elapsedMs: Number(elapsedMs.toFixed(2)),
    ...Object.fromEntries(Object.entries(metrics).map(([key, value]) => [key, Number(value.toFixed(6))])),
  }
}

const root = process.argv[2]
if (!root) {
  console.error('Usage: bun run foreground-benchmark -- <dataset-directory>')
  console.error('Each child sample folder requires image.png, alpha.png, foreground.png, background.png; region.png is optional.')
  process.exit(2)
}
const entries = await fs.readdir(root, { withFileTypes: true })
const directories = entries.filter(entry => entry.isDirectory()).map(entry => path.join(root, entry.name)).sort()
if (!directories.length) throw new Error(`No sample subdirectories found in ${root}`)
const results = []
for (const directory of directories) results.push(await runSample(directory))
const aggregate = results.reduce((sum, item) => {
  for (const key of ['sadPerPixel', 'mse', 'iou', 'precision', 'recall', 'gradientError', 'elapsedMs'] as const) {
    sum[key] = (sum[key] ?? 0) + item[key]
  }
  return sum
}, {} as Record<string, number>)
for (const key of Object.keys(aggregate)) aggregate[key] /= results.length
console.log(JSON.stringify({
  benchmark: 'foreground-select real-image corpus',
  samples: results.length,
  averages: Object.fromEntries(Object.entries(aggregate).map(([key, value]) => [key, Number(value.toFixed(6))])),
  results,
}, null, 2))

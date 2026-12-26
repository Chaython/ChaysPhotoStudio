import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'

const width = 48
const height = 40
const rgba = Buffer.alloc(width * height * 4)
const alpha = Buffer.alloc(width * height)
const foreground = Buffer.alloc(width * height)
const background = Buffer.alloc(width * height)
const region = Buffer.alloc(width * height, 255)

for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
    const i = y * width + x
    const p = i * 4
    const inside = x >= 12 && x <= 35 && y >= 9 && y <= 30
    rgba[p] = inside ? 210 : 22
    rgba[p + 1] = inside ? 48 : 76
    rgba[p + 2] = inside ? 32 : 190
    rgba[p + 3] = 255
    alpha[i] = inside ? 255 : 0
    if (x >= 20 && x <= 27 && y >= 16 && y <= 23) foreground[i] = 255
    if (x <= 5 || x >= 42 || y <= 3 || y >= 36) background[i] = 255
  }
}

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'chays-foreground-benchmark-'))
try {
  const sample = path.join(root, 'rectangle')
  await fs.mkdir(sample)
  await Promise.all([
    sharp(rgba, { raw: { width, height, channels: 4 } }).png().toFile(path.join(sample, 'image.png')),
    sharp(alpha, { raw: { width, height, channels: 1 } }).png().toFile(path.join(sample, 'alpha.png')),
    sharp(foreground, { raw: { width, height, channels: 1 } }).png().toFile(path.join(sample, 'foreground.png')),
    sharp(background, { raw: { width, height, channels: 1 } }).png().toFile(path.join(sample, 'background.png')),
    sharp(region, { raw: { width, height, channels: 1 } }).png().toFile(path.join(sample, 'region.png')),
  ])

  const result = spawnSync(process.execPath, [
    '--import', './scripts/runner.mjs', '--experimental-strip-types', 'scripts/benchmark-foreground-select.ts', root,
  ], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr || 'benchmark command should exit successfully')
  const report = JSON.parse(result.stdout)
  assert.equal(report.samples, 1)
  assert.equal(report.results[0].sample, 'rectangle')
  assert.ok(report.results[0].iou > 0.95, 'synthetic rectangle should be segmented accurately')
  assert.ok(report.results[0].sadPerPixel < 0.05, 'synthetic alpha matte should be recovered accurately')
  assert.ok(report.results[0].gradientError >= 0, 'gradient metric should be reported')
  assert.ok(report.results[0].elapsedMs >= 0, 'elapsed time should be reported')
  console.log('Foreground Select benchmark: PNG loading, scribble masks, alpha metrics, gradient metrics and CLI output passed')
} finally {
  await fs.rm(root, { recursive: true, force: true })
}

// Headless validation of mask rasterization in
// src/editor/engine/mask-rasterize.ts — parity line 182 follow-through.
import assert from "node:assert/strict"
import { rasterizePolygonMask, rasterizeSmoothedPolygonMask } from "../src/editor/engine/mask-rasterize"

const square = [{ x: 2, y: 2 }, { x: 18, y: 2 }, { x: 18, y: 18 }, { x: 2, y: 18 }]

// --- square fill: interior opaque, exterior zero ---
{
  const mask = rasterizePolygonMask(square, 20, 20)
  assert.strictEqual(mask.length, 400, "buffer size")
  assert.strictEqual(mask[10 * 20 + 10], 255, "interior filled")
  assert.strictEqual(mask[0], 0, "exterior zero")
  assert.strictEqual(mask[19 * 20 + 19], 0, "far corner zero")
}

// --- even-odd parity: bowtie crossing region is empty ---
{
  const bowtie = [{ x: 2, y: 8 }, { x: 18, y: 12 }, { x: 18, y: 8 }, { x: 2, y: 12 }]
  const mask = rasterizePolygonMask(bowtie, 20, 20)
  assert.strictEqual(mask[10 * 20 + 10], 0, "crossing region hollow (even-odd)")
  assert.strictEqual(mask[10 * 20 + 4], 255, "lobe filled")
}

// --- chaikin smoothing rounds corners ---
{
  const smoothed = rasterizeSmoothedPolygonMask(square, 20, 20, { smoothIterations: 2 })
  assert.strictEqual(smoothed[2 * 20 + 2], 0, "corner cut by smoothing")
  assert.strictEqual(smoothed[10 * 20 + 10], 255, "interior still filled")
}

// --- feather softens edges ---
{
  const feathered = rasterizeSmoothedPolygonMask(square, 20, 20, { featherRadius: 2 })
  assert.strictEqual(feathered[10 * 20 + 10], 255, "interior opaque")
  assert.ok(feathered[2 * 20 + 2] > 0 && feathered[2 * 20 + 2] < 255, "edge softened")
  const plain = rasterizeSmoothedPolygonMask(square, 20, 20, { featherRadius: 0.4 })
  assert.deepStrictEqual(plain, rasterizePolygonMask(square, 20, 20), "radius < 0.5 is identity")
}

// --- invalid geometry guards ---
{
  assert.strictEqual(rasterizePolygonMask(square, 0, 10).length, 0, "zero width empty")
  assert.strictEqual(rasterizePolygonMask(square, 20, -1).length, 0, "negative height empty")
  assert.strictEqual(rasterizePolygonMask([{ x: 0, y: 0 }, { x: 1, y: 1 }], 4, 4).every(v => v === 0), true, "two points zero mask")
  assert.strictEqual(rasterizePolygonMask([{ x: 0, y: 0 }, { x: Number.NaN, y: 1 }, { x: 2, y: 2 }], 4, 4).every(v => v === 0), true, "non-finite zero mask")
}

console.log("mask rasterize: even-odd fill, chaikin corner cutting, feather softening and guards verified.")

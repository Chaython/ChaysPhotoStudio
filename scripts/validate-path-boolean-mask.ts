// Headless validation of path boolean mask operations in
// src/editor/engine/path-boolean-mask.ts — parity line 196 follow-through.
import assert from "node:assert/strict"
import { applyPathBooleanMask } from "../src/editor/engine/path-boolean-mask"

function mask(values: number[]): Uint8ClampedArray {
  return new Uint8ClampedArray(values)
}

// --- union takes the max ---
{
  const out = applyPathBooleanMask(mask([0, 255, 100]), mask([0, 128, 50]), "union")
  assert.ok(out)
  assert.deepStrictEqual(Array.from(out!), [0, 255, 100], "union max")
}

// --- subtract scales by the inverse of b ---
{
  const out = applyPathBooleanMask(mask([255, 200, 100]), mask([255, 100, 0]), "subtract")
  assert.ok(out)
  assert.strictEqual(out![0], 0, "full subtract")
  assert.strictEqual(out![1], 122, "200*(155/255) rounds to 122")
  assert.strictEqual(out![2], 100, "subtracting nothing keeps a")
  const half = applyPathBooleanMask(mask([255]), mask([128]), "subtract")
  assert.strictEqual(half![0], 127, "half-alpha subtract")
}

// --- intersect takes the min ---
{
  const out = applyPathBooleanMask(mask([255, 100, 30]), mask([128, 200, 0]), "intersect")
  assert.deepStrictEqual(Array.from(out!), [128, 100, 0], "intersect min")
}

// --- exclude is the absolute difference ---
{
  const out = applyPathBooleanMask(mask([100, 255, 30]), mask([30, 255, 100]), "exclude")
  assert.deepStrictEqual(Array.from(out!), [70, 0, 70], "exclude absolute difference")
}

// --- guards ---
{
  assert.strictEqual(applyPathBooleanMask(mask([1]), mask([1, 2]), "union"), null, "size mismatch")
  assert.strictEqual(applyPathBooleanMask(new Uint8ClampedArray(0), mask([1]), "union"), null, "empty a")
  assert.strictEqual(applyPathBooleanMask(mask([1]), new Uint8ClampedArray(0), "subtract"), null, "empty b")
}

console.log("path boolean mask: union, subtract, intersect, exclude and guards verified.")

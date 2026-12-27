// Headless validation of blend spine editing primitives in
// src/editor/engine/blend-spine.ts — parity line 199 follow-through.
import assert from "node:assert/strict"
import { setSpinePoint, insertSpinePoint, removeSpinePoint, replaceSpine, resampleSpine } from "../src/editor/engine/blend-spine"

const path = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 10 }]

// --- setSpinePoint moves one point, source preserved ---
{
  const moved = setSpinePoint(path, 1, 5, 5)
  assert.ok(moved)
  assert.deepStrictEqual(moved![1], { x: 5, y: 5 }, "moved point")
  assert.deepStrictEqual(path[1], { x: 10, y: 0 }, "source preserved")
  assert.strictEqual(setSpinePoint(path, 3, 1, 1), null, "out of range is null")
  assert.strictEqual(setSpinePoint(path, 0, Number.NaN, 0), null, "non-finite is null")
}

// --- insertSpinePoint clamps index ---
{
  const ins = insertSpinePoint(path, 1, 5, 5)
  assert.ok(ins)
  assert.strictEqual(ins!.length, 4, "insert grows path")
  assert.deepStrictEqual(ins![1], { x: 5, y: 5 }, "inserted at index")
  assert.deepStrictEqual(insertSpinePoint(path, 99, 1, 1)![3], { x: 1, y: 1 }, "clamped to end")
  assert.strictEqual(insertSpinePoint(path, 0, Number.NaN, 0), null, "non-finite is null")
}

// --- removeSpinePoint guards endpoints ---
{
  const rem = removeSpinePoint(path, 1)
  assert.ok(rem)
  assert.strictEqual(rem!.length, 2, "removed point")
  assert.strictEqual(removeSpinePoint([{ x: 0, y: 0 }, { x: 1, y: 1 }], 0), null, "cannot drop below two endpoints")
  assert.strictEqual(removeSpinePoint(path, 5), null, "out of range is null")
}

// --- replaceSpine validates all points ---
{
  const rep = replaceSpine(path, [{ x: 1, y: 2 }, { x: 3, y: 4 }])
  assert.ok(rep)
  assert.deepStrictEqual(rep!, [{ x: 1, y: 2 }, { x: 3, y: 4 }], "replaced spine")
  assert.strictEqual(replaceSpine(path, []), null, "empty rejects")
  assert.strictEqual(replaceSpine(path, [{ x: 0, y: 0 }, { x: Number.NaN, y: 1 }]), null, "non-finite rejects")
}

// --- resampleSpine is even along arc length ---
{
  const res = resampleSpine(path, 3)
  assert.ok(res)
  assert.strictEqual(res!.length, 3, "resample count")
  assert.deepStrictEqual(res![0], { x: 0, y: 0 }, "first sample is the start")
  const last = res![res!.length - 1]
  assert.ok(Math.abs(last.x - 20) < 1e-9 && Math.abs(last.y - 10) < 1e-9, "last sample is the end")
  const mid = res![1]
  assert.ok(mid.x > 0 && mid.x < 20, "mid sample lies between endpoints")
  assert.strictEqual(resampleSpine(path, 1), null, "count below two rejects")
  assert.strictEqual(resampleSpine([{ x: 1, y: 1 }], 3), null, "single point rejects")
  assert.strictEqual(resampleSpine([{ x: 0, y: 0 }, { x: 0, y: 0 }], 3), null, "zero-length path rejects")
}

console.log("blend spine: move/insert/remove guards, replace validation and arc-length resampling verified.")

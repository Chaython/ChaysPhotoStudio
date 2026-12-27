// Headless validation of scene-timeline management in
// src/editor/engine/scene-timeline.ts — parity line 210 follow-through.
import assert from "node:assert/strict"
import { buildSceneTimeline, activeSceneIndex, sceneProgress } from "../src/editor/engine/scene-timeline"

const tl = buildSceneTimeline([
  { id: "a", duration: 2 },
  { id: "b", duration: 3 },
  { id: "c", duration: 5 },
])!

// --- build ---
assert.strictEqual(tl.totalDuration, 10)
assert.deepStrictEqual(tl.starts, [0, 2, 5])

// --- active scene index with clamping ---
assert.strictEqual(activeSceneIndex(tl, 0), 0)
assert.strictEqual(activeSceneIndex(tl, 1.9), 0)
assert.strictEqual(activeSceneIndex(tl, 2), 1)
assert.strictEqual(activeSceneIndex(tl, 4.9), 1)
assert.strictEqual(activeSceneIndex(tl, 5), 2)
assert.strictEqual(activeSceneIndex(tl, 9.9), 2)
assert.strictEqual(activeSceneIndex(tl, 10), 2, "clamp high")
assert.strictEqual(activeSceneIndex(tl, -1), 0, "clamp low")
assert.strictEqual(activeSceneIndex(tl, NaN), 0, "NaN time")

// --- progress within scene ---
assert.strictEqual(sceneProgress(tl, 1), 0.5)
assert.strictEqual(sceneProgress(tl, 3.5), 0.5)
assert.strictEqual(sceneProgress(tl, 7.5), 0.5)
assert.strictEqual(sceneProgress(tl, 0), 0)

// --- guards ---
assert.strictEqual(buildSceneTimeline([]), null, "empty")
assert.strictEqual(buildSceneTimeline([{ id: "x", duration: 0 }]), null, "zero duration")
assert.strictEqual(buildSceneTimeline([{ id: "x", duration: -1 }]), null, "negative duration")

console.log("scene timeline: build, active index, progress and guards verified.")

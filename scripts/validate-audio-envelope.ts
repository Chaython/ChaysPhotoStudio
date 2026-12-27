// Headless validation of audio envelope/onset primitives in
// src/editor/engine/audio-envelope.ts — parity line 210 follow-through.
import assert from "node:assert/strict"
import { computeRmsEnvelope, detectOnsetPeaks } from "../src/editor/engine/audio-envelope"

// --- RMS envelope ---
{
  const env = computeRmsEnvelope([3, 4], 2)
  assert.strictEqual(env.length, 1)
  assert.ok(Math.abs(env[0] - Math.sqrt(12.5)) < 1e-9, "rms of 3,4")
  const env2 = computeRmsEnvelope([0, 0, 5, 5], 2)
  assert.deepStrictEqual(env2, [0, 5], "silent then loud window")
  assert.deepStrictEqual(computeRmsEnvelope([], 4), [], "empty input")
}

// --- onset peaks ---
{
  assert.deepStrictEqual(detectOnsetPeaks([0, 1, 0, 2, 0]), [1, 3], "two peaks")
  assert.deepStrictEqual(detectOnsetPeaks([0, 2, 2, 0]), [1], "plateau keeps first")
  assert.deepStrictEqual(detectOnsetPeaks([0, 1, 0, 1, 0], 3), [1], "minDistance dedupe")
  assert.deepStrictEqual(detectOnsetPeaks([]), [], "empty envelope")
  assert.deepStrictEqual(detectOnsetPeaks([0, 0, 0]), [], "all silent")
}

// --- envelope feeding onset detection ---
{
  const env = computeRmsEnvelope([0, 0, 8, 8, 0, 0, 6, 6], 2)
  const peaks = detectOnsetPeaks(env)
  assert.deepStrictEqual(peaks, [1, 3], "loud windows are onsets")
}

console.log("audio envelope: RMS windows, onset peaks, dedupe and guards verified.")

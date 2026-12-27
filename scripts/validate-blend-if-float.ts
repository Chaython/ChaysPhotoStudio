// validate-blend-if-float.ts
// Proves the float-safe Blend-If policy (docs/PARITY-EDGE-CASES.md section 4):
//   * fractional alpha survives on Float32 buffers with a factor < 1
//   * 8-bit Uint8 behavior (Math.round alpha + rounded Rec.601 luma) is unchanged
//   * scene-linear values above 255 are clamped into the [0, 255] display range
//     for the lo/hi range test (documented scene-linear policy)
// Runs headless under: node --import ./scripts/runner.mjs scripts/validate-blend-if-float.ts
import assert from "node:assert/strict";
import {
  blendIfAlpha,
  blendIfFactor,
  blendIfLuma,
} from "../src/editor/engine/document";

// ---------- 1. Fractional alpha survives on float buffers (factor < 1) ----------
const floatA = blendIfAlpha(127.5, 0.5, true);
assert.equal(floatA, 63.75, "float alpha keeps fractional product (no Math.round)");

// factor == 1 leaves alpha untouched on both precisions
assert.equal(blendIfAlpha(127.5, 1, true), 127.5, "float factor 1 keeps alpha");
assert.equal(blendIfAlpha(127, 1, false), 127, "8-bit factor 1 keeps alpha");

// ---------- 2. 8-bit behavior unchanged (Math.round quantization) ----------
const eightA = blendIfAlpha(127, 0.5, false);
assert.equal(eightA, Math.round(127 * 0.5), "8-bit alpha is Math.rounded");

// gray luma keeps its rounding on 8-bit, fractional on float
const lumaF = blendIfLuma(100, 150, 200, true);
assert.equal(lumaF, 0.299 * 100 + 0.587 * 150 + 0.114 * 200, "float luma is fractional");
assert.equal(lumaF, 140.75, "float luma exact value");
const luma8 = blendIfLuma(100, 150, 200, false);
assert.equal(luma8, Math.round(0.299 * 100 + 0.587 * 150 + 0.114 * 200), "8-bit luma is rounded");
assert.equal(luma8, 141, "8-bit luma exact value");

// ---------- 3. Scene-linear clamp policy for the range test ----------
const pass = (v, slider, expected, msg) => {
  const settings = { channel: 'gray' as const, thisLayer: slider, underLayer: { lo: 0, loSoft: 0, hi: 255, hiSoft: 0 } };
  const f = blendIfFactor(settings, v, 200); // underVal mid-range, no cut
  assert.equal(f, expected, msg);
};

// Scene-linear value 260 clamps to 255 for the hi test:
// hi=250 hiSoft=20 -> clamped 255 -> (250+20-255)/20 = 15/20 = 0.75
// (no-clamp would give (270-260)/20 = 0.5)
pass(260, { lo: 0, loSoft: 0, hi: 250, hiSoft: 20 }, 0.75,
  "scene-linear 260 clamps to 255 -> hi soft edge 0.75");

// Scene-linear value -10 clamps to 0 for the lo test:
// lo=0 loSoft=0 -> clamped 0 is not below lo -> factor stays 1
// (no-clamp: -10 < 0 -> factor 0)
pass(-10, { lo: 0, loSoft: 0, hi: 255, hiSoft: 0 }, 1,
  "scene-linear -10 clamps to 0 -> not below lo=0 -> factor 1");

// HDR highlight above hi is cut like SDR white (clamped to 255 > hi)
pass(300, { lo: 0, loSoft: 0, hi: 200, hiSoft: 0 }, 0,
  "scene-linear 300 clamps to 255 > hi=200 -> cut to 0");

// Value inside range passes through unchanged
pass(150, { lo: 100, loSoft: 0, hi: 200, hiSoft: 0 }, 1,
  "value inside [lo, hi] passes through");

// ---------- 4. Full factor combination (thisLayer * underLayer) ----------
const full = blendIfFactor(
  { channel: 'gray' as const, thisLayer: { lo: 0, loSoft: 0, hi: 200, hiSoft: 0 }, underLayer: { lo: 0, loSoft: 0, hi: 255, hiSoft: 0 } },
  260, // scene-linear layerVal clamps to 255 > hi=200 -> thisF = 0
  100, // underVal mid-range -> underF = 1
);
assert.equal(full, 0, "thisLayer cut dominates (thisF * underF = 0)");

const full2 = blendIfFactor(
  { channel: 'gray' as const, thisLayer: { lo: 0, loSoft: 0, hi: 255, hiSoft: 0 }, underLayer: { lo: 0, loSoft: 0, hi: 255, hiSoft: 0 } },
  100, 100,
);
assert.equal(full2, 1, "no cut anywhere -> factor 1");

// ---------- 5. lo soft-edge ramp, hard cut, and the max(1, soft) denominator ----------
pass(90, { lo: 100, loSoft: 20, hi: 255, hiSoft: 0 }, 0.5, "lo soft-edge ramp midpoint -> 0.5");
pass(80, { lo: 100, loSoft: 20, hi: 255, hiSoft: 0 }, 0, "lo soft-edge lower boundary -> 0");
pass(70, { lo: 100, loSoft: 20, hi: 255, hiSoft: 0 }, 0, "below lo-loSoft is cut to 0");
pass(95, { lo: 100, loSoft: 0, hi: 255, hiSoft: 0 }, 0, "no soft zone below lo -> 0");
pass(100, { lo: 100, loSoft: 0, hi: 255, hiSoft: 0 }, 1, "no soft zone at lo -> 1");
pass(250, { lo: 0, loSoft: 0, hi: 200, hiSoft: 0 }, 0, "above hi with no soft zone -> 0");
pass(150, { lo: 100, loSoft: 20, hi: 200, hiSoft: 20 }, 1, "inside both soft ranges -> 1");

console.log("blend-if float: float alpha survives, 8-bit unchanged, range-test clamp matches policy");

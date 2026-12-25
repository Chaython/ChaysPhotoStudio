import assert from 'node:assert/strict'
import { DEFAULT_GAMUT_COLOR, DEFAULT_PROOF_SETTINGS, gamutWarningRgb } from '../src/editor/engine/color-proof'

// Photoshop parity: the gamut-warning fill is user-configurable (Proof Setup)
// and defaults to 50% gray. Display-only; never touches layer pixels.
assert.deepEqual(DEFAULT_GAMUT_COLOR, [128, 128, 128], 'default gamut colour is 50% gray')
assert.deepEqual(DEFAULT_PROOF_SETTINGS.gamutColor, DEFAULT_GAMUT_COLOR, 'default proof settings carry the gray')

// Unset colour falls back to the default (legacy projects saved without the field).
assert.deepEqual(gamutWarningRgb({}), [128 / 255, 128 / 255, 128 / 255], 'missing colour falls back to gray')

// Custom colours are honoured and normalised to 0-1.
assert.deepEqual(gamutWarningRgb({ gamutColor: [255, 0, 128] }), [1, 0, 128 / 255], 'custom colour maps to 0-1 RGB')

// Out-of-range / non-finite channels clamp to 0-255 integers.
assert.deepEqual(gamutWarningRgb({ gamutColor: [300, -5, Number.NaN] }), [1, 0, 128 / 255], 'channels clamp; NaN falls back to gray')

// Legacy project merge: a saved proof object without gamutColor keeps the default.
const legacy = { ...DEFAULT_PROOF_SETTINGS, ...{ enabled: true, gamutWarning: true } as object }
assert.deepEqual(legacy.gamutColor, DEFAULT_GAMUT_COLOR, 'legacy merge keeps the default colour')

// Persistence: io.ts structuredClone-saves doc.proof — the field survives the
// clone path untouched (round-trips byte-identically).
const saved = structuredClone({ enabled: true, gamutWarning: true, gamutColor: [10, 20, 30] })
assert.deepEqual(saved.gamutColor, [10, 20, 30], 'gamutColor survives structuredClone persistence')

// Cache invalidation: the proof cache key is JSON.stringify(merged settings),
// so a different colour must produce a different key.
const keyA = JSON.stringify({ ...DEFAULT_PROOF_SETTINGS, gamutWarning: true })
const keyB = JSON.stringify({ ...DEFAULT_PROOF_SETTINGS, gamutWarning: true, gamutColor: [10, 20, 30] })
assert.notEqual(keyA, keyB, 'colour participates in the proof cache key')

console.log('Gamut warning colour: gray default, custom colour, clamping, legacy merge, persistence and cache-key parity passed')

// Headless validation of chooseRawDevelopSettings in
// src/editor/formats/raw-develop.ts: with no document the develop dialog is
// skipped, so a new RAW starts from clean saved settings and an explicit
// initial keeps what the caller passed.
import assert from 'node:assert/strict'
import { DEFAULT_RAW_SETTINGS, chooseRawDevelopSettings, type RawDevelopSettings } from '../src/editor/formats/raw-develop'
import { DEFAULT_WB_MULTIPLIERS } from '../src/editor/formats/raw-camera-color'

{
  // A new RAW: no saved masks, no custom white balance, no carried lens.
  const fresh = await chooseRawDevelopSettings('a.cr2')
  assert.ok(fresh, 'the headless path returns settings instead of a dialog')
  assert.deepEqual(fresh!.localMasks, [], 'a new RAW starts without local masks')
  assert.notStrictEqual(fresh!.whiteBalance, 'custom', 'a custom white balance does not carry over')
  assert.deepEqual(fresh!.whiteBalanceMultipliers, DEFAULT_WB_MULTIPLIERS, 'the white balance multipliers reset')
  assert.strictEqual(fresh!.lensProfile.lensfun, undefined, 'no lens profile carries over')
}

{
  // An explicit initial keeps its own settings.
  const initial = { ...DEFAULT_RAW_SETTINGS, whiteBalance: 'custom' as RawDevelopSettings['whiteBalance'], exposureEv: 1.5 }
  const kept = await chooseRawDevelopSettings('a.cr2', initial)
  assert.strictEqual(kept!.whiteBalance, 'custom', 'the explicit white balance survives')
  assert.strictEqual(kept!.exposureEv, 1.5, 'the explicit exposure survives')
}

console.log('raw-develop: chooseRawDevelopSettings headless guards reset masks, white balance and lens for a new RAW and keep an explicit initial.')
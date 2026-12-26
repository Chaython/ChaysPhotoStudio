// Headless validation of layersToPsd in src/editor/plugins/gimp-psd.ts — a pure
// layer -> PsdLayer mapping (opacity scaled to 0-255, defaults, mask, children
// recursion). The formats/psd.ts writers/readers are covered by the other
// validate-psd-*.ts scripts.
import assert from 'node:assert/strict'
import { layersToPsd, parsePsd } from '../src/editor/plugins/gimp-psd'

// Opacity is scaled to 0-255 and rounded; a mask and children map through.
{
  const out = layersToPsd([{ id: 'a', name: 'L1', opacity: 0.5, mask: { canvas: {}, density: 80, feather: 5 }, children: [{ id: 'b', name: 'L2', opacity: 1 }] }] as never, 100, 50)
  assert.strictEqual(out.length, 1, 'one layer')
  assert.strictEqual(out[0].opacity, 128, 'opacity 0.5 -> 128')
  assert.strictEqual(out[0].blendMode, 'normal', 'default blend mode')
  assert.strictEqual(out[0].mask?.density, 80, 'mask density')
  assert.strictEqual(out[0].mask?.feather, 5, 'mask feather')
  assert.strictEqual(out[0].children?.length, 1, 'one child')
  assert.strictEqual(out[0].children?.[0].opacity, 255, 'child opacity 1 -> 255')
}

// Missing fields fall back to defaults.
{
  const out = layersToPsd([{ id: 'c', name: 'L3' }] as never, 100, 50)
  assert.strictEqual(out[0].opacity, 255, 'default opacity 1 -> 255')
  assert.strictEqual(out[0].type, 'layer', 'default type')
  assert.strictEqual(out[0].mask, undefined, 'no mask')
  assert.strictEqual(out[0].width, 1, 'default width')
}

// A foreign signature is rejected before any header parsing.
await assert.rejects(parsePsd(new ArrayBuffer(30)), /Not a valid PSD file/)

console.log('gimp-psd: layersToPsd opacity scaling, mask, children recursion, defaults and the parsePsd signature rejection verified.')
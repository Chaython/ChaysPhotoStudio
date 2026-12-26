// Headless validation of gimpAvailable in src/editor/plugins/gimp-host.ts. It
// detects the native GIMP bridge (window.chaysPhotoStudio.gimpRuntime); with no
// window in Node it must report false, the correct headless fallback contract.
import assert from 'node:assert/strict'
import { gimpAvailable } from '../src/editor/plugins/gimp-host'

assert.strictEqual(typeof gimpAvailable, 'function', 'gimpAvailable is a function')
assert.strictEqual(gimpAvailable(), false, 'no native bridge headlessly -> unavailable')

console.log('gimp-host: gimpAvailable reports unavailable without a native bridge.')
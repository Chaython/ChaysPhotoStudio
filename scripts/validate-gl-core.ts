// Headless validation of the GPU-toggle state and the shared quad vertex shader
// in src/editor/engine/gl/gl-core.ts. The module is import-free; with no WebGL
// context the renderer reports unavailable even though the toggle stays enabled.
import assert from 'node:assert/strict'
import { glAvailable, setGlEnabled, isGlEnabled, QUAD_VS } from '../src/editor/engine/gl/gl-core'

// The toggle round-trips through isGlEnabled; localStorage is guarded headlessly.
setGlEnabled(true)
assert.strictEqual(isGlEnabled(), true, 'enabled after turning on')
setGlEnabled(false)
assert.strictEqual(isGlEnabled(), false, 'disabled after turning off')

// No WebGL context exists headlessly, so the renderer is unavailable.
assert.strictEqual(glAvailable(), false, 'no GL context headlessly')

// The shared full-screen vertex shader maps clip-space positions to UVs.
assert.strictEqual(typeof QUAD_VS, 'string', 'QUAD_VS is a string')
assert.ok(QUAD_VS.includes('aPos') && QUAD_VS.includes('gl_Position'), 'declares the position attribute and output')

console.log('gl core: GPU toggle round-trip, unavailable headless renderer, and the quad vertex shader verified.')
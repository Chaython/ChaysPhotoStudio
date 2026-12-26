// Headless validation of runPixelOpSync in src/editor/engine/pixel-worker.ts —
// the synchronous pixel-op dispatcher. validate-pixel-data.ts covers the
// separate image-ops/pixel-data.ts helpers. The match-color op requires a source
// image and throws otherwise; other ops dispatch through to image-ops.
import assert from 'node:assert/strict'
import { runPixelOpSync } from '../src/editor/engine/pixel-worker'

const img = { width: 2, height: 2, data: new Uint8ClampedArray(16) } as never

// match-color without a source image throws a documented error.
assert.throws(() => runPixelOpSync(img, { kind: 'match-color' } as never), /match-color requires a source image/, 'match-color needs a source')

// The dispatcher routes filter / adjustment / auto ops without throwing.
{
  runPixelOpSync(img, { kind: 'filter', type: 'blur' } as never)
  runPixelOpSync(img, { kind: 'auto-tone' } as never)
  runPixelOpSync(img, { kind: 'auto-contrast' } as never)
}

console.log('pixel-worker: runPixelOpSync match-color guard and op dispatch verified.')
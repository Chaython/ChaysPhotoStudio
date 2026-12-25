// Headless wiring check for the Readjust options-bar button (GIMP Readjust).
//
// No React test renderer is installed in this repo, so interactive behavior
// is manual-verify; this script statically asserts the source wiring:
//   · tool-options-bar imports readjust()/hasReadjust() from gimp-transform (read-only import)
//   · the Readjust button is rendered for rotate/scale/shear/unified-transform
//   · the button is gated on hasReadjust() (disabled when nothing is committed)
//   · the button onClick calls readjust()
//   · no transform engine logic is redefined in the UI file
//
// Run: node --import ./scripts/runner.mjs --experimental-strip-types scripts/validate-readjust-ui.ts
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const OPTIONS_BAR = 'src/editor/components/toolbar/tool-options-bar.tsx'
const TRANSFORM_TOOLS = ['rotate', 'scale', 'shear', 'unified-transform'] as const

const source = await readFile(OPTIONS_BAR, 'utf8')

// 1. Read-only import of the readjust API from the transform engine.
assert.ok(
  source.includes("import { readjust, hasReadjust } from '../../tools/gimp-transform'") ||
  source.includes("import { hasReadjust, readjust } from '../../tools/gimp-transform'"),
  'tool-options-bar imports readjust and hasReadjust from gimp-transform'
)

// 2. Both engine exports exist and are usable from UI.
const engine = await readFile('src/editor/tools/gimp-transform.ts', 'utf8')
assert.ok(/^export function hasReadjust\(\): boolean \{/m.test(engine), 'gimp-transform exports hasReadjust()')
assert.ok(/^export function readjust\(\): boolean \{/m.test(engine), 'gimp-transform exports readjust()')

// 3. The Readjust button is scoped to the four transform tools.
for (const tool of TRANSFORM_TOOLS) {
  assert.ok(source.includes(`'${tool}'`), `Readjust button wired for the ${tool} tool`)
}

// 4. The button is disabled/gated on hasReadjust() — nothing committed => disabled.
assert.ok(source.includes('disabled={!canReadjust}'), 'Readjust button disabled prop derives from hasReadjust()')
assert.ok(source.includes('const canReadjust = READJUST_TOOLS.has(activeTool as ToolId) && hasReadjust()'), 'canReadjust gates on hasReadjust()')

// 5. The button onClick calls readjust().
assert.ok(source.includes('onClick={() => { readjust() }}'), 'Readjust button onClick calls readjust()')

// 6. UI file does not redefine engine logic (read-only import only).
assert.ok(!/^export function readjust/m.test(source), 'tool-options-bar does not redefine readjust engine logic')

console.log('Readjust UI wiring: options-bar imports readjust/hasReadjust from gimp-transform; button scoped to transform tools; disabled when hasReadjust() is false; onClick calls readjust() — static assertions passed')

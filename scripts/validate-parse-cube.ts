// Headless validation of parseCube (src/editor/image-ops/lut.ts) — the Adobe
// .cube LUT importer (the most common LUT format). Deterministic 3D parsing,
// title fallback, domain normalization, and truncation/size errors. Complements
// validate-lut-formats.ts (which covers .3dl/.look). .cube 3D sizes are 8..65,
// so the identity cube is generated at size 8 (512 rows, red-fastest order).
import assert from 'node:assert/strict'
import { parseCube } from '../src/editor/image-ops/lut'

const NL = String.fromCharCode(10)
function identityCube(name: string): string {
  const N = 8
  const rows: string[] = []
  for (let b = 0; b < N; b++) for (let g = 0; g < N; g++) for (let r = 0; r < N; r++) {
    rows.push((r / (N - 1)) + ' ' + (g / (N - 1)) + ' ' + (b / (N - 1)))
  }
  return ['TITLE "' + name + '"', 'LUT_3D_SIZE 8', ...rows].join(NL)
}

// A size-8 identity cube: table layout idx=(b*N+g)*N+r holds the identity.
{
  const lut = parseCube(identityCube('Identity'), 'identity-test')
  assert.strictEqual(lut.size, 8, 'LUT_3D_SIZE 8 gives an 8-wide cube')
  assert.strictEqual(lut.name, 'identity-test', 'the name parameter wins over the title')
  assert.strictEqual(lut.table.length, 8 * 8 * 8 * 3, 'an 8^3 cube holds 1536 floats')
  assert.ok(Math.abs(lut.table[0]) < 1e-6 && Math.abs(lut.table[1]) < 1e-6 && Math.abs(lut.table[2]) < 1e-6, 'the first node is black')
  assert.ok(Math.abs(lut.table[3] - 1 / 7) < 1e-6, 'the second node steps red by 1/7')
  const last = lut.table.length - 3
  assert.ok(Math.abs(lut.table[last] - 1) < 1e-6 && Math.abs(lut.table[last + 1] - 1) < 1e-6 && Math.abs(lut.table[last + 2] - 1) < 1e-6, 'the last node is white')
}

// With no name parameter, the TITLE line supplies the name.
assert.strictEqual(parseCube(identityCube('From Title'), '').name, 'From Title', 'the title is used when no name is given')

// Domain min/max rescale table values into 0..1: domain [0, 0.5] doubles them.
{
  const rows = new Array(512).fill('0.5 0.25 0.125').join(NL)
  const cube = ['DOMAIN_MIN 0 0 0', 'DOMAIN_MAX 0.5 0.5 0.5', 'LUT_3D_SIZE 8', rows].join(NL)
  const lut = parseCube(cube, 'domain-test')
  assert.ok(Math.abs(lut.table[0] - 1) < 1e-6, 'domain max 0.5 maps 0.5 -> 1')
  assert.ok(Math.abs(lut.table[1] - 0.5) < 1e-6, 'domain max 0.5 maps 0.25 -> 0.5')
  assert.ok(Math.abs(lut.table[2] - 0.25) < 1e-6, 'domain max 0.5 maps 0.125 -> 0.25')
}

// A truncated cube (fewer rows than LUT_3D_SIZE^3) is refused.
assert.throws(() => parseCube('LUT_3D_SIZE 8\n0 0 0\n1 0 0\n', 'short'), /truncated/i, 'a truncated cube throws')

// An unsupported 3D size (< 8) is refused.
assert.throws(() => parseCube('LUT_3D_SIZE 4\n' + new Array(64).fill('0 0 0').join(NL), 'tiny'), /unsupported/i, 'an out-of-range 3D size throws')

// Comment (#) and blank lines are skipped without breaking the row count.
{
  const cube = ['# a comment', '', identityCube('Comments'), '# trailing'].join(NL)
  const lut = parseCube(cube, 'comments-test')
  assert.strictEqual(lut.table.length, 1536, 'comments and blanks do not affect the row count')
}

console.log('parseCube: 3D identity parsing, title fallback, domain normalization, truncation/size errors, and comment skipping verified.')

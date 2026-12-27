// Headless validation of the gradient export helpers in
// src/editor/plugins/gimp-patterns.ts (exportGradientAsGgr, gradientToCss).
// Pure serialization over GradientPreset stops {pos, r, g, b, a} in 0..1.
import assert from 'node:assert/strict'
import { exportGradientAsGgr, gradientToCss } from '../src/editor/plugins/gimp-patterns'

const twoStop = { name: 'Test', source: 'custom' as const, stops: [ { pos: 0, r: 1, g: 0, b: 0, a: 1 }, { pos: 1, r: 0, g: 0, b: 1, a: 1 } ] }

// exportGradientAsGgr: header + segment count + one line per segment.
// .ggr segment colors are 0..1 floats (GIMP serialization) — the exporter
// was fixed from bytes to floats in cc499ce; this expected string followed.
assert.strictEqual(exportGradientAsGgr(twoStop), 'GIMP Gradient Test\nSegments: 1\n0.000000 0.500000 1.000000 1.000000 0.000000 0.000000 1.000000 0.000000 0.000000 1.000000 1.000000 0 0\n', 'ggr two-stop layout')

// Segment count is stops-1; a three-stop gradient has two segments.
{
  const g3 = { name: 'Three', source: 'custom' as const, stops: [ { pos: 0, r: 0, g: 0, b: 0, a: 1 }, { pos: 0.5, r: 0.5, g: 0.5, b: 0.5, a: 0.5 }, { pos: 1, r: 1, g: 1, b: 1, a: 1 } ] }
  const ggr = exportGradientAsGgr(g3)
  assert.strictEqual(ggr.split('\n')[1], 'Segments: 2', 'segment count is stops-1')
  assert.strictEqual(ggr.trim().split('\n').length, 4, 'two header lines plus two segment lines')
}

// gradientToCss: a left-to-right linear-gradient of rgba stops.
assert.strictEqual(gradientToCss(twoStop), 'linear-gradient(to right, rgba(255,0,0,1.000) 0.0%, rgba(0,0,255,1.000) 100.0%)', 'css two-stop gradient')
{
  const g3 = { name: 'Three', source: 'custom' as const, stops: [ { pos: 0, r: 0, g: 0, b: 0, a: 1 }, { pos: 0.5, r: 0.5, g: 0.5, b: 0.5, a: 0.5 }, { pos: 1, r: 1, g: 1, b: 1, a: 1 } ] }
  assert.strictEqual(gradientToCss(g3), 'linear-gradient(to right, rgba(0,0,0,1.000) 0.0%, rgba(128,128,128,0.500) 50.0%, rgba(255,255,255,1.000) 100.0%)', 'css three-stop gradient with fractional alpha')
}

console.log('patterns: exportGradientAsGgr header/segment layout and gradientToCss rgba stop formatting verified.')
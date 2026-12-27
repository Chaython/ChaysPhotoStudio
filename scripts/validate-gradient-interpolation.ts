// Headless fixture pack for the advanced-gradient interpolation in
// src/editor/tools/fill.ts (parity line 178): color-space behavior (rgb/hsl/lab/
// oklab), the alpha ramp, endpoint/clamp behavior and the smoothness easing that
// blends linear and smoothstep ramps. parsedStops builds the full stop records
// (rgb/hsl/lab/oklab) from position+hex pairs, mirroring the paint path.
import assert from 'node:assert/strict'
import { parsedStops, interpolateGradientStop } from '../src/editor/tools/fill'

const approx = (a: number, e: number, msg: string, tol = 0.5) =>
  assert.ok(Math.abs(a - e) <= tol, `${msg}: got ${a}, want ~${e}`)

// Red (opaque) -> blue (fully transparent).
const stops = parsedStops([[0, '#ff0000ff'], [1, '#0000ff00']])
assert.strictEqual(stops.length, 2, 'two stops parsed')
assert.strictEqual(stops[0]!.a, 255, 'first stop alpha from hex')
assert.strictEqual(stops[1]!.a, 0, 'second stop alpha from hex')

// Endpoints reproduce the stop colors exactly in rgb.
{
  const first = interpolateGradientStop(stops, 0, 'rgb')
  approx(first[0], 255, 't=0 r'); approx(first[1], 0, 't=0 g'); approx(first[2], 0, 't=0 b'); approx(first[3], 255, 't=0 alpha')
  const last = interpolateGradientStop(stops, 1, 'rgb')
  approx(last[0], 0, 't=1 r'); approx(last[2], 255, 't=1 b'); approx(last[3], 0, 't=1 alpha')
}

// rgb midpoint at linear smoothness (100 is the legacy linear output).
{
  const m = interpolateGradientStop(stops, 0.5, 'rgb')
  approx(m[0], 127.5, 'rgb mid r'); approx(m[2], 127.5, 'rgb mid b'); approx(m[3], 127.5, 'rgb mid alpha')
}

// t is clamped to the end stops.
{
  approx(interpolateGradientStop(stops, -0.5, 'rgb')[0], 255, 'clamp low lands on first stop')
  approx(interpolateGradientStop(stops, 1.5, 'rgb')[2], 255, 'clamp high lands on last stop')
}

// Smoothness: 0 is a smoothstep ramp, 100 is linear; they diverge off-midpoint.
{
  const lin = interpolateGradientStop(stops, 0.25, 'rgb', 100)
  const smooth = interpolateGradientStop(stops, 0.25, 'rgb', 0)
  approx(lin[0], 191.25, 'linear t=0.25 r')
  approx(smooth[0], 215.15625, 'smoothstep t=0.25 r')
  assert.ok(Math.abs(lin[0] - smooth[0]) > 10, 'smoothness changes the ramp off-midpoint')
}

// Non-rgb spaces: endpoints reproduce the stop colors and midpoints stay in range.
for (const space of ['hsl', 'lab', 'oklab'] as const) {
  const first = interpolateGradientStop(stops, 0, space)
  approx(first[0], 255, `${space} t=0 r`, 2); approx(first[2], 0, `${space} t=0 b`, 2)
  const last = interpolateGradientStop(stops, 1, space)
  approx(last[0], 0, `${space} t=1 r`, 2); approx(last[2], 255, `${space} t=1 b`, 2)
  const mid = interpolateGradientStop(stops, 0.5, space)
  for (const v of mid) assert.ok(Number.isFinite(v) && v >= -0.5 && v <= 255.5, `${space} midpoint in [0,255]`)
}

// The interpolation space matters: hsl and rgb midpoints differ.
{
  const rgbMid = interpolateGradientStop(stops, 0.5, 'rgb')
  const hslMid = interpolateGradientStop(stops, 0.5, 'hsl')
  assert.ok(Math.abs(rgbMid[0] - hslMid[0]) > 5 || Math.abs(rgbMid[2] - hslMid[2]) > 5, 'hsl and rgb midpoints differ')
}

console.log('advanced gradients: rgb/hsl/lab/oklab interpolation, alpha ramp, endpoint/clamp behavior and smoothness easing verified.')

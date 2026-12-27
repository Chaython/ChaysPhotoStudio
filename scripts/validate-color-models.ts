// Headless validation for the expanded color models (OKLab/OKLCH/LCH), bit-depth
// value precision, and colorimetric converter reuse in the GIMP color picker.
import assert from 'node:assert'
import { rgbToOklab, oklabToLch, labToLch } from '../src/editor/utils/canvas'
import { rgbToXyz, xyzToLab } from '../src/editor/plugins/gimp-color-profiles'
import { ColorPickerManager } from '../src/editor/plugins/gimp-color-picker'

const near = (a: number, b: number, tol = 0.02) => assert.ok(Math.abs(a - b) <= tol, `expected ${a} ~ ${b} (tol ${tol})`)

// 1. OKLab of pure red matches the known Ottosson reference (L~0.628, a~0.225, b~0.126).
{
  const [L, a, b] = rgbToOklab(255, 0, 0)
  near(L, 0.628, 0.01); near(a, 0.225, 0.01); near(b, 0.126, 0.01)
}

// 2. OKLCH is the polar form of OKLab (C = hypot(a,b), h = atan2 in degrees).
{
  const [L, a, b] = rgbToOklab(0, 255, 0)
  const [L2, C, h] = oklabToLch(L, a, b)
  near(L2, L, 1e-9)
  near(C, Math.hypot(a, b), 1e-9)
  near(h, ((Math.atan2(b, a) * 180 / Math.PI) + 360) % 360, 1e-6)
}

// 3. LCH is the polar form of CIELAB.
{
  const [l, C, h] = labToLch(53.24, 80.81, 67.21)
  near(l, 53.24, 1e-9)
  near(C, Math.hypot(80.81, 67.21), 1e-6)
  near(h, ((Math.atan2(67.21, 80.81) * 180 / Math.PI) + 360) % 360, 1e-6)
}

// 4. Shared colorimetric converters: sRGB red -> XYZ (0-1) -> Lab (D65).
{
  const [x, y, z] = rgbToXyz(1, 0, 0)
  near(x, 0.4124, 0.001); near(y, 0.2126, 0.001); near(z, 0.0193, 0.001)
  const [L, a, b] = xyzToLab(x, y, z)
  // Plausible Lab for saturated red (matrix-dependent; exact reuse parity is test 6).
  assert.ok(L > 50 && L < 56, 'red L plausible: ' + L)
  assert.ok(a > 75 && a < 85, 'red a plausible: ' + a)
  assert.ok(b > 62 && b < 72, 'red b plausible: ' + b)
}

// 5. Picker getColorInfo exposes the new formats and applies valuePrecision.
{
  const picker = new ColorPickerManager()
  const info8 = picker.getColorInfo('#ff0000')
  assert.ok(info8.oklab && info8.oklch && info8.lch, 'oklab/oklch/lch present')
  assert.strictEqual(info8.rgb, 'rgb(255, 0, 0)', '8-bit rgb')
  assert.ok(/^lab\(53\.\d, 80\.\d, 67\.\d\)$/.test(info8.lab), 'lab via shared converters: ' + info8.lab)

  picker.setOptions({ valuePrecision: '16' })
  assert.strictEqual(picker.getColorInfo('#ff0000').rgb, 'rgb(65535, 0, 0)', '16-bit rgb')
  picker.setOptions({ valuePrecision: '32' })
  assert.strictEqual(picker.getColorInfo('#ff0000').rgb, 'rgb(1.0000, 0.0000, 0.0000)', '32-bit rgb')
  picker.setOptions({ valuePrecision: '8' })
}

// 6. Reuse equivalence: picker Lab/XYZ agree with the shared converters for a second color.
{
  const picker = new ColorPickerManager()
  const info = picker.getColorInfo('#00ff00')
  const [x, y, z] = rgbToXyz(0, 1, 0)
  const [L, a, b] = xyzToLab(x, y, z)
  assert.ok(info.lab === `lab(${L.toFixed(1)}, ${a.toFixed(1)}, ${b.toFixed(1)})`, 'green lab matches shared: ' + info.lab)
  assert.ok(info.xyz === `xyz(${(x*100).toFixed(2)}, ${(y*100).toFixed(2)}, ${(z*100).toFixed(2)})`, 'green xyz matches shared: ' + info.xyz)
}

// 7. OKLab anchors: black is [0,0,0] and white is L~1 with near-zero a/b.
{
  const [L, a, b] = rgbToOklab(0, 0, 0)
  near(L, 0, 1e-9); near(a, 0, 1e-9); near(b, 0, 1e-9)
  const [L2, a2, b2] = rgbToOklab(255, 255, 255)
  near(L2, 1, 1e-6); near(a2, 0, 1e-6); near(b2, 0, 1e-6)
}

// 8. The negative-hue wrap (h < 0 -> +360) in oklabToLch and labToLch.
//    A negative b makes atan2 negative, so the wrap must fire.
{
  const [, C, h] = oklabToLch(0.5, 0.1, -0.1)
  near(C, Math.hypot(0.1, -0.1), 1e-9)
  near(h, 315, 1e-9)
  const [, C2, h2] = labToLch(50, 80, -67)
  near(C2, Math.hypot(80, -67), 1e-6)
  near(h2, ((Math.atan2(-67, 80) * 180 / Math.PI) + 360), 1e-6)
}

console.log('Color model validation passes: OKLab/OKLCH/LCH geometry, bit-depth precision, colorimetric converter reuse.')

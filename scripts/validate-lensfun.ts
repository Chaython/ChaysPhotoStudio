// Headless validation of the pure Lensfun helpers in
// src/editor/formats/lensfun-xml.ts (type-only import; the DOM Element is only
// used by the XML importer, not these functions).
import assert from 'node:assert/strict'
import { cameraExif, chooseLensfunCurve, lensfunDistortionScale, lensfunTcaScale, scoreLensfunModelMatch, selectLensfunVignettingSamples, importLensfunXml, loadedLensfunCount, type LensfunCurve, type CameraExif } from '../src/editor/formats/lensfun-xml'
import type { ImageMetadata } from '../src/editor/types'

const meta = (fields: [string, string][]): ImageMetadata => ({
  fileName: 'x.jpg', mimeType: 'image/jpeg', fileSize: 0, format: 'jpeg',
  fields: fields.map(([label, value]) => ({ group: 'g', tag: label, label, value })),
}) as ImageMetadata

// cameraExif pulls lens/maker/model/focal/aperture/distance from EXIF fields.
{
  const exif = cameraExif(meta([
    ['Lens Model', 'EF 50mm f/1.8'],
    ['Make', 'Canon'],
    ['Model', 'EOS R5'],
    ['Focal Length', '50'],
    ['F Number', '2.8'],
    ['Subject Distance', '3'],
  ]))
  assert.strictEqual(exif.lens, 'EF 50mm f/1.8', 'lens')
  assert.strictEqual(exif.maker, 'Canon', 'maker')
  assert.strictEqual(exif.model, 'EOS R5', 'model')
  assert.strictEqual(exif.focal, 50, 'focal')
  assert.strictEqual(exif.aperture, 2.8, 'aperture')
  assert.strictEqual(exif.distance, 3, 'distance')
}

// Missing EXIF yields empty strings and the zero distance sentinel.
{
  const exif = cameraExif(undefined)
  assert.strictEqual(exif.lens, '', 'missing lens is empty')
  assert.strictEqual(exif.focal, 0, 'missing focal is 0')
  assert.strictEqual(exif.distance, 0, 'missing distance is the 0 sentinel')
}

// chooseLensfunCurve: exact focal match wins; interpolation between neighbors.
{
  const exact = chooseLensfunCurve([{ model: 'poly3', focal: 50, k1: 0.1 }], { maker: '', model: '', lens: '', focal: 50, aperture: 0, distance: 0 })
  assert.ok(exact && exact.k1 === 0.1, 'exact focal match returns the curve')
  const interp = chooseLensfunCurve([{ model: 'poly3', focal: 10, k1: 0 }, { model: 'poly3', focal: 20, k1: 0.2 }], { maker: '', model: '', lens: '', focal: 15, aperture: 0, distance: 0 })
  assert.ok(interp && Math.abs((interp.k1 ?? 0) - 0.1) < 1e-9, 'midpoint interpolates k1 to 0.1')
  assert.ok(interp && interp.focal === 15, 'interpolated focal')
}

// chooseLensfunCurve rejects extrapolation, duplicate focals, and empty input.
{
  const exif = (focal: number): CameraExif => ({ maker: '', model: '', lens: '', focal, aperture: 0, distance: 0 })
  assert.strictEqual(chooseLensfunCurve([{ model: 'poly3', focal: 10 }], exif(5)), undefined, 'below the minimum is rejected')
  assert.strictEqual(chooseLensfunCurve([{ model: 'poly3', focal: 10 }], exif(50)), undefined, 'above the maximum is rejected')
  assert.strictEqual(chooseLensfunCurve([{ model: 'poly3', focal: 10 }, { model: 'poly3', focal: 10, k1: 0.5 }], exif(10)), undefined, 'duplicate focals are rejected')
  assert.strictEqual(chooseLensfunCurve([], exif(10)), undefined, 'empty curves are rejected')
}

// lensfunDistortionScale: poly3 / poly5 / ptlens / linear formulas.
{
  assert.ok(Math.abs(lensfunDistortionScale({ model: 'poly3', focal: 50, k1: 0.1 }, 1) - 1) < 1e-9, 'poly3 at r=1 is 1')
  assert.ok(Math.abs(lensfunDistortionScale({ model: 'poly3', focal: 50, k1: 0.1 }, 0) - 0.9) < 1e-9, 'poly3 at r=0 is 1-k1')
  assert.ok(Math.abs(lensfunDistortionScale({ model: 'poly5', focal: 50, k1: 0.1, k2: 0.05 }, 1) - 1.15) < 1e-9, 'poly5 at r=1')
  assert.strictEqual(lensfunDistortionScale({ model: 'linear', focal: 50 }, 1), 1, 'linear is identity')
  assert.strictEqual(lensfunDistortionScale({ model: 'poly3', focal: 50, k1: 0.1 }, NaN), 1, 'non-finite radius is 1')
  assert.ok(Math.abs(lensfunDistortionScale({ model: 'ptlens', focal: 50, a: 0.1, b: 0.2, c: 0.3 }, 0) - 0.4) < 1e-9, 'ptlens at r=0 is 1-a-b-c')
  assert.ok(Math.abs(lensfunDistortionScale({ model: 'ptlens', focal: 50, a: 0.1, b: 0.2, c: 0.3 }, 1) - 1) < 1e-9, 'ptlens at r=1 returns to unity')
  assert.ok(Math.abs(lensfunDistortionScale({ model: 'poly3', focal: 50, k1: 0.1 }, 5) - 1.3) < 1e-9, 'radius above 2 clamps to r=2')
}

// lensfunTcaScale: linear uses kr/kb, poly3 uses b*r^2 + c*r + v per channel.
{
  assert.strictEqual(lensfunTcaScale({ model: 'linear', focal: 50, kr: 0.9, kb: 1.1 }, 'red', 1), 0.9, 'linear red kr')
  assert.strictEqual(lensfunTcaScale({ model: 'linear', focal: 50, kr: 0.9, kb: 1.1 }, 'blue', 1), 1.1, 'linear blue kb')
  assert.ok(Math.abs(lensfunTcaScale({ model: 'poly3', focal: 50, vr: 1, cr: 0.5, br: 0.1 }, 'red', 1) - 1.6) < 1e-9, 'poly3 red at r=1')
  assert.strictEqual(lensfunTcaScale({ model: 'poly3', focal: 50, vr: 1, cr: 0.5, br: 0.1 }, 'red', 0), 1, 'poly3 red at r=0 is vr')
  assert.strictEqual(lensfunTcaScale({ model: 'poly5', focal: 50 }, 'red', 1), 1, 'non-linear/poly3 is 1')
  assert.strictEqual(lensfunTcaScale({ model: 'linear', focal: 50, kr: 0.9 }, 'red', NaN), 1, 'non-finite radius is 1')
  assert.ok(Math.abs(lensfunTcaScale({ model: 'poly3', focal: 50, vb: 1, cb: 0.2, bb: 0.1 }, 'blue', 1) - 1.3) < 1e-9, 'poly3 blue at r=1')
  assert.ok(Math.abs(lensfunTcaScale({ model: 'poly3', focal: 50, vb: 1, cb: 0.2, bb: 0.1 }, 'blue', 5) - 1.8) < 1e-9, 'poly3 blue clamps radius above 2')
}

// scoreLensfunModelMatch: exact match wins, long contained names score, else 0.
{
  assert.strictEqual(scoreLensfunModelMatch('EF 50mm', 'EF 50mm'), 10000 + 'ef 50mm'.length, 'exact match scores 10000+len')
  assert.strictEqual(scoreLensfunModelMatch('EF 50mm f/1.8 USM', 'EF 50mm f/1.8'), 1000 + 'ef 50mm f 1.8'.length, 'contained long name scores 1000+shorter')
  assert.strictEqual(scoreLensfunModelMatch('Nikon 50mm', 'Canon 50mm'), 0, 'unrelated names score 0')
  assert.strictEqual(scoreLensfunModelMatch('EF 5', 'EF 5'), 10000 + 'ef 5'.length, 'exact match wins even for short names')
  assert.strictEqual(scoreLensfunModelMatch('EF 5 zoom', 'EF 5'), 0, 'short containment is never fuzzy-matched')
  assert.strictEqual(scoreLensfunModelMatch('', 'EF 50mm'), 0, 'an empty model scores 0')
  assert.strictEqual(scoreLensfunModelMatch('EF 50mm', ''), 0, 'an empty target scores 0')
}

// selectLensfunVignettingSamples: aperture + distance selection, one per focal.
{
  const exif: CameraExif = { maker: '', model: '', lens: '', focal: 50, aperture: 2.8, distance: 5 }
  const sel = selectLensfunVignettingSamples([{ model: 'linear', focal: 50, aperture: 2.8, distance: 5 }], exif)
  assert.strictEqual(sel.length, 1, 'one sample per matching focal')
  assert.strictEqual(sel[0].aperture, 2.8, 'selected aperture')
  assert.strictEqual(selectLensfunVignettingSamples([{ model: 'linear', focal: 50, aperture: 2.8 }], { ...exif, aperture: 0 }).length, 0, 'zero aperture returns nothing')
  assert.strictEqual(selectLensfunVignettingSamples([{ model: 'linear', focal: 50, aperture: 2.8, distance: 3 }, { model: 'linear', focal: 50, aperture: 2.8, distance: 7 }], { ...exif, distance: 0 }).length, 0, 'without focus distance, multiple candidates are skipped')
  assert.ok(selectLensfunVignettingSamples([{ model: 'linear', focal: 50, aperture: 2.8, distance: 150 }, { model: 'linear', focal: 50, aperture: 2.8, distance: 5 }], { ...exif, aperture: 2.8, distance: 200 })[0].distance === 150, 'infinity distance selects the far sample')
  assert.ok(selectLensfunVignettingSamples([{ model: 'linear', focal: 50, aperture: 2.8, distance: 150 }, { model: 'linear', focal: 50, aperture: 2.8, distance: 5 }], { ...exif, aperture: 2.8, distance: 5 })[0].distance === 5, 'short distance selects the near sample')
  assert.strictEqual(selectLensfunVignettingSamples([{ model: 'linear', focal: 50, aperture: 2.8, distance: 5 }, { model: 'linear', focal: 50, aperture: 2.8, distance: 5 }], { ...exif, aperture: 2.8, distance: 5 }).length, 0, 'identical candidates tie and are skipped')
  assert.strictEqual(selectLensfunVignettingSamples([{ model: 'linear', focal: 50, aperture: 4.0, distance: 5 }], { ...exif, aperture: 2.8, distance: 5 }).length, 0, 'aperture outside the 0.35 tolerance is skipped')
}

// importLensfunXml guards fire before any DOM use; headlessly the database stays empty.
assert.throws(() => importLensfunXml('x'.repeat(3 * 1024 * 1024 + 1)), /exceeds 3 MiB/, 'an oversized XML is rejected before parsing')
assert.throws(() => importLensfunXml('<lensdatabase/>'), /requires a browser DOMParser/, 'headless import is refused')
assert.strictEqual(loadedLensfunCount(), 0, 'no profiles loaded headlessly')

console.log('lensfun: cameraExif EXIF extraction (+ zero sentinel), chooseLensfunCurve exact/interpolate/reject, lensfunDistortionScale poly3/poly5/linear, lensfunTcaScale, scoreLensfunModelMatch, selectLensfunVignettingSamples, import guards and loadedLensfunCount verified.')
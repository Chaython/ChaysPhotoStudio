import assert from 'node:assert/strict'
import { buildComparisonHtml, buildImageMapHtml, buildWebExportPlan, buildWebLayoutCss, buildWebLayoutHtml, normalizeWebRegions, webSafeHref, fileStem, escapeWebHtml, regionShape, circleMetrics, validateWebExportLinks, webExportWarnings, WEB_EXPORT_PRESETS, MAX_WEB_REGION_POINTS } from '../src/editor/web-assets'

const sample = [
  { id: 's1', kind: 'slice', name: 'Logo', x: 3, y: 4, width: 12, height: 10 },
  { id: 'h1', kind: 'hotspot', name: '<Contact>', x: 22, y: 20, width: 30, height: 20,
    href: 'https://example.com/?a=1&b=2', alt: 'Say "hello"', target: '_blank' },
]
assert.equal(normalizeWebRegions(sample, 100, 60).length, 2)
assert.equal(normalizeWebRegions([{ ...sample[0], x: 92, width: 30 }], 100, 60)[0].width, 8)
assert.equal(normalizeWebRegions([{ ...sample[0], x: 101 }], 100, 60).length, 0)
assert.equal(normalizeWebRegions([{ ...sample[0], width: 0 }], 100, 60).length, 0)
assert.equal(normalizeWebRegions([{ ...sample[0], width: 2.5 }], 100, 60).length, 0)
assert.equal(normalizeWebRegions([sample[0], sample[0]], 100, 60).length, 1)
assert.equal(normalizeWebRegions(Array(150).fill(null).map((_, i) => ({ ...sample[0], id: String(i) })), 100, 60).length, 128)
assert.equal(webSafeHref('javascript:alert(1)'), '')
assert.equal(webSafeHref('data:text/html,test'), '')
assert.equal(webSafeHref('java\nscript:foo'), '')
assert.equal(webSafeHref('//evil.example'), '')
assert.equal(webSafeHref('https://example.com/path'), 'https://example.com/path')
assert.equal(webSafeHref('#section'), '#section')
assert.equal(fileStem('nice/photo.jpg'), 'nice-photo')
const html = buildImageMapHtml('photo"evil.png', 100, 60, sample)
assert.match(html, /src="photo&quot;evil.png"/)
assert.match(html, /coords="22,20,52,40"/)
assert.match(html, /alt="Say &quot;hello&quot;"/)
assert.match(html, /href="https:\/\/example.com\/\?a=1&amp;b=2"/)
assert.match(html, /rel="noopener noreferrer"/)
assert.doesNotMatch(html, /coords="3,4,15,14"/)
const unsafe = buildImageMapHtml('full.png', 100, 60, [{ ...sample[1], href: 'javascript:alert(1)' }])
assert.doesNotMatch(unsafe, /<area/)
assert.doesNotMatch(unsafe, /usemap/)
// escapeWebHtml escapes the five HTML-significant characters.
assert.strictEqual(escapeWebHtml('<b>Hi & "bye"</b>'), '&lt;b&gt;Hi &amp; &quot;bye&quot;&lt;/b&gt;', 'escapeWebHtml tags/quotes/ampersand')
assert.strictEqual(escapeWebHtml("it's"), 'it&#39;s', 'escapeWebHtml single quote')
assert.strictEqual(escapeWebHtml('plain'), 'plain', 'escapeWebHtml leaves plain text')
assert.strictEqual(escapeWebHtml('&'), '&amp;', 'escapeWebHtml bare ampersand')

// Shape resolution, circle metrics and the polygon-vertex limit.
assert.equal(regionShape({ kind: 'hotspot', shape: 'circle' }), 'circle', 'a circle hotspot keeps its shape')
assert.equal(regionShape({ kind: 'hotspot' }), 'rect', 'a hotspot without a shape is a rect')
assert.equal(regionShape({ kind: 'slice', shape: 'circle' }), 'rect', 'a slice is always a rect')
assert.deepStrictEqual(circleMetrics({ x: 10, y: 20, width: 30, height: 30 }), { cx: 25, cy: 35, radius: 15 }, 'circle metrics derive centre and radius')
assert.equal(MAX_WEB_REGION_POINTS, 60, 'polygon vertex limit')
// Polygons: vertices clamp to the document and the bounding box is recomputed.
{
  const poly = normalizeWebRegions([{ id: 'p', kind: 'hotspot', shape: 'poly', x: 0, y: 0, width: 10, height: 10, points: [5, 5, 40, 8, 20, 30, -4, 2] }], 50, 40)
  assert.equal(poly.length, 1, 'a valid polygon normalizes')
  assert.deepStrictEqual(poly[0].points, [5, 5, 40, 8, 20, 30, 0, 2], 'vertices clamp to the document')
  assert.deepStrictEqual({ x: poly[0].x, y: poly[0].y, width: poly[0].width, height: poly[0].height }, { x: 0, y: 2, width: 41, height: 29 }, 'the bounding box is recomputed')
  assert.equal(normalizeWebRegions([{ id: 'p', kind: 'hotspot', shape: 'poly', x: 0, y: 0, width: 10, height: 10, points: [5, 5, 5, 5, 5, 5] }], 50, 40).length, 0, 'a degenerate polygon is rejected')
  assert.equal(normalizeWebRegions([{ id: 'p', kind: 'hotspot', shape: 'poly', x: 0, y: 0, width: 10, height: 10, points: [5, 5, 9] }], 50, 40).length, 0, 'an odd vertex count is rejected')
}
// Circles keep a square bounding box so the radius matches the drawn bounds.
assert.deepStrictEqual({ width: normalizeWebRegions([{ id: 'c', kind: 'hotspot', shape: 'circle', x: 5, y: 5, width: 30, height: 12 }], 50, 40)[0].width, height: normalizeWebRegions([{ id: 'c', kind: 'hotspot', shape: 'circle', x: 5, y: 5, width: 30, height: 12 }], 50, 40)[0].height }, { width: 12, height: 12 }, 'a circle is square-ified')
// fileStem strips the project suffix and falls back for empty names.
assert.equal(fileStem('artwork.zproj.json'), 'artwork', 'the project suffix is stripped')
assert.equal(fileStem('...'), 'Artwork', 'a stem of only dots falls back')
assert.equal(fileStem('A'.repeat(100)).length, 90, 'a long stem is capped at 90 chars')
assert.equal(webSafeHref('mailto:a@b.com'), 'mailto:a@b.com', 'mailto links pass through')
assert.equal(webSafeHref('foo:bar'), '', 'an unknown scheme is rejected')
assert.equal(webSafeHref(''), '', 'an empty href is rejected')
assert.equal(webSafeHref('  ok  '), 'ok', 'an href is trimmed')
assert.equal(webSafeHref('a"b'), '', 'a quote in the href is rejected')
assert.equal(webSafeHref('   '), '', 'a whitespace-only href is rejected')
assert.equal(fileStem('   '), '-', 'whitespace collapses to a dash') 

// Per-slice raster export overrides: slices may pin format/quality; hotspots
// never raster-export, and invalid overrides are dropped so export falls back
// to the dialog's global format/quality.
{
  const base = { id: 's', name: 'x', x: 0, y: 0, width: 10, height: 10 }
  const one = (extra: object) => normalizeWebRegions([{ ...base, kind: 'slice', ...extra }], 50, 40)[0]
  assert.equal(one({ format: 'jpeg' }).format, 'jpeg', 'a slice keeps its format override')
  assert.equal(one({ quality: 80 }).quality, 80, 'a slice keeps its quality override')
  assert.equal(one({ format: 'gif' }).format, undefined, 'an unknown format is dropped')
  assert.equal(one({ quality: 0 }).quality, undefined, 'quality below 1 is dropped')
  assert.equal(one({ quality: 101 }).quality, undefined, 'quality above 100 is dropped')
  assert.equal(one({ quality: 12.5 }).quality, undefined, 'a fractional quality is dropped')
  assert.equal(one({ format: 'webp', quality: 1 }).quality, 1, 'quality 1 is kept')
  assert.equal(one({ format: 'png', quality: 100 }).format, 'png', 'png and quality 100 are kept')
  const hotspot = normalizeWebRegions([{ id: 'h', kind: 'hotspot', name: 'x', x: 0, y: 0, width: 10, height: 10, href: 'https://example.com', format: 'jpeg', quality: 50 }], 50, 40)[0]
  assert.equal(hotspot.format, undefined, 'a hotspot never carries a format override')
  assert.equal(hotspot.quality, undefined, 'a hotspot never carries a quality override')
}

// Polygon slices: slices may be polygon (clipped on export); circles stay
// hotspot-only, so a circle slice is forced back to rect.
{
  const polySlice = normalizeWebRegions([{ id: 'ps', kind: 'slice', name: 'x', x: 0, y: 0, width: 10, height: 10, shape: 'poly', points: [2, 2, 30, 4, 12, 24] }], 50, 40)
  assert.equal(polySlice.length, 1, 'a polygon slice normalizes')
  assert.equal(regionShape(polySlice[0]), 'poly', 'a polygon slice keeps its shape')
  assert.deepStrictEqual(polySlice[0].points, [2, 2, 30, 4, 12, 24], 'a polygon slice keeps its vertices')
  assert.deepStrictEqual({ x: polySlice[0].x, y: polySlice[0].y, width: polySlice[0].width, height: polySlice[0].height }, { x: 2, y: 2, width: 29, height: 23 }, 'a polygon slice bounding box is recomputed')
  assert.equal(regionShape({ kind: 'slice', shape: 'circle' }), 'rect', 'a circle slice is forced to rect')
  assert.equal(normalizeWebRegions([{ id: 'cs', kind: 'slice', name: 'x', x: 0, y: 0, width: 12, height: 12, shape: 'circle' }], 50, 40)[0].shape, undefined, 'a circle slice drops its circle shape')
}

// Deterministic export plan: full + slice filenames, per-slice format/quality
// falling back to the globals, and the jpeg-to-jpg extension mapping.
{
  const plan = buildWebExportPlan('art.zproj.json', [
    { id: 'a', kind: 'slice', name: 'Hero', x: 0, y: 0, width: 10, height: 10 },
    { id: 'b', kind: 'slice', name: 'Btn', x: 0, y: 0, width: 5, height: 5, format: 'jpeg', quality: 60 },
    { id: 'h', kind: 'hotspot', name: 'Link', x: 0, y: 0, width: 5, height: 5, href: 'https://example.com' },
  ], 50, 40, 'png', 90)
  assert.equal(plan.fullName, 'art-full.png', 'full image name uses the global format')
  assert.equal(plan.htmlName, 'art-web.html', 'html file name')
  assert.equal(plan.slices.length, 2, 'only slices appear in the plan')
  assert.equal(plan.slices[0].filename, 'art-slice-001-Hero.png', 'slice 1 inherits the global png format')
  assert.equal(plan.slices[0].format, 'png', 'slice 1 format')
  assert.equal(plan.slices[0].quality, 90, 'slice 1 quality inherits the global')
  assert.equal(plan.slices[1].filename, 'art-slice-002-Btn.jpg', 'slice 2 uses its jpeg override with a jpg extension')
  assert.equal(plan.slices[1].format, 'jpeg', 'slice 2 format')
  assert.equal(plan.slices[1].quality, 60, 'slice 2 quality override')
}

// Loss reporting: hotspots without a safe link are reported as omitted.
{
  const w = webExportWarnings([
    { id: 'a', kind: 'hotspot', name: 'Bad', x: 0, y: 0, width: 5, height: 5, href: 'javascript:alert(1)' },
    { id: 'b', kind: 'hotspot', name: 'Good', x: 0, y: 0, width: 5, height: 5, href: 'https://example.com' },
    { id: 'c', kind: 'slice', name: 'Slice', x: 0, y: 0, width: 5, height: 5 },
  ], 50, 40)
  assert.equal(w.length, 1, 'only the unsafe-link hotspot is reported')
  assert.match(w[0], /Bad/, 'the warning names the offending hotspot')
  assert.equal(webExportWarnings([{ id: 'a', kind: 'hotspot', name: 'x', x: 0, y: 0, width: 5, height: 5, href: 'https://example.com' }], 50, 40).length, 0, 'a valid hotspot is not reported')
}

// Full layout export: responsive, percentage-positioned slice imgs over the
// full image; hotspots never appear in the layout.
{
  const layoutRegions = [
    { id: 'a', kind: 'slice', name: 'Hero', x: 10, y: 20, width: 30, height: 15 },
    { id: 'b', kind: 'slice', name: 'Btn', x: 0, y: 0, width: 5, height: 5, format: 'jpeg', quality: 60 },
    { id: 'h', kind: 'hotspot', name: 'Link', x: 0, y: 0, width: 5, height: 5, href: 'https://example.com' },
  ]
  const lp = buildWebExportPlan('art.zproj.json', layoutRegions, 50, 40, 'png', 90)
  assert.equal(lp.layoutName, 'art-layout.html', 'layout file name')
  const lh = buildWebLayoutHtml(lp, layoutRegions, 50, 40)
  const lc = buildWebLayoutCss(layoutRegions, 50, 40)
  assert.equal(lp.cssName, 'art-web.css', 'stylesheet file name')
  assert.match(lh, /<link rel="stylesheet" href="art-web.css"/, 'layout links the companion stylesheet')
  assert.match(lh, /class="slice-001"/, 'slice img references its layout class')
  assert.match(lh, /src="art-slice-001-Hero.png"/, 'slice img uses the plan filename')
  assert.match(lh, /src="art-slice-002-Btn.jpg"/, 'jpeg slice uses its jpg filename')
  assert.match(lh, /width="30" height="15"/, 'slice img keeps its size')
  assert.match(lh, /<div class="studio-layout">/, 'responsive container uses the stylesheet class')
  assert.doesNotMatch(lh, /style="position:absolute/, 'slice positioning moved out of inline styles')
  assert.match(lc, /\.slice-001 \{position:absolute;left:20%;top:50%;width:60%;height:37\.5%\}/, 'stylesheet positions the slice in exact percentages')
  assert.match(lc, /\.studio-layout \{position:relative;width:100%;max-width:50px\}/, 'stylesheet container is responsive up to the document width')
  assert.match(lc, /\.studio-base \{width:100%;height:auto;display:block\}/, 'base image scales fluidly')
  assert.doesNotMatch(lc, /slice-003/, 'hotspots never appear in the stylesheet')
  assert.doesNotMatch(lh, /<area/, 'layout export has no image-map areas')
  assert.equal((lh.match(/<img /g) || []).length, 3, 'full image plus one img per slice')
}

// Link validation: every img src must resolve to a file the export wrote.
{
  const regions = [{ id: 'a', kind: 'slice', name: 'Hero', x: 0, y: 0, width: 10, height: 10 }]
  const p = buildWebExportPlan('art.zproj.json', regions, 50, 40, 'png', 90)
  const files = [p.fullName, p.htmlName, p.layoutName, p.cssName, ...p.slices.map(s => s.filename)]
  assert.deepStrictEqual(validateWebExportLinks(buildImageMapHtml(p.fullName, 50, 40, regions), files), [], 'the generated image map validates against the package')
  assert.deepStrictEqual(validateWebExportLinks(buildWebLayoutHtml(p, regions, 50, 40), files), [], 'the generated layout validates against the package')
  assert.deepStrictEqual(validateWebExportLinks('<img src="missing.png">', ['other.png']), ['missing.png'], 'an unresolved src is reported')
  assert.deepStrictEqual(validateWebExportLinks('<img src="art&amp;full.png">', ['art&full.png']), [], 'escaped srcs match their escaped filenames')
}

// 2-Up/4-Up comparison pages: only 2 or 4 panes; captions carry the settings.
{
  const panes = [
    { title: 'PNG 24', filename: 'a-compare-png24.png', width: 10, height: 5, format: 'png' as const, quality: 100 },
    { title: 'WebP High', filename: 'a-compare-web-high.webp', width: 10, height: 5, format: 'webp' as const, quality: 90 },
  ]
  const two = buildComparisonHtml(panes)
  assert.match(two, /grid-template-columns:1fr 1fr/, 'comparison uses a two-column grid')
  assert.match(two, /PNG 24 · 10×5 · png · q100/, 'caption carries title, size, format and quality')
  assert.throws(() => buildComparisonHtml(panes.slice(0, 1)), /2 or 4 panes/, 'one pane is rejected')
  assert.throws(() => buildComparisonHtml([...panes, { ...panes[0], title: 'X' }]), /2 or 4 panes/, 'three panes are rejected')
  const four = buildComparisonHtml([...panes,
    { title: 'WebP Medium', filename: 'b.webp', width: 10, height: 5, format: 'webp' as const, quality: 75 },
    { title: 'JPEG High', filename: 'c.jpg', width: 10, height: 5, format: 'jpeg' as const, quality: 90 }])
  assert.equal((four.match(/<figure/g) || []).length, 4, 'four panes render')
  assert.deepStrictEqual(validateWebExportLinks(four, [...panes.map(p => p.filename), 'b.webp', 'c.jpg']), [], 'comparison links validate against the package')
}

// Named export presets: unique ids, valid formats, bounded quality.
{
  const ids = new Set(WEB_EXPORT_PRESETS.map(p => p.id))
  assert.equal(ids.size, WEB_EXPORT_PRESETS.length, 'preset ids are unique')
  for (const p of WEB_EXPORT_PRESETS) {
    assert.ok(p.format === 'png' || p.format === 'jpeg' || p.format === 'webp', 'preset format is valid: ' + p.id)
    assert.ok(p.quality >= 1 && p.quality <= 100, 'preset quality is bounded: ' + p.id)
    assert.ok(p.label.length > 0, 'preset label is non-empty: ' + p.id)
  }
  assert.deepStrictEqual(WEB_EXPORT_PRESETS.map(p => p.id), ['png24', 'web-high', 'web-medium', 'jpeg-high', 'jpeg-medium'], 'preset order')
  assert.deepStrictEqual(WEB_EXPORT_PRESETS[0], { id: 'png24', label: 'PNG 24', format: 'png', quality: 100 }, 'png24 preset')
  assert.deepStrictEqual(WEB_EXPORT_PRESETS[3], { id: 'jpeg-high', label: 'JPEG High', format: 'jpeg', quality: 90 }, 'jpeg-high preset')
}

// Responsive positions are exact percentages on a clean document size.
{
  const lp = buildWebExportPlan('art.zproj.json', [{ id: 'a', kind: 'slice', name: 'Hero', x: 25, y: 50, width: 50, height: 25 }], 100, 100, 'png', 90)
  const regions = [{ id: 'a', kind: 'slice', name: 'Hero', x: 25, y: 50, width: 50, height: 25 }]
  const lh = buildWebLayoutHtml(lp, regions, 100, 100)
  const lc = buildWebLayoutCss(regions, 100, 100)
  assert.match(lc, /\.slice-001 \{position:absolute;left:25%;top:50%;width:50%;height:25%\}/, 'clean ratios render as exact percentages')
  assert.doesNotMatch(lh + lc, /position:absolute;left:\d+px/, 'no fixed-pixel slice positions remain')
}

// Retina @2x slice variants are opt-in; the variant keeps the slice extension.
{
  const regions = [{ id: 'a', kind: 'slice', name: 'Hero', x: 0, y: 0, width: 10, height: 10 }]
  assert.equal(buildWebExportPlan('art.zproj.json', regions, 50, 40, 'png', 90).slices[0].retinaFilename, undefined, 'no retina variant by default')
  assert.equal(buildWebExportPlan('art.zproj.json', regions, 50, 40, 'png', 90, true).slices[0].retinaFilename, 'art-slice-001-Hero@2x.png', 'the retina variant uses an @2x suffix')
  const jpg = buildWebExportPlan('art.zproj.json', [{ id: 'b', kind: 'slice', name: 'Btn', x: 0, y: 0, width: 5, height: 5, format: 'jpeg' }], 50, 40, 'png', 90, true)
  assert.equal(jpg.slices[0].retinaFilename, 'art-slice-001-Btn@2x.jpg', 'the retina variant keeps the slice extension')
}

console.log('Web slice/hotspot geometry, safe URL rules, HTML escaping (escapeWebHtml), image-map output, per-slice export overrides, the deterministic export plan, hotspot loss reporting, the responsive layout export with companion stylesheet, retina slice variants, export presets, package link validation and 2-Up/4-Up comparison verified')

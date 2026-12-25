// Generate the render-corpus fixture set: test documents (JSON) + expected-output
// references (PNG) + a sha256 manifest. Deterministic: re-running this script
// must reproduce byte-identical references (that is what the runner pins).
//
// Usage: node scripts/render-corpus/gen-refs.mjs   (run from the repo root)
// Budget: total reference bytes must stay < 5 MB (checked below).

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { renderDoc } from './cpu-render.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturesDir = path.join(here, 'fixtures');
fs.mkdirSync(fixturesDir, { recursive: true });

const W = 256, H = 256;

function gradBackdrop() {
  return [{ op: 'linearGradient', x0: 0, y0: 0, x1: W, y1: H, stops: [
    { offset: 0, r: 60, g: 90, b: 160, a: 255 },
    { offset: 0.5, r: 140, g: 100, b: 200, a: 255 },
    { offset: 1, r: 220, g: 130, b: 100, a: 255 },
  ] }];
}
function circleOp(cx, cy, radius, r, g, b, a = 255) { return { op: 'fillCircle', cx, cy, radius, r, g, b, a }; }
function rectOp(x, y, w, h, r, g, b, a = 255) { return { op: 'fillRect', x, y, w, h, r, g, b, a }; }
const raster = (name, draw, extra = {}) => ({ kind: 'raster', name, visible: true, opacity: 100, blendMode: 'normal', draw, ...extra });

// All 25 blend modes from BLEND_MODES (src/editor/constants/tools.ts),
// matching the GPU BLEND_ID table in src/editor/engine/gl/gl-composite.ts.
const BLEND_MODES = ['normal','multiply','screen','overlay','darken','lighten','color-dodge','color-burn','linear-dodge','hard-light','soft-light','difference','exclusion','hue','saturation','color','luminosity','linear-burn','lighter-color','linear-light','pin-light','hard-mix','subtract','divide','vivid-light'];

const fixtures = [];
fixtures.push({ name: 'solid-fill', desc: 'single opaque solid layer', doc: { width: W, height: H, layers: [
  raster('bg', [rectOp(0, 0, W, H, 40, 90, 160)]),
] } });
fixtures.push({ name: 'gradient-ramp', desc: 'diagonal three-stop gradient backdrop', doc: { width: W, height: H, layers: [
  raster('bg', gradBackdrop()),
] } });
fixtures.push({ name: 'shapes', desc: 'overlapping rects and circles over gradient', doc: { width: W, height: H, layers: [
  raster('bg', gradBackdrop()),
  raster('red-rect', [rectOp(40, 40, 100, 90, 220, 60, 60)]),
  raster('blue-circle', [circleOp(160, 140, 55, 60, 100, 220)]),
] } });
for (const mode of BLEND_MODES) {
  fixtures.push({ name: 'blend-' + mode, desc: 'source circle blended with ' + mode + ' over gradient', doc: { width: W, height: H, layers: [
    raster('bg', gradBackdrop()),
    raster('src', [circleOp(150, 120, 70, 240, 120, 60)], { blendMode: mode }),
  ] } });
}
fixtures.push({ name: 'blend-opacity-half', desc: 'multiply source at 50% opacity over gradient', doc: { width: W, height: H, layers: [
  raster('bg', gradBackdrop()),
  raster('src', [circleOp(150, 120, 70, 240, 120, 60)], { blendMode: 'multiply', opacity: 50 }),
] } });
fixtures.push({ name: 'mask-circle', desc: 'gradient-filled rect clipped by circular layer mask', doc: { width: W, height: H, layers: [
  raster('bg', gradBackdrop()),
  raster('masked', [rectOp(30, 30, 196, 196, 200, 60, 60)], { mask: { draw: [circleOp(128, 128, 90, 255, 255, 255, 255)] } }),
] } });
fixtures.push({ name: 'clipped-stack', desc: 'child clipped to base alpha (destination-in) then screen-blended', doc: { width: W, height: H, layers: [
  raster('base', [circleOp(128, 128, 80, 120, 180, 60)]),
  raster('child', [rectOp(60, 60, 136, 136, 40, 160, 240)], { clipped: true, blendMode: 'screen' }),
] } });
fixtures.push({ name: 'opacity-half', desc: '50% opacity shape over gradient', doc: { width: W, height: H, layers: [
  raster('bg', gradBackdrop()),
  raster('shape', [circleOp(128, 128, 80, 230, 80, 60)], { opacity: 50 }),
] } });
fixtures.push({ name: 'stacked', desc: 'gradient + multiply + masked screen + faint opacity', doc: { width: W, height: H, layers: [
  raster('bg', gradBackdrop()),
  raster('multiply-layer', [circleOp(110, 120, 75, 200, 40, 40)], { blendMode: 'multiply' }),
  raster('masked-layer', [rectOp(130, 50, 120, 160, 40, 200, 80)], { blendMode: 'screen', mask: { draw: [circleOp(190, 130, 55, 255, 255, 255, 255)] } }),
  raster('faint', [rectOp(20, 200, 210, 40, 240, 240, 60)], { opacity: 35 }),
] } });
fixtures.push({ name: 'hidden-base-skips-stack', desc: 'invisible base must skip its clipped children (renderLayerRange i=j)', doc: { width: W, height: H, layers: [
  raster('bg', gradBackdrop()),
  raster('hidden-base', [rectOp(50, 50, 156, 156, 10, 200, 10)], { visible: false }),
  raster('orphan-child', [rectOp(70, 70, 116, 116, 240, 240, 10)], { clipped: true }),
] } });

fixtures.push({ name: 'blend-if-this-gray', desc: 'gray this-layer range keeps mid-gray band, cuts dark and bright ends', doc: { width: W, height: H, layers: [
  raster('bg', gradBackdrop()),
  raster('dark', [rectOp(0, 128, 60, 100, 20, 20, 20)], { blendIf: { channel: 'gray', thisLayer: { lo: 80, loSoft: 0, hi: 180, hiSoft: 0 }, underLayer: { lo: 0, loSoft: 0, hi: 255, hiSoft: 0 } } }),
  raster('mid', [rectOp(60, 128, 136, 100, 120, 120, 120)], { blendIf: { channel: 'gray', thisLayer: { lo: 80, loSoft: 0, hi: 180, hiSoft: 0 }, underLayer: { lo: 0, loSoft: 0, hi: 255, hiSoft: 0 } } }),
  raster('bright', [rectOp(196, 128, 60, 100, 230, 230, 230)], { blendIf: { channel: 'gray', thisLayer: { lo: 80, loSoft: 0, hi: 180, hiSoft: 0 }, underLayer: { lo: 0, loSoft: 0, hi: 255, hiSoft: 0 } } }),
] } });

fixtures.push({ name: 'blend-if-this-channel-r', desc: 'red this-layer per-channel range keeps only mid-reds', doc: { width: W, height: H, layers: [
  raster('bg', gradBackdrop()),
  raster('lowR', [rectOp(0, 128, 60, 100, 40, 0, 0)], { blendIf: { channel: 'r', thisLayer: { lo: 90, loSoft: 0, hi: 170, hiSoft: 0 }, underLayer: { lo: 0, loSoft: 0, hi: 255, hiSoft: 0 } } }),
  raster('midR', [rectOp(60, 128, 136, 100, 140, 0, 0)], { blendIf: { channel: 'r', thisLayer: { lo: 90, loSoft: 0, hi: 170, hiSoft: 0 }, underLayer: { lo: 0, loSoft: 0, hi: 255, hiSoft: 0 } } }),
  raster('hiR', [rectOp(196, 128, 60, 100, 240, 0, 0)], { blendIf: { channel: 'r', thisLayer: { lo: 90, loSoft: 0, hi: 170, hiSoft: 0 }, underLayer: { lo: 0, loSoft: 0, hi: 255, hiSoft: 0 } } }),
] } });

fixtures.push({ name: 'blend-if-under-gray', desc: 'gray under-layer range hides where base beneath is bright', doc: { width: W, height: H, layers: [
  raster('bg', gradBackdrop()),
  raster('white-base', [rectOp(80, 80, 176, 176, 255, 255, 255)]),
  raster('top', [rectOp(100, 100, 156, 156, 240, 60, 60)], { blendIf: { channel: 'gray', thisLayer: { lo: 0, loSoft: 0, hi: 255, hiSoft: 0 }, underLayer: { lo: 0, loSoft: 0, hi: 150, hiSoft: 0 } } } ),
] } });

fixtures.push({ name: 'blend-if-under-channel-g', desc: 'green under-layer per-channel range', doc: { width: W, height: H, layers: [
  raster('bg', gradBackdrop()),
  raster('green-base', [rectOp(80, 80, 176, 176, 0, 200, 0)]),
  raster('top', [rectOp(100, 100, 156, 156, 60, 60, 240)], { blendIf: { channel: 'g', thisLayer: { lo: 0, loSoft: 0, hi: 255, hiSoft: 0 }, underLayer: { lo: 0, loSoft: 0, hi: 120, hiSoft: 0 } } } ),
] } });

fixtures.push({ name: 'blend-if-multilayer-under', desc: 'under-layer sampled through visible base + clipped child stack', doc: { width: W, height: H, layers: [
  raster('bg', gradBackdrop()),
  raster('base', [rectOp(60, 60, 136, 136, 100, 100, 250)]),
  raster('clipped-child', [rectOp(70, 70, 116, 116, 40, 160, 240)], { clipped: true, blendMode: 'screen' }),
  raster('top', [rectOp(90, 90, 166, 166, 240, 240, 60)], { blendIf: { channel: 'gray', thisLayer: { lo: 0, loSoft: 0, hi: 255, hiSoft: 0 }, underLayer: { lo: 0, loSoft: 0, hi: 200, hiSoft: 0 } } } ),
] } });

const manifest = {
  version: 1,
  canvas: { width: W, height: H },
  note: 'Phase-1 CPU oracle references. sha256 is of the reference PNG file; rgbaSha256 is of the raw straight-alpha RGBA render the runner reproduces. GPU/CDP phase 2: see README.md + gpu-cdp.mjs.',
  fixtures: [],
};
let totalBytes = 0;
for (const fx of fixtures) {
  const { width, height, data } = renderDoc(fx.doc);
  const out = await sharp(Buffer.from(data), { raw: { width, height, channels: 4 } }).png().toBuffer();
  fs.writeFileSync(path.join(fixturesDir, fx.name + '.doc.json'), JSON.stringify(fx.doc));
  fs.writeFileSync(path.join(fixturesDir, fx.name + '.ref.png'), out);
  const sha = crypto.createHash('sha256').update(out).digest('hex');
  const rgbaSha = crypto.createHash('sha256').update(Buffer.from(data)).digest('hex');
  totalBytes += out.length;
  manifest.fixtures.push({
    name: fx.name,
    description: fx.desc,
    doc: fx.name + '.doc.json',
    reference: fx.name + '.ref.png',
    width, height,
    sha256: sha,
    rgbaSha256: rgbaSha,
    bytes: out.length,
  });
}
fs.writeFileSync(path.join(fixturesDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
const mb = totalBytes / 1048576;
console.log('fixtures:', fixtures.length, '| total ref bytes:', totalBytes, '(' + mb.toFixed(2) + ' MB)');
if (mb >= 5) { console.error('ERROR: fixture budget exceeded (>= 5 MB)'); process.exit(1); }
console.log('manifest written to', path.join(fixturesDir, 'manifest.json'));

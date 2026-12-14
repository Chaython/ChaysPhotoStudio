// Render-corpus runner — phase-1 CPU oracle comparison.
//
// For every fixture in scripts/render-corpus/fixtures/manifest.json:
//   1. verify the pinned reference PNG on disk matches its manifest sha256;
//   2. render the fixture document with the pure-Node CPU compositor
//      (render-corpus/cpu-render.mjs, semantic reference: renderLayerRange in
//      src/editor/engine/document.ts);
//   3. compare the rendered straight-alpha RGBA bytes against the manifest's
//      rgbaSha256 (exact pin) and the decoded reference PNG (pixel-diff stats).
//
// Prints per-fixture PASS/FAIL + pixel-diff stats; exits non-zero on any
// mismatch, missing file, or hash-integrity failure.
//
// Usage: node --import ./scripts/runner.mjs scripts/run-render-corpus.mjs
//        [--filter <substring>] [--tolerance <0-255 channel delta>] [--dump <dir>]
//        (--dump writes actual renders as PNG for debugging)
//
// GPU/CDP phase 2 (GPU vs CPU cross-test): see render-corpus/README.md.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { renderDoc } from './render-corpus/cpu-render.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturesDir = path.join(here, 'render-corpus', 'fixtures');

// ---------- args ----------
const args = process.argv.slice(2);
let filter = null, tolerance = 0, dumpDir = null;
for (let k = 0; k < args.length; k++) {
  if (args[k] === '--filter') filter = args[++k];
  else if (args[k] === '--tolerance') tolerance = Number(args[++k]);
  else if (args[k] === '--dump') dumpDir = args[++k];
  else { console.error('unknown arg: ' + args[k]); process.exit(2); }
}
if (!Number.isInteger(tolerance) || tolerance < 0 || tolerance > 255) {
  console.error('--tolerance must be an integer 0..255'); process.exit(2);
}
if (dumpDir) fs.mkdirSync(dumpDir, { recursive: true });

const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex');

// ---------- load manifest ----------
const manifestPath = path.join(fixturesDir, 'manifest.json');
if (!fs.existsSync(manifestPath)) {
  console.error('FAIL: missing ' + manifestPath + ' — run: node scripts/render-corpus/gen-refs.mjs');
  process.exit(1);
}
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
if (!Array.isArray(manifest.fixtures) || manifest.fixtures.length === 0) {
  console.error('FAIL: manifest contains no fixtures'); process.exit(1);
}

let pass = 0, fail = 0, skipped = 0;
const failures = [];

for (const fx of manifest.fixtures) {
  if (filter && !fx.name.includes(filter)) { skipped++; continue; }
  const label = fx.name.padEnd(26);
  try {
    // 1. pinned reference integrity
    const refPath = path.join(fixturesDir, fx.reference);
    const docPath = path.join(fixturesDir, fx.doc);
    if (!fs.existsSync(refPath)) throw new Error('missing reference ' + fx.reference);
    if (!fs.existsSync(docPath)) throw new Error('missing doc ' + fx.doc);
    const refPng = fs.readFileSync(refPath);
    const refSha = sha256(refPng);
    if (refSha !== fx.sha256) throw new Error('reference sha256 mismatch (file pinned as ' + fx.sha256.slice(0, 12) + '…, found ' + refSha.slice(0, 12) + '…) — regenerate with gen-refs.mjs');

    // 2. render the document with the CPU oracle
    const doc = JSON.parse(fs.readFileSync(docPath, 'utf8'));
    if (doc.width !== fx.width || doc.height !== fx.height) {
      throw new Error('doc dims ' + doc.width + 'x' + doc.height + ' != manifest ' + fx.width + 'x' + fx.height);
    }
    const t0 = process.hrtime.bigint();
    const { width, height, data } = renderDoc(doc);
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    if (width !== fx.width || height !== fx.height) throw new Error('render dims mismatch');

    // 3a. exact pin: sha256 of raw straight-alpha RGBA
    const renderSha = sha256(Buffer.from(data));
    const exact = renderSha === fx.rgbaSha256;

    // 3b. pixel-diff stats vs decoded reference PNG
    const ref = await sharp(refPng).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    if (ref.info.width !== width || ref.info.height !== height || ref.info.channels !== 4) {
      throw new Error('reference PNG decode dims/channels mismatch: ' + ref.info.width + 'x' + ref.info.height + ' ch=' + ref.info.channels);
    }
    const refData = ref.data;
    let diffPixels = 0, maxDelta = 0, sumDelta = 0;
    for (let p = 0; p < data.length; p += 4) {
      let px = 0;
      for (let c = 0; c < 4; c++) {
        const d = Math.abs(data[p + c] - refData[p + c]);
        if (d > 0) { px++; sumDelta += d; if (d > maxDelta) maxDelta = d; }
      }
      if (px) diffPixels++;
    }
    const totalPx = width * height;
    const withinTolerance = diffPixels === 0 || maxDelta <= tolerance;

    if (dumpDir) {
      fs.writeFileSync(path.join(dumpDir, fx.name + '.actual.png'),
        await sharp(Buffer.from(data), { raw: { width, height, channels: 4 } }).png().toBuffer());
    }

    // exact sha pin always passes; otherwise fall back to the pixel tolerance
    // (with the default tolerance 0 this is equivalent to a byte-exact match)
    const ok = exact || withinTolerance;
    const stats = 'diffPx=' + diffPixels + '/' + totalPx +
      ' maxD=' + maxDelta + ' meanD=' + (sumDelta / (totalPx * 4)).toFixed(4) +
      ' ' + ms.toFixed(1) + 'ms';
    if (ok) {
      pass++;
      console.log('PASS ' + label + ' ' + stats + (exact ? '' : ' (within tolerance ' + tolerance + ')'));
    } else {
      fail++;
      const why = 'sha256 mismatch; max channel delta ' + maxDelta + ' > tolerance ' + tolerance;
      console.log('FAIL ' + label + ' ' + why + ' | ' + stats);
      failures.push(fx.name + ': ' + why);
    }
  } catch (e) {
    fail++;
    console.log('FAIL ' + label + ' ERROR: ' + e.message);
    failures.push(fx.name + ': ' + e.message);
  }
}

console.log('');
console.log('render-corpus: ' + pass + ' passed, ' + fail + ' failed, ' + skipped + ' skipped (filter)');
if (failures.length) {
  console.log('failures:');
  for (const f of failures) console.log('  - ' + f);
}
process.exitCode = fail > 0 ? 1 : 0;

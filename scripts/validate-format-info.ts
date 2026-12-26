// Headless validation of the export-format catalog and import accept string in
// src/editor/formats/index.ts (FORMAT_INFO, IMPORT_ACCEPT). Pure data; the
// decoders/archive helpers are covered by validate-formats-helpers.ts.
import assert from 'node:assert/strict'
import { FORMAT_INFO, IMPORT_ACCEPT } from '../src/editor/formats/index'

// FORMAT_INFO lists twelve export formats with alpha flags and extensions.
{
  assert.strictEqual(FORMAT_INFO.length, 12, 'twelve export formats')
  assert.deepStrictEqual(FORMAT_INFO.map(f => f.id), ['png', 'jpeg', 'pdf', 'webp', 'tiff', 'bmp', 'tga', 'qoi', 'ppm', 'ico', 'ora', 'psd'], 'format ids')
  assert.strictEqual(FORMAT_INFO.find(f => f.id === 'png')?.alpha, true, 'png keeps alpha')
  assert.strictEqual(FORMAT_INFO.find(f => f.id === 'jpeg')?.alpha, false, 'jpeg flattens (no alpha)')
  assert.strictEqual(FORMAT_INFO.find(f => f.id === 'tiff')?.ext, 'tif', 'tiff extension')
}

// IMPORT_ACCEPT is the Photopea accept list plus the native .zproj.json entry.
{
  assert.ok(IMPORT_ACCEPT.endsWith('.zproj.json'), 'accept ends with the native project extension')
  assert.ok(IMPORT_ACCEPT.includes('.png'), 'accept includes png')
}

console.log('formats: FORMAT_INFO export catalog and IMPORT_ACCEPT accept string verified.')
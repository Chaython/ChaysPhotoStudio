// Headless validation of the Photopea import-format helpers in
// src/editor/formats/photopea-formats.ts (fileExtension, publishedFormatKind,
// isPhotopeaPublishedExtension, isVideoImport) and the structured-document gate
// hasDedicatedDocumentParser in src/editor/formats/structured.ts. All pure.
import assert from 'node:assert/strict'
import { fileExtension, publishedFormatKind, isPhotopeaPublishedExtension, isVideoImport, PHOTOPEA_COMPLEX_EXTENSIONS, PHOTOPEA_RASTER_EXTENSIONS, PHOTOPEA_RAW_EXTENSIONS, PHOTOPEA_ANIMATED_EXTENSIONS, EXTRA_IMPORT_EXTENSIONS, PHOTOPEA_IMPORT_ACCEPT, decodePublishedFormatPreview } from '../src/editor/formats/photopea-formats'

import { hasDedicatedDocumentParser } from '../src/editor/formats/structured'

// fileExtension lowercases and strips any query/fragment; no dot yields empty.
{
  assert.strictEqual(fileExtension('Photo.JPG'), 'jpg', 'lowercased extension')
  assert.strictEqual(fileExtension('README'), '', 'no extension')
  assert.strictEqual(fileExtension('a.png?x=1'), 'png', 'query string stripped')
}

// publishedFormatKind buckets an extension into raw/video/complex/raster/extra.
{
  assert.strictEqual(publishedFormatKind('a.psd'), 'complex', 'psd is complex')
  assert.strictEqual(publishedFormatKind('a.jpg'), 'raster', 'jpg is raster')
  assert.strictEqual(publishedFormatKind('a.mp4'), 'video', 'mp4 is video')
  assert.strictEqual(publishedFormatKind('a.xyz'), null, 'unknown extension is null')
}

// isPhotopeaPublishedExtension is true exactly when a kind resolves.
assert.strictEqual(isPhotopeaPublishedExtension('a.psd'), true, 'psd is published')
assert.strictEqual(isPhotopeaPublishedExtension('a.xyz'), false, 'unknown is not published')

// isVideoImport matches a video extension or a video/* MIME type.
assert.strictEqual(isVideoImport({ name: 'a.mp4' }), true, 'mp4 name is video')
assert.strictEqual(isVideoImport({ type: 'video/quicktime' }), true, 'video MIME is video')
assert.strictEqual(isVideoImport({ name: 'a.jpg' }), false, 'jpg is not video')

// hasDedicatedDocumentParser is true only for document formats with a parser.
assert.strictEqual(hasDedicatedDocumentParser('a.svg'), true, 'svg has a parser')
assert.strictEqual(hasDedicatedDocumentParser('a.psd'), false, 'psd is not a dedicated doc')
assert.strictEqual(hasDedicatedDocumentParser('a.jpg'), false, 'jpg is not a dedicated doc')

// The Photopea extension tables drive publishedFormatKind; spot-check membership.
assert.ok(PHOTOPEA_COMPLEX_EXTENSIONS.includes('psd'), 'psd is complex')
assert.ok(PHOTOPEA_RASTER_EXTENSIONS.includes('png'), 'png is raster')
assert.ok(PHOTOPEA_RAW_EXTENSIONS.includes('cr2'), 'cr2 is raw')
assert.ok(PHOTOPEA_ANIMATED_EXTENSIONS.includes('gif') && PHOTOPEA_ANIMATED_EXTENSIONS.includes('mp4'), 'gif/mp4 are animated')
assert.ok(EXTRA_IMPORT_EXTENSIONS.includes('qoi'), 'qoi is an extra import')
assert.strictEqual(typeof PHOTOPEA_IMPORT_ACCEPT, 'string', 'import accept is a string')

// decodePublishedFormatPreview headlessly: no canvas decoder exists, so a
// recognized file names its extension in the failure instead of previewing.
await assert.rejects(
  () => decodePublishedFormatPreview(new Blob([Uint8Array.from([1, 2, 3, 4])]), 'x.png'),
  /PNG file is recognized, but this runtime has no decoder/,
  'a recognized file fails with its extension headlessly',
)

// fileExtension edge cases: dot-only / multi-dot / query-only / empty all resolve sanely.
{
  assert.strictEqual(fileExtension('a.'), '', 'trailing dot yields empty extension')
  assert.strictEqual(fileExtension('a.b.png'), 'png', 'multi-dot takes the last segment')
  assert.strictEqual(fileExtension('a?x=1'), '', 'query-only name has no extension')
  assert.strictEqual(fileExtension(''), '', 'empty name yields empty extension')
}

// publishedFormatKind bucket priority and case-insensitivity.
{
  assert.strictEqual(publishedFormatKind('a.gif'), 'raster', 'gif is raster (animated group is not a kind)')
  assert.strictEqual(publishedFormatKind('a.webm'), 'video', 'webm is video')
  assert.strictEqual(publishedFormatKind('a.GIF'), 'raster', 'extension matching is case-insensitive')
  assert.strictEqual(publishedFormatKind('a.cr2'), 'raw', 'cr2 is raw')
}

// isVideoImport: a video filename wins even when the MIME type says image.
assert.strictEqual(isVideoImport({ name: 'a.mp4', type: 'image/png' }), true, 'video name beats image MIME')

console.log('photopea-formats: fileExtension/publishedFormatKind/isVideoImport, extension tables, and structured document gate verified. Preview decoding names the extension when no decoder exists.')

// Headless validation of the Photopea import-format helpers in
// src/editor/formats/photopea-formats.ts (fileExtension, publishedFormatKind,
// isPhotopeaPublishedExtension, isVideoImport) and the structured-document gate
// hasDedicatedDocumentParser in src/editor/formats/structured.ts. All pure.
import assert from 'node:assert/strict'
import { fileExtension, publishedFormatKind, isPhotopeaPublishedExtension, isVideoImport } from '../src/editor/formats/photopea-formats'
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

console.log('photopea-formats: fileExtension/publishedFormatKind/isVideoImport and structured document gate verified.')
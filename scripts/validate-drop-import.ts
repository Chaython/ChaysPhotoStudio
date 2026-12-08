// Window-wide drag/drop must accept every format openFiles() supports and
// route structured documents (notably PDF) through the document importer,
// rather than the single-raster Smart Object placement path.
import assert from 'node:assert/strict'
import {
  isDocumentImportFile, isSupportedImportFile, isVideoImport,
} from '../src/editor/formats/photopea-formats'

const file = (name: string, type = '') => ({ name, type })

assert.equal(isSupportedImportFile(file('page.pdf', 'application/pdf')), true,
  'PDF MIME is accepted by the drop target')
assert.equal(isSupportedImportFile(file('page.pdf')), true,
  'PDF extension is accepted even when the browser omits the MIME type')
assert.equal(isDocumentImportFile(file('page.pdf', 'application/pdf')), true,
  'PDF is opened as a document, preserving text, vectors and pages')
assert.equal(isDocumentImportFile(file('page.pdf')), true,
  'PDF is still a document when the MIME type is missing')
assert.equal(isDocumentImportFile(file('page.bin', 'application/pdf')), true,
  'PDF MIME without a filename extension is still a document')

assert.equal(isSupportedImportFile(file('art.psd')), true,
  'PSD is accepted by the drop target')
assert.equal(isDocumentImportFile(file('art.psd')), true,
  'PSD opens as a layered document instead of a flattened Smart Object')
assert.equal(isDocumentImportFile(file('icon.svg', 'image/svg+xml')), true,
  'SVG uses the structured document importer')
assert.equal(isDocumentImportFile(file('photo.png', 'image/png')), false,
  'ordinary images still use Smart Object placement')
assert.equal(isDocumentImportFile(file('clip.mp4', 'video/mp4')), false,
  'videos still use the video picker / placement path')
assert.equal(isVideoImport(file('clip.mp4', 'video/mp4')), true)

assert.equal(isSupportedImportFile(file('photo.nef')), true,
  'RAW extensions are accepted even when the browser reports no MIME type')
assert.equal(isDocumentImportFile(file('photo.nef')), false,
  'RAW keeps its Smart Object placement behavior')
assert.equal(isSupportedImportFile(file('notes.txt', 'text/plain')), false,
  'unknown files are still rejected')

console.log('Drag/drop PDF and document import routing validated')

// Headless validation of the PDF-family dispatch in
// src/editor/formats/pdf-family.ts and the browser guard of renderPdfPages in
// src/editor/formats/pdf-render.ts: the header dispatch and the browser-only
// rendering refusal run without a document parser.
import assert from 'node:assert/strict'
import { parsePdfFamily } from '../src/editor/formats/pdf-family'
import { renderPdfPages } from '../src/editor/formats/pdf-render'

const enc = new TextEncoder()
// A .pdf name without the %PDF- signature is rejected by the dispatch.
await assert.rejects(parsePdfFamily(enc.encode('not a pdf at all'), 'doc.pdf'), /Invalid PDF header: %PDF signature not found/)
// A %PDF- marker anywhere in the bytes dispatches to the renderer, which is
// browser-only headlessly.
await assert.rejects(parsePdfFamily(enc.encode('%%PDF-1.4 junk trailer'), 'doc.pdf'), /PDF rendering requires a browser/)
// renderPdfPages refuses before any size or page checks headlessly.
await assert.rejects(renderPdfPages(new Uint8Array(100), 'x.pdf'), /PDF rendering requires a browser/)

console.log('pdf-family-render: header dispatch, marker delegation and the browser-only render guard verified.')
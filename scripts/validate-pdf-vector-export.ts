// Headless validation of the outline and named-destination writers in
// src/editor/formats/pdf-vector-export.ts. Both are pure pdf-lib catalog
// surgery over a real PDFDocument: no canvas, no artboard state, no DOM.
import assert from 'node:assert/strict'
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFPage, PDFString } from 'pdf-lib'
import { writePdfNamedDestinations, writePdfOutline } from '../src/editor/formats/pdf-vector-export'
import type { PdfSourceNamedDestination, PdfSourceOutline, PdfSourceOutlineDest } from '../src/editor/types'

function dest(targetPage: number, type = 'XYZ', args: Array<number | null> = [0, 0, null], scale = 1): PdfSourceOutlineDest {
  return { type, args, scale, originX: 0, originY: 0, targetPage }
}

function nameInTree(pdf: PDFDocument, tree: PDFDict, name: string): PDFArray | null {
  const names = pdf.context.lookup(tree.get(PDFName.of('Names')), PDFArray)
  if (!names) return null
  for (let index = 0; index < names.size(); index += 2) {
    if ((names.get(index) as PDFString).decodeText() === name) {
      const found = pdf.context.lookup(names.get(index + 1))
      return found instanceof PDFArray ? found : null
    }
  }
  return null
}

// writePdfNamedDestinations: the name tree under /Names/Dests.
{
  const pdf = await PDFDocument.create()
  const page = await pdf.addPage([300, 200])
  const targets = new Map<number, { page: PDFPage; pointsPerPixel: number }>([[1, { page, pointsPerPixel: 2 }]])
  assert.strictEqual(writePdfNamedDestinations(pdf, undefined, targets), 0, 'undefined destinations write nothing')
  assert.strictEqual(writePdfNamedDestinations(pdf, [], targets), 0, 'an empty list writes nothing')
  assert.strictEqual(writePdfNamedDestinations(pdf, [{ name: 'off', dest: dest(2) }], targets), 0, 'an unmapped target page writes nothing')
  const entry: PdfSourceNamedDestination = { name: 'top', dest: dest(1, 'FitH', [10, null]) }
  assert.strictEqual(writePdfNamedDestinations(pdf, [entry], targets), 1, 'one mapped destination writes one')
  const names = pdf.catalog.lookupMaybe(PDFName.of('Names'), PDFDict)
  assert.ok(names, 'the catalog carries a Names dict')
  const tree = names!.lookupMaybe(PDFName.of('Dests'), PDFDict)
  assert.ok(tree, 'the Names dict carries Dests')
  const array = nameInTree(pdf, tree!, 'top')
  assert.ok(array, 'the destination is stored under its name')
  assert.strictEqual(array!.size(), 3, 'page ref, style and one scaled FitH coordinate')
  assert.strictEqual(array!.get(0), page.ref, 'the destination points at the target page')
  assert.strictEqual((array!.get(1) as PDFName).decodeText(), 'FitH', 'the destination style')
  assert.strictEqual((array!.get(2) as PDFNumber).asNumber(), 20, 'the coordinate is scaled by scale * pointsPerPixel')
  // The existing-Names branch replaces Dests with the new entries only.
  assert.strictEqual(writePdfNamedDestinations(pdf, [{ name: 'bot', dest: dest(1) }], targets), 1, 'the second write replaces Dests')
  const tree2 = pdf.catalog.lookupMaybe(PDFName.of('Names'), PDFDict)!.lookupMaybe(PDFName.of('Dests'), PDFDict)!
  assert.ok(nameInTree(pdf, tree2, 'bot'), 'the new name is present')
  assert.strictEqual(nameInTree(pdf, tree2, 'top'), null, 'the replaced name is gone')
}

// writePdfOutline: the bookmark tree under /Outlines.
{
  const pdf = await PDFDocument.create()
  const page = await pdf.addPage([300, 200])
  const targets = new Map<number, { page: PDFPage; pointsPerPixel: number }>([[1, { page, pointsPerPixel: 1 }]])
  assert.strictEqual(writePdfOutline(pdf, undefined, targets), 0, 'undefined outline writes nothing')
  assert.strictEqual(writePdfOutline(pdf, [], targets), 0, 'an empty outline writes nothing')
  const outline: PdfSourceOutline[] = [
    { title: 'Intro', dest: dest(1), items: [] },
    { title: '', url: 'https://example.com', items: [] },
    { title: 'Parent', items: [
      { title: 'Child', dest: dest(1), items: [] },
      { title: 'Ghost', dest: dest(2), items: [] },
    ] },
    { title: 'Closed', closed: true, items: [{ title: 'Kid', dest: dest(1), items: [] }] },
  ]
  // Counts: Intro 1 + link 1 + Parent (1 + 2 children) + Closed (1 + 1 child).
  assert.strictEqual(writePdfOutline(pdf, outline, targets), 7, 'the bookmark count adds up')
  const root = pdf.catalog.lookupMaybe(PDFName.of('Outlines'), PDFDict)!
  assert.strictEqual((root.get(PDFName.of('Count')) as PDFNumber).asNumber(), 7, 'the root count matches')
  let item = pdf.context.lookup(root.get(PDFName.of('First')), PDFDict)!
  assert.strictEqual((item.get(PDFName.of('Title')) as PDFHexString).decodeText(), 'Intro', 'the first title')
  const firstDest = pdf.context.lookup(item.get(PDFName.of('Dest')), PDFArray)!
  assert.strictEqual(firstDest.size(), 5, 'an XYZ destination carries page, style and three coordinates')
  assert.strictEqual(firstDest.get(0), page.ref, 'the bookmark points at the target page')
  item = pdf.context.lookup(item.get(PDFName.of('Next'))!, PDFDict)!
  assert.strictEqual((item.get(PDFName.of('Title')) as PDFHexString).decodeText(), 'Untitled', 'an empty title falls back')
  const action = item.lookupMaybe(PDFName.of('A'), PDFDict)!
  assert.strictEqual((action.get(PDFName.of('URI')) as PDFHexString).decodeText(), 'https://example.com', 'the uri survives')
  item = pdf.context.lookup(item.get(PDFName.of('Next'))!, PDFDict)!
  assert.strictEqual((item.get(PDFName.of('Title')) as PDFHexString).decodeText(), 'Parent', 'the third bookmark')
  assert.strictEqual((item.get(PDFName.of('Count')) as PDFNumber).asNumber(), 2, 'the parent counts its children')
  const child = pdf.context.lookup(item.get(PDFName.of('First'))!, PDFDict)!
  assert.ok(child.lookupMaybe(PDFName.of('Dest'), PDFArray), 'the mapped child keeps its destination')
  const ghost = pdf.context.lookup(item.get(PDFName.of('Next'))!, PDFDict)!
  assert.strictEqual(ghost.get(PDFName.of('Dest')), undefined, 'an unmapped child keeps no destination')
  item = pdf.context.lookup(item.get(PDFName.of('Next'))!, PDFDict)!
  assert.strictEqual((item.get(PDFName.of('Title')) as PDFHexString).decodeText(), 'Closed', 'the closed bookmark')
  assert.strictEqual((item.get(PDFName.of('Count')) as PDFNumber).asNumber(), -1, 'a closed bookmark negates its child count')
  assert.ok(pdf.context.lookup(root.get(PDFName.of('First')), PDFDict)!.get(PDFName.of('Prev')) === undefined, 'the first bookmark has no Prev')
}

// Style flags and the title colour.
{
  const pdf = await PDFDocument.create()
  const page = await pdf.addPage([300, 200])
  const targets = new Map<number, { page: PDFPage; pointsPerPixel: number }>([[1, { page, pointsPerPixel: 1 }]])
  assert.strictEqual(writePdfOutline(pdf, [{ title: 'S', color: [0.1, 0.2, 0.3], bold: true, italic: true, items: [] }], targets), 1, 'one styled bookmark')
  const root = pdf.catalog.lookupMaybe(PDFName.of('Outlines'), PDFDict)!
  const item = pdf.context.lookup(root.get(PDFName.of('First')), PDFDict)!
  assert.strictEqual((item.get(PDFName.of('F')) as PDFNumber).asNumber(), 3, 'bold + italic style flags')
  const color = pdf.context.lookup(item.get(PDFName.of('C')), PDFArray)!
  assert.strictEqual(color.size(), 3, 'the title colour is written')
  assert.strictEqual((color.get(0) as PDFNumber).asNumber(), 0.1, 'the red component')
}

console.log('pdf-vector-export: writePdfNamedDestinations name tree and writePdfOutline bookmark counts, prev/next links, uri actions, style flags and title fallback verified.')
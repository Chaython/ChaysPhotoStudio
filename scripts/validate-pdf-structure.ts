/**
 * The structure of an exported PDF is sound.
 *
 * The export writes a new document from the pages, the annotations and the
 * forms of an imported PDF. A reference that points at nothing, a page object
 * outside the page tree or a field without an appearance makes the result
 * unreadable for a viewer, so the output is checked for those faults.
 */
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFBool,
  PDFNull,
  PDFStream,
  PDFString,
  StandardFonts,
} from 'pdf-lib'
import { documentToVectorPdf, type PdfFontLoader, type VectorPdfOptions } from '../src/editor/formats/pdf-export'
import {
  deletePdfPages,
  extractPdfPages,
  loadPdfDocument,
  mergePdfDocuments,
  reorderPdfPages,
} from '../src/editor/formats/pdf-pages'
import { copyPdfStructureTree, pdfStructureParents, pdfStructureRoles, writePdfStructureTree } from '../src/editor/formats/pdf-structure'
import type { Layer, PsDocument } from '../src/editor/types'

// A real 1x1 PNG: the writer validates the signature of the payload.
const png = Uint8Array.from(Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
))

Object.defineProperty(globalThis, 'document', {
  configurable: true,
  value: {
    createElement: () => ({
      width: 0,
      height: 0,
      getContext: () => ({
        set fillStyle(_: string) {},
        fillRect: () => {},
        drawImage: () => {},
      }),
      toBlob(cb: (blob: Blob) => void) {
        cb(new Blob([png], { type: 'image/png' }))
      },
    }),
  },
})

function fakeCanvas(width: number, height: number): HTMLCanvasElement {
  return {
    width,
    height,
    toBlob(cb: (blob: Blob) => void) {
      cb(new Blob([png], { type: 'image/png' }))
    },
  } as unknown as HTMLCanvasElement
}

function makeLayer(partial: Partial<Layer>): Layer {
  return {
    id: `layer-${Math.random()}`,
    name: 'Layer',
    kind: 'raster',
    visible: true,
    opacity: 100,
    blendMode: 'normal',
    locked: false,
    clipped: false,
    canvas: null,
    source: null,
    transform: null,
    smartFilters: [],
    mask: null,
    maskEnabled: true,
    vectorMask: null,
    adjustment: null,
    text: null,
    shape: null,
    blendIf: null,
    fx: null,
    _v: 1,
    ...partial,
  } as unknown as Layer
}

const fontLoader: PdfFontLoader = async (_role, _style, fileName) => {
  try {
    return new Uint8Array(readFileSync(join('public', 'fonts', fileName)))
  } catch {
    return null
  }
}

const options = (): VectorPdfOptions => ({
  metadata: { title: 'Structure', author: 'Studio' },
  prepareLayer: () => null,
  flatten: () => fakeCanvas(200, 100),
  fontLoader,
})

function makeDoc(layers: Layer[], extra: Partial<PsDocument> = {}): PsDocument {
  return {
    width: 200,
    height: 100,
    layers,
    resolutionPpi: 100,
    channelView: 'rgb',
    channelTarget: 'composite',
    previewFilter: null,
    previewAdjustment: null,
    _stroke: null,
    _liveDrag: null,
    activeArtboardId: null,
    ...extra,
  } as unknown as PsDocument
}

/** A source document with a form, an annotation, a link and a script. */
async function richSource(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([200, 100])
  const second = doc.addPage([200, 100])
  const font = await doc.embedFont(StandardFonts.Helvetica)
  page.drawText('First page', { x: 10, y: 80, size: 10, font })
  second.drawText('Second page', { x: 10, y: 80, size: 10, font })
  // A text field with a value.
  const field = doc.context.register(doc.context.obj({
    Type: 'Annot', Subtype: 'Widget', FT: 'Tx', T: PDFString.of('Name'),
    Rect: [20, 40, 120, 60], V: PDFString.of('Ada'),
  }))
  page.node.addAnnot(field)
  // A link to the second page.
  page.node.addAnnot(doc.context.register(doc.context.obj({
    Type: 'Annot', Subtype: 'Link', Rect: [10, 10, 60, 30],
    A: doc.context.register(doc.context.obj({
      S: 'GoTo', D: [second.ref, 'Fit'],
    })),
  })))
  // A highlight with a comment.
  page.node.addAnnot(doc.context.register(doc.context.obj({
    Type: 'Annot', Subtype: 'Highlight', Rect: [10, 70, 80, 84],
    Contents: PDFString.of('A note'), T: PDFString.of('Reviewer'),
  })))
  doc.catalog.set(PDFName.of('AcroForm'), doc.context.register(doc.context.obj({
    Fields: doc.context.obj([field]),
    DA: PDFString.of('/Helv 0 Tf 0 g'),
    NeedAppearances: true,
  })))
  // An outline, a named destination and a script.
  const outline = doc.context.register(doc.context.obj({
    Type: 'Outlines', First: doc.context.register(doc.context.obj({
      Title: PDFString.of('Chapter'), Dest: [second.ref, 'Fit'],
    })),
  }))
  doc.catalog.set(PDFName.of('Outlines'), outline)
  const names = doc.context.obj({
    Dests: doc.context.obj({ Names: [PDFString.of('end'), [second.ref, 'Fit']] }),
    JavaScript: doc.context.obj({
      Names: [PDFString.of('Hello'), doc.context.register(doc.context.obj({
        S: 'JavaScript', JS: PDFString.of('app.alert("hello");'),
      }))],
    }),
  })
  doc.catalog.set(PDFName.of('Names'), names)
  doc.catalog.set(PDFName.of('AA'), doc.context.obj({
    WC: doc.context.register(doc.context.obj({
      S: 'JavaScript', JS: PDFString.of('app.alert("bye");'),
    })),
  }))
  doc.catalog.set(PDFName.of('ViewerPreferences'), doc.context.obj({ FitWindow: true }))
  doc.catalog.set(PDFName.of('Lang'), PDFString.of('en-US'))
  doc.catalog.set(PDFName.of('PageLabels'), doc.context.obj({
    Nums: [PDFNumber.of(0), doc.context.obj({ S: PDFName.of('r'), St: 1 })],
  }))
  doc.catalog.set(PDFName.of('Legal'), PDFString.of('Copyright'))
  // An attachment.
  const file = doc.context.stream(new TextEncoder().encode('attachment'), {
    Type: 'EmbeddedFile',
  })
  const spec = doc.context.register(doc.context.obj({
    Type: 'Filespec', F: PDFString.of('notes.txt'), UF: PDFString.of('notes.txt'),
    EF: doc.context.obj({ F: doc.context.register(file) }),
  }))
  names.set(PDFName.of('EmbeddedFiles'),
    doc.context.obj({ Names: [PDFString.of('notes.txt'), spec] }))
  return doc.save()
}

/** Every reference of the document must point at an object that exists. */
function danglingRefs(pdf: PDFDocument): string[] {
  const broken: string[] = []
  const seen = new Set<string>()
  const visit = (value: unknown, where: string): void => {
    if (value instanceof PDFRef) {
      const key = value.toString()
      if (seen.has(key)) return
      seen.add(key)
      if (pdf.context.lookup(value) === undefined) broken.push(`${where} -> ${key}`)
      return
    }
    if (value instanceof PDFDict) {
      for (const [key, entry] of value.entries()) visit(entry, `${where}${key.toString()}`)
      return
    }
    if (value instanceof PDFArray) {
      value.asArray().forEach((entry, index) => visit(entry, `${where}[${index}]`))
    }
  }
  for (const [ref, object] of pdf.context.enumerateIndirectObjects()) {
    visit(object, `${ref.toString()}`)
  }
  return broken
}

/** The number of page objects in the document, including the ones no tree names. */
function pageObjects(pdf: PDFDocument): number {
  let count = 0
  for (const [, object] of pdf.context.enumerateIndirectObjects()) {
    if (object instanceof PDFDict &&
        object.lookupMaybe(PDFName.of('Type'), PDFName)?.decodeText() === 'Page') count++
  }
  return count
}

/** The names of the fields whose widget shows nothing. */
function fieldsWithoutAppearance(pdf: PDFDocument): string[] {
  const missing: string[] = []
  for (const field of pdf.getForm().getFields()) {
    for (const widget of field.acroField.getWidgets()) {
      const appearance = widget.dict.lookupMaybe(PDFName.of('AP'), PDFDict)
      const normal = appearance?.lookupMaybe(PDFName.of('N'), PDFStream) ??
        appearance?.lookupMaybe(PDFName.of('N'), PDFDict)
      if (!normal) missing.push(field.getName() || '(unnamed)')
    }
  }
  return missing
}

/** The document is sound: nothing dangles, no stray page, every field shows. */
function assertSound(pdf: PDFDocument, pages: number, label: string): void {
  const broken = danglingRefs(pdf)
  assert.deepEqual(broken, [], `${label}: every reference points at an object`)
  assert.equal(pdf.getPageCount(), pages, `${label}: the document has the expected pages`)
  assert.equal(pageObjects(pdf), pages,
    `${label}: the document holds no page outside its page tree`)
  assert.deepEqual(fieldsWithoutAppearance(pdf), [],
    `${label}: every field of the document shows its value`)
}

// ---------- the export of an imported PDF is sound ----------
const source = await richSource()
const richSourcePdfId = 'rich-source'
// The import recovers the form control, the link and the mark of the source as
// layers of their own. A control and a link are semantic state, so an export
// that did not recover them would fail closed instead of losing them.
const recoveredLayers = [
  ...[1, 2].map(pageNumber => makeLayer({
    kind: 'raster',
    name: `PDF Page ${pageNumber} · Visual reference`,
    visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber, visualReference: true, rasterScale: 1,
      sourceUserUnit: 1, sourcePdfId: richSourcePdfId,
    },
  })),
  makeLayer({
    kind: 'text',
    name: 'PDF P1 · Field: Name',
    visible: false,
    text: {
      content: 'Ada', fontFamily: 'Arial', fontSize: 12, color: '#000000',
      bold: false, italic: false, align: 'left', lineHeight: 1.2, tracking: 0,
      x: 22, y: 42,
    },
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, editableObject: 'formText',
      sourceObjectKey: 'pdf:p1:widget:0', sourceFieldName: 'Name',
      sourceText: 'Ada', sourceWidgetRect: [20, 40, 100, 20],
      sourcePdfRect: [20, 40, 120, 60], defaultHidden: true,
      sourcePdfId: richSourcePdfId,
    },
  }),
  makeLayer({
    kind: 'shape',
    name: 'PDF P1 · Link: second page',
    visible: false,
    shape: {
      shape: 'rect', x: 10, y: 70, w: 50, h: 20,
      fill: '#00000000', fillOpacity: 0, stroke: null, strokeWidth: 0,
      strokeOpacity: 0, radius: 0, sides: 5, starInset: 45,
    },
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, editableObject: 'link',
      sourceAnnotationSubtype: 'Link', sourceObjectKey: 'pdf:p1:link:0',
      sourceWidgetRect: [10, 70, 50, 20], sourcePdfRect: [10, 10, 60, 30],
      defaultHidden: true, sourcePdfId: richSourcePdfId,
    },
  }),
  makeLayer({
    kind: 'shape',
    name: 'PDF P1 · Highlight: A note',
    visible: false,
    shape: {
      shape: 'rect', x: 10, y: 16, w: 70, h: 14,
      fill: '#ffff00', fillOpacity: 100, stroke: null, strokeWidth: 0,
      strokeOpacity: 0, radius: 0, sides: 5, starInset: 45,
    },
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, editableObject: 'annotationMarkup',
      sourceAnnotationSubtype: 'Highlight', sourceObjectKey: 'pdf:p1:annot:0:0',
      sourceWidgetRect: [10, 16, 70, 14], sourcePdfRect: [10, 70, 80, 84],
      sourceContents: 'A note', sourceTitle: 'Reviewer', defaultHidden: true,
      sourcePdfId: richSourcePdfId,
    },
  }),
]
const doc = makeDoc(recoveredLayers, {
  pdfSource: {
    bytes: source,
    fileName: 'rich.pdf',
    sourcePdfId: richSourcePdfId,
    pageCount: 2,
    importedPages: [0, 1],
  },
})

for (const mode of ['picture', 'structure'] as const) {
  const result = await documentToVectorPdf(doc, {
    ...options(),
    textFields: true,
    formActions: true,
    preferPdfStructure: mode === 'structure',
  })
  const pdf = await PDFDocument.load(new Uint8Array(await result.blob.arrayBuffer()), {
    updateMetadata: false,
  })
  assertSound(pdf, 2, `the export in ${mode} mode`)
  // The export writes the appearance of every field itself, so a reader must
  // not be asked to build them again.
  assert.equal(pdf.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict)
    ?.get(PDFName.of('NeedAppearances')), undefined,
  `the export in ${mode} mode does not ask for new appearances`)
  // The catalog of the source is carried over.
  assert.ok(pdf.catalog.get(PDFName.of('AA')), `the export in ${mode} mode keeps the actions`)
  assert.ok(pdf.catalog.get(PDFName.of('ViewerPreferences')),
    `the export in ${mode} mode keeps the viewer settings`)
  assert.ok(pdf.catalog.get(PDFName.of('PageLabels')),
    `the export in ${mode} mode keeps the page labels`)
  assert.ok(pdf.catalog.get(PDFName.of('Legal')),
    `the export in ${mode} mode keeps the legal notice`)
  const names = pdf.catalog.lookupMaybe(PDFName.of('Names'), PDFDict)
  assert.ok(names?.lookupMaybe(PDFName.of('EmbeddedFiles'), PDFDict),
    `the export in ${mode} mode keeps the attachments`)
  assert.ok(names?.lookupMaybe(PDFName.of('JavaScript'), PDFDict),
    `the export in ${mode} mode keeps the scripts`)
}

// ---------- the page operations keep the document sound ----------
const extracted = await loadPdfDocument(await extractPdfPages(source, [1]))
assertSound(extracted, 1, 'the extracted document')
assert.ok(extracted.catalog.get(PDFName.of('Outlines')),
  'the extracted document keeps the bookmarks')
assert.ok(extracted.catalog.get(PDFName.of('AA')),
  'the extracted document keeps the actions of the source')

const reordered = await loadPdfDocument(await reorderPdfPages(source, [1, 0]))
assertSound(reordered, 2, 'the reordered document')
assert.equal(reordered.getPages()[1].node.Annots()?.size() ?? 0, 3,
  'the reordered document keeps the annotations of the page')

const deleted = await loadPdfDocument(await deletePdfPages(source, [0]))
assertSound(deleted, 1, 'the document without the deleted page')

const merged = await loadPdfDocument(await mergePdfDocuments([source, source]))
assertSound(merged, 4, 'the merged document')
assert.equal(merged.getPages()[0].node.Annots()?.size() ?? 0, 3,
  'the merged document keeps the annotations of the first source')
assert.equal(merged.getPages()[2].node.Annots()?.size() ?? 0, 3,
  'the merged document keeps the annotations of the second source')

// PDFDict.get compares PDFName instances by identity, and PDFName.of is not
// interned, so look values up by their decoded key instead.
function valueOf(dict: PDFDict, name: string): unknown {
  for (const [key, value] of dict.entries()) {
    if (key.toString() === name) return value
  }
  return undefined
}

// pdfStructureRoles separates the custom roles of the role map from the roles
// the elements use directly.
{
  const source = await PDFDocument.create()
  const root = source.context.obj({
    RoleMap: source.context.obj({ MyRole: PDFName.of('Std') }),
    K: source.context.obj([
      source.context.obj({ S: 'MyRole' }),
      source.context.obj({ S: 'H1', K: source.context.obj([source.context.obj({ S: 'H2' })]) }),
    ]),
  })
  const roles = pdfStructureRoles(source, root)
  assert.strictEqual(roles.custom.get('MyRole'), 'Std', 'the role map names the custom role')
  assert.ok(roles.direct.has('H1') && roles.direct.has('H2'), 'the standard roles are direct')
  assert.ok(!roles.direct.has('MyRole'), 'the custom role is not direct')
}

// writePdfStructureTree writes the tree into the catalog.
{
  const out = await PDFDocument.create()
  const page = await out.addPage([300, 200])
  assert.strictEqual(writePdfStructureTree(out, {
    elements: [], roles: new Map(), ids: [], parentTree: new Map(),
  }, new Map()), 0, 'an empty tree writes nothing')
  const one = out.context.obj({ S: 'H1' })
  const two = out.context.obj({ S: 'P' })
  const oneRef = out.context.register(one)
  const twoRef = out.context.register(two)
  const written = writePdfStructureTree(out, {
    elements: [one, two],
    roles: new Map([['MyRole', 'Std']]),
    ids: [['a', one], ['b', two]],
    parentTree: new Map([[1, new Map([[0, oneRef], [2, twoRef]])]]),
    annotationTree: new Map([[5, oneRef]]),
  }, new Map([[1, page]]))
  assert.strictEqual(written, 2, 'the element count is returned')
  const treeRoot = out.catalog.lookupMaybe(PDFName.of('StructTreeRoot'), PDFDict)!
  assert.strictEqual((valueOf(treeRoot, '/K') as PDFArray).size(), 2, 'the tree carries the elements')
  assert.strictEqual((valueOf(treeRoot, '/RoleMap') as PDFArray).size(), 2, 'the role map is written')
  const idTree = valueOf(treeRoot, '/IDTree') as PDFDict
  assert.strictEqual((valueOf(idTree, '/Limits') as PDFArray).size(), 2, 'the id limits are written')
  const names = valueOf(idTree, '/Names') as PDFArray
  assert.ok(names.get(0) instanceof PDFString, 'the names are strings')
  assert.strictEqual((names.get(0) as PDFString).decodeText(), 'a', 'the first id')
  assert.strictEqual((names.get(2) as PDFString).decodeText(), 'b', 'the second id')
  const pageDict = out.context.lookup(page.ref, PDFDict)
  assert.strictEqual((valueOf(pageDict, '/StructParents') as PDFNumber).asNumber(), 1, 'the page names its parent tree number')
  const parentTree = out.context.lookup(valueOf(treeRoot, '/ParentTree') as never, PDFDict)
  const nums = valueOf(parentTree, '/Nums') as PDFArray
  assert.strictEqual(nums.size(), 4, 'the page entry and the annotation entry are numbered')
  assert.strictEqual((valueOf(treeRoot, '/ParentTreeNextKey') as PDFNumber).asNumber(), 2, 'the next key follows the entries')
  const array = out.context.lookup(nums.get(1)) as PDFArray
  assert.strictEqual(array.size(), 3, 'the parent tree covers every number up to the last')
  assert.strictEqual(array.get(1), PDFNull, 'a missing entry is null')
  assert.strictEqual((valueOf(out.catalog.lookupMaybe(PDFName.of('MarkInfo'), PDFDict)!, '/Marked') as PDFBool).asBoolean(), true, 'the document is marked')
}

console.log('PDF document structure: OK')
// pdfStructureParents reads the ParentTree Nums of a StructTreeRoot:
// only integer keys pointing at structure elements are kept.
{
  const empty = await PDFDocument.create()
  assert.strictEqual(pdfStructureParents(empty).size, 0, 'a document without a structure tree has no parents')
}
{
  const doc = await PDFDocument.create()
  const elem = doc.context.register(doc.context.obj({ S: PDFName.of('P'), K: doc.context.obj([]) }))
  const nums = doc.context.obj([
    PDFNumber.of(5), elem,
    PDFString.of('x'), elem,
    PDFNumber.of(7), doc.context.obj({ NotStruct: true }),
  ])
  const parentTree = doc.context.register(doc.context.obj({ Nums: nums }))
  const root = doc.context.register(doc.context.obj({ ParentTree: parentTree }))
  doc.catalog.set(PDFName.of('StructTreeRoot'), root)
  const parents = pdfStructureParents(doc)
  assert.strictEqual(parents.size, 1, 'only the integer key with a structure element is kept')
  assert.strictEqual(parents.get(5)?.toString(), elem.toString(), 'the kept entry is the element reference')
}
{
  const doc = await PDFDocument.create()
  const root = doc.context.register(doc.context.obj({}))
  doc.catalog.set(PDFName.of('StructTreeRoot'), root)
  assert.strictEqual(pdfStructureParents(doc).size, 0, 'a tree without a parent tree has no parents')
}

// copyPdfStructureTree copies a structure tree from a source into an output:
// elements, children, page remapping, MCIDs and the role map all travel.
{
  const source = await PDFDocument.create()
  const sourcePage = source.addPage([200, 100])
  const child = source.context.register(source.context.obj({ S: PDFName.of('Span'), T: PDFString.of('inner') }))
  const elem = source.context.register(source.context.obj({
    S: PDFName.of('P'),
    Pg: sourcePage.ref,
    K: source.context.obj([PDFNumber.of(3), child]),
  }))
  const rootDict = source.context.obj({ K: source.context.obj([elem]) })
  const rootRef = source.context.register(rootDict)
  source.catalog.set(PDFName.of('StructTreeRoot'), rootRef)

  const out = await PDFDocument.create()
  const outPage = out.addPage([200, 100])
  const result = copyPdfStructureTree(out, source, rootDict, {
    pages: new Map([[1, outPage]]),
    content: () => out.context.register(out.context.obj({})),
    role: (role) => (role === 'P' ? 'Paragraph' : role),
  })
  assert.strictEqual(result.count, 2, 'the element and its child are copied')
  assert.strictEqual(result.elements.length, 1, 'one top-level element')
  assert.strictEqual(result.overflow, false, 'no MCID overflow')
  assert.ok(result.pages.has(1), 'the page is marked as structured')
  const copiedRef = result.refs.get(elem.toString())!
  const copied = out.context.lookup(copiedRef, PDFDict)!
  assert.strictEqual((valueOf(copied, '/S') as PDFName).decodeText(), 'Paragraph', 'the role is remapped')
  assert.strictEqual((valueOf(copied, '/Pg') as PDFRef).toString(), outPage.ref.toString(), 'the page is remapped to the output page')
  assert.strictEqual(result.parentTree.get(1)?.get(3)?.toString(), copiedRef.toString(), 'the MCID maps to the copied element')
}

console.log('pdf-structure: pdfStructureRoles role map split, writePdfStructureTree tree/role map/ID tree/parent tree/MarkInfo, pdfStructureParents Nums filtering and copyPdfStructureTree element/child/page/MCID/role copy verified.')

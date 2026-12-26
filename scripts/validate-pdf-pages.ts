import { strict as assert } from 'node:assert'
import {
  PDFArray, PDFCheckBox, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFRawStream,
  PDFSignature, PDFStream, PDFString, PDFTextField, StandardFonts, decodePDFRawStream,
} from 'pdf-lib'
import type { PDFObject } from 'pdf-lib'
import { PDFObjectCopier, PDFRef } from 'pdf-lib'
import {
  assertPdfBytes, deletePdfPages, extractPdfPages, insertPdfPages, loadPdfDocument,
  mergePdfDocuments, applyPdfMetadata, readPdfInfo, reorderPdfPages, rotatePdfPages,
  updatePdfMetadata, assertPageIndices, assertPageOrder, mergePdfMetadata, keywordsOf, writePdfXmpMetadata, pdfDestinationArray,
  MAX_PDF_OPERATION_PAGES, MAX_PDF_PAGE_POINTS, PDF_FORM_RESOURCE_CATEGORIES, mergePdfFormResources,
  savePdfDocument,
} from '../src/editor/formats/pdf-pages'
import { writePdfThreads } from '../src/editor/formats/pdf-threads'

async function makePdf(sizes: Array<[number, number]>, title: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.setTitle(title)
  doc.setAuthor('Source Author')
  applyPdfMetadata(doc, { keywords: ['one', 'two'] })
  for (const [width, height] of sizes) doc.addPage([width, height])
  return doc.save()
}

async function makeFormPdf(name: string, value: string, pages = 1): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  for (let index = 0; index < pages; index++) doc.addPage([200, 200])
  const field = doc.getForm().createTextField(name)
  field.setText(value)
  field.addToPage(doc.getPage(0), { x: 20, y: 20, width: 120, height: 24 })
  return doc.save()
}

/** A form whose default resources name the font `/Helv`, like most writers do. */
async function makeNamedFontFormPdf(
  name: string,
  value: string,
  standardFont: StandardFonts,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([200, 200])
  const font = await doc.embedFont(standardFont)
  const field = doc.getForm().createTextField(name)
  field.setText(value)
  field.addToPage(page, { x: 20, y: 20, width: 120, height: 24 })
  const acroForm = doc.getForm().acroForm.dict
  let resources = acroForm.lookupMaybe(PDFName.of('DR'), PDFDict)
  if (!resources) {
    resources = doc.context.obj({})
    acroForm.set(PDFName.of('DR'), resources)
  }
  let fonts = resources.lookupMaybe(PDFName.of('Font'), PDFDict)
  if (!fonts) {
    fonts = doc.context.obj({})
    resources.set(PDFName.of('Font'), fonts)
  }
  fonts.set(PDFName.of('Helv'), font.ref)
  acroForm.set(PDFName.of('DA'), PDFString.of('/Helv 0 Tf 0 g'))
  field.acroField.dict.set(PDFName.of('DA'), PDFString.of('/Helv 0 Tf 0 g'))
  return doc.save()
}

/** A form whose default appearance names the font only at the AcroForm level. */
async function makeInheritedAppearanceFormPdf(
  name: string,
  value: string,
  standardFont: StandardFonts,
  resourceName: string,
  defaultAppearance: string,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([200, 200])
  const font = await doc.embedFont(standardFont)
  const field = doc.getForm().createTextField(name)
  field.setText(value)
  field.addToPage(page, { x: 20, y: 20, width: 120, height: 24 })
  const acroForm = doc.getForm().acroForm.dict
  let resources = acroForm.lookupMaybe(PDFName.of('DR'), PDFDict)
  if (!resources) {
    resources = doc.context.obj({})
    acroForm.set(PDFName.of('DR'), resources)
  }
  let fonts = resources.lookupMaybe(PDFName.of('Font'), PDFDict)
  if (!fonts) {
    fonts = doc.context.obj({})
    resources.set(PDFName.of('Font'), fonts)
  }
  fonts.set(PDFName.of(resourceName), font.ref)
  acroForm.set(PDFName.of('DA'), PDFString.of(defaultAppearance))
  // The field and its widgets inherit the appearance from the form, as most
  // writers do. pdf-lib adds its own DA while creating the field, so remove it
  // and skip appearance updates while saving.
  field.acroField.dict.delete(PDFName.of('DA'))
  for (const widget of field.acroField.getWidgets()) widget.dict.delete(PDFName.of('DA'))
  return doc.save({ updateFieldAppearances: false })
}

/**
 * A form whose widget appearance brings no resources of its own.
 *
 * Many writers write the face of a widget into the default resources of the
 * form and let the viewer find it there, so the appearance of the widget is
 * written by hand here.
 */
async function makeBareAppearanceFormPdf(
  name: string,
  value: string,
  standardFont: StandardFonts,
  resourceName = 'Helv',
  partialResources = false,
  stateAppearance = false,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([200, 200])
  const font = await doc.embedFont(standardFont)
  const form = doc.getForm()
  const field = stateAppearance ? form.createCheckBox(name) : form.createTextField(name)
  if (field instanceof PDFCheckBox) {
    field.check()
  } else {
    field.setText(value)
  }
  field.addToPage(page, { x: 20, y: 20, width: 120, height: 24 })
  const acroForm = doc.getForm().acroForm.dict
  let resources = acroForm.lookupMaybe(PDFName.of('DR'), PDFDict)
  if (!resources) {
    resources = doc.context.obj({})
    acroForm.set(PDFName.of('DR'), resources)
  }
  let fonts = resources.lookupMaybe(PDFName.of('Font'), PDFDict)
  if (!fonts) {
    fonts = doc.context.obj({})
    resources.set(PDFName.of('Font'), fonts)
  }
  fonts.set(PDFName.of(resourceName), font.ref)
  const appearance = PDFString.of(`/${resourceName} 0 Tf 0 g`)
  acroForm.set(PDFName.of('DA'), appearance)
  field.acroField.dict.set(PDFName.of('DA'), appearance)
  const stream = doc.context.stream(
    `BT /${resourceName} 12 Tf 2 6 Td (${value}) Tj ET`,
    {
      Type: 'XObject', Subtype: 'Form', FormType: 1, BBox: [0, 0, 120, 24],
      // Some writers leave only part of the resources on the appearance.
      ...(partialResources ? { Resources: { Font: {} } } : {}),
    },
  )
  const normal = stateAppearance
    ? doc.context.obj({
        Off: doc.context.register(doc.context.stream('', {
          Type: 'XObject', Subtype: 'Form', FormType: 1, BBox: [0, 0, 120, 24],
        })),
        On: doc.context.register(stream),
      })
    : doc.context.register(stream)
  field.acroField.getWidgets()[0].dict.set(PDFName.of('AP'), doc.context.obj({ N: normal }))
  if (stateAppearance) {
    field.acroField.getWidgets()[0].dict.set(PDFName.of('AS'), PDFName.of('On'))
  }
  // The appearance is written by hand, so pdf-lib must not replace it.
  return doc.save({ updateFieldAppearances: false })
}

/** A form whose fields name the order in which they are calculated. */
async function makeCalculatedFormPdf(names: string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([200, 200])
  const fields = names.map((name, index) => doc.context.register(doc.context.obj({
    Type: 'Annot', Subtype: 'Widget', FT: 'Tx', T: PDFString.of(name),
    Rect: [20, 20 + index * 30, 140, 40 + index * 30], V: PDFString.of('value'),
  })))
  page.node.set(PDFName.of('Annots'), doc.context.obj(fields))
  doc.catalog.set(PDFName.of('AcroForm'), doc.context.register(doc.context.obj({
    Fields: doc.context.obj(fields),
    DA: PDFString.of('/Helv 0 Tf 0 g'),
    // The fields are calculated in the reverse order.
    CO: doc.context.obj([...fields].reverse()),
  })))
  return doc.save()
}

async function makeMultiWidgetFormPdf(): Promise<Uint8Array> {  const doc = await PDFDocument.create()
  const first = doc.addPage([200, 200])
  const second = doc.addPage([200, 200])
  const field = doc.getForm().createTextField('Shared')
  field.setText('Both')
  field.addToPage(first, { x: 20, y: 20, width: 120, height: 24 })
  field.addToPage(second, { x: 20, y: 60, width: 120, height: 24 })
  return doc.save()
}

async function makeSignaturePdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([200, 200])
  const widget = doc.context.obj({
    Type: 'Annot',
    Subtype: 'Widget',
    FT: 'Sig',
    Rect: [20, 20, 180, 70],
    T: PDFString.of('Signature'),
    F: 4,
    P: page.ref,
  })
  const widgetRef = doc.context.register(widget)
  page.node.addAnnot(widgetRef)
  const acroForm = doc.getForm().acroForm
  acroForm.addField(widgetRef)
  acroForm.dict.set(PDFName.of('SigFlags'), doc.context.obj(1))
  return doc.save()
}

async function makeNestedFormPdf(value: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([200, 200])
  const context = doc.context
  const widgetRef = context.nextRef()
  const childRef = context.nextRef()
  const rootRef = context.nextRef()
  context.assign(widgetRef, context.obj({
    Type: 'Annot', Subtype: 'Widget', Rect: [20, 20, 140, 44], F: 4,
    P: page.ref, Parent: childRef,
  }))
  context.assign(childRef, context.obj({
    T: PDFString.of('child'), FT: 'Tx', V: PDFString.of(value),
    Kids: [widgetRef], Parent: rootRef,
  }))
  context.assign(rootRef, context.obj({
    T: PDFString.of('form'), Kids: [childRef],
  }))
  page.node.addAnnot(widgetRef)
  doc.getForm().acroForm.addField(rootRef)
  return doc.save()
}

/** A presentation-like PDF with an open action and the effects of its pages. */
async function makePresentationPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.addPage([200, 200])
  const second = doc.addPage([200, 200])
  // The transition of the page and how long it stays on the screen.
  second.node.set(PDFName.of('Trans'), doc.context.obj(['Wipe', PDFName.of('D')]))
  second.node.set(PDFName.of('Dur'), PDFNumber.of(3))
  // The picture a viewer shows while the page loads.
  const thumb = doc.context.stream(new Uint8Array([1, 2, 3, 4]), {
    Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1,
    ColorSpace: 'DeviceGray', BitsPerComponent: 8,
  })
  second.node.set(PDFName.of('Thumb'), doc.context.register(thumb))
  // The document opens at the second page.
  doc.catalog.set(PDFName.of('OpenAction'), doc.context.obj({
    S: 'GoTo',
    D: [second.ref, PDFName.of('Fit')],
  }))
  return doc.save()
}

async function makeLinkAndOutlinePdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const pages = [
    doc.addPage([200, 200]), doc.addPage([200, 200]), doc.addPage([200, 200]),
  ]
  const addLink = (pageIndex: number, destPageIndex: number, named = false) => {
    const annot = doc.context.obj({
      Type: 'Annot', Subtype: 'Link', Rect: [10, 10, 100, 30], F: 4,
      Border: [0, 0, 0],
      Dest: named
        ? PDFString.of('chapter')
        : [pages[destPageIndex].ref, 'XYZ', 0, 200, 0],
    })
    pages[pageIndex].node.addAnnot(doc.context.register(annot))
  }
  addLink(0, 2)
  addLink(1, 2, true)
  const uri = doc.context.obj({
    Type: 'Annot', Subtype: 'Link', Rect: [20, 20, 120, 40], F: 4,
    A: { S: 'URI', URI: PDFString.of('https://example.com/docs') },
  })
  pages[2].node.addAnnot(doc.context.register(uri))
  doc.catalog.set(PDFName.of('Names'), doc.context.obj({
    Dests: doc.context.obj({
      Names: [PDFString.of('chapter'), [pages[2].ref, 'Fit']],
    }),
  }))

  const root = doc.context.obj({ Type: 'Outlines' })
  const rootRef = doc.context.register(root)
  const start = doc.context.obj({
    Title: PDFString.of('Start'), Parent: rootRef, Dest: [pages[0].ref, 'Fit'],
  })
  const startRef = doc.context.register(start)
  const end = doc.context.obj({
    Title: PDFString.of('End'), Parent: rootRef, Dest: PDFString.of('chapter'),
    Count: PDFNumber.of(1),
  })
  const endRef = doc.context.register(end)
  const middle = doc.context.obj({
    Title: PDFString.of('Middle'), Parent: endRef, Dest: [pages[1].ref, 'Fit'],
  })
  const middleRef = doc.context.register(middle)
  end.set(PDFName.of('First'), middleRef)
  end.set(PDFName.of('Last'), middleRef)
  start.set(PDFName.of('Next'), endRef)
  end.set(PDFName.of('Prev'), startRef)
  root.set(PDFName.of('First'), startRef)
  root.set(PDFName.of('Last'), endRef)
  root.set(PDFName.of('Count'), PDFNumber.of(3))
  doc.catalog.set(PDFName.of('Outlines'), rootRef)
  return doc.save()
}

/** A document with the structures that live in the catalog of a PDF. */
async function makeCatalogStructuresPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.addPage([200, 200])
  const second = doc.addPage([200, 200])
  // The file of an attachment, as a viewer shows it in the attachment panel.
  const file = doc.context.stream(new TextEncoder().encode('attachment content'), {
    Type: 'EmbeddedFile',
  })
  const fileRef = doc.context.register(file)
  const spec = doc.context.obj({
    Type: 'Filespec',
    F: PDFString.of('notes.txt'),
    UF: PDFString.of('notes.txt'),
    EF: doc.context.obj({ F: fileRef }),
  })
  const specRef = doc.context.register(spec)
  doc.catalog.set(PDFName.of('Names'), doc.context.obj({
    EmbeddedFiles: doc.context.obj({
      Names: [PDFString.of('notes.txt'), specRef],
    }),
    Dests: doc.context.obj({
      Names: [PDFString.of('chapter'), [second.ref, 'Fit']],
    }),
    JavaScript: doc.context.obj({
      Names: [PDFString.of('Greet'), doc.context.register(doc.context.obj({
        S: 'JavaScript', JS: PDFString.of('app.alert("hello");'),
        // A jump in the chain of the script.
        Next: doc.context.register(doc.context.obj({
          S: 'GoTo', D: [doc.getPages()[0].ref, 'Fit'],
        })),
      }))],
    }),
  }))
  // The actions that run when the document is opened or closed.
  doc.catalog.set(PDFName.of('AA'), doc.context.obj({
    WC: doc.context.register(doc.context.obj({
      S: 'JavaScript', JS: PDFString.of('app.alert("closed");'),
      // A jump in the chain of the action.
      Next: doc.context.register(doc.context.obj({
        S: 'GoTo', D: [second.ref, 'Fit'],
      })),
    })),
  }))
  // The actions of a page run when the page is opened or closed.
  doc.getPages()[0].node.set(PDFName.of('AA'), doc.context.obj({
    O: doc.context.register(doc.context.obj({
      S: 'JavaScript', JS: PDFString.of('app.alert("opened");'),
      // A jump in the chain of the action.
      Next: doc.context.register(doc.context.obj({
        S: 'GoTo', D: [second.ref, 'Fit'],
      })),
    })),
  }))
  doc.catalog.set(PDFName.of('ViewerPreferences'), doc.context.obj({ FitWindow: true }))
  doc.catalog.set(PDFName.of('Lang'), PDFString.of('en-US'))
  doc.catalog.set(PDFName.of('URI'), doc.context.obj({
    Base: PDFString.of('https://example.com/handbook/'),
  }))
  doc.catalog.set(PDFName.of('PageLayout'), PDFName.of('TwoColumnLeft'))
  doc.catalog.set(PDFName.of('PageMode'), PDFName.of('UseAttachments'))
  doc.catalog.set(PDFName.of('PageLabels'), doc.context.obj({
    Nums: [PDFNumber.of(0), doc.context.obj({ S: PDFName.of('r'), St: 1 })],
  }))
  doc.catalog.set(PDFName.of('Legal'), PDFString.of('Copyright the example studio'))
  doc.catalog.set(PDFName.of('Version'), PDFString.of('1.7'))
  doc.catalog.set(PDFName.of('SpiderInfo'), doc.context.obj({
    Type: 'SpiderInfo',
    Fonts: doc.context.obj([doc.context.obj({ Type: 'Font', Name: 'Body' })]),
  }))
  // The portfolio of the document, with the files it holds.
  const sheet = doc.context.stream(new TextEncoder().encode('the sheet of the source'), {
    Type: 'EmbeddedFile',
  })
  doc.catalog.set(PDFName.of('Collection'), doc.context.register(doc.context.obj({
    Type: 'Collection',
    View: 'D',
    D: doc.context.register(doc.context.obj({
      Type: 'CollectionDetails', Name: PDFString.of('The collection'), Size: 1,
    })),
    Schema: doc.context.register(doc.context.obj({
      Type: 'CollectionSchema',
      Items: doc.context.obj([doc.context.register(doc.context.obj({
        Type: 'Filespec',
        N: PDFString.of('sheet.csv'),
        FS: doc.context.register(doc.context.obj({
          Type: 'Filespec', F: PDFString.of('sheet.csv'),
        })),
        EF: doc.context.obj({ F: doc.context.register(sheet) }),
      }))]),
    })),
  })))
  doc.catalog.set(PDFName.of('PieceInfo'), doc.context.obj({
    Type: 'PieceInfo',
    Private: doc.context.obj({ Owner: PDFString.of('Example studio') }),
  }))
  // The files that belong to the document, listed in the catalog.
  const associated = doc.context.stream(new TextEncoder().encode('the model of the source'), {
    Type: 'EmbeddedFile',
  })
  doc.catalog.set(PDFName.of('AF'), doc.context.obj([doc.context.register(doc.context.obj({
    Type: 'Filespec',
    F: PDFString.of('model.u3d'),
    UF: PDFString.of('model.u3d'),
    EF: doc.context.obj({ F: doc.context.register(associated) }),
  }))]))
  const packet = doc.context.stream(new TextEncoder().encode('<x:xmpmeta/>'), {
    Type: 'Metadata',
    Subtype: 'XML',
  })
  doc.catalog.set(PDFName.of('Metadata'), doc.context.register(packet))
  return doc.save()
}

/** The layers of a document, as a reader sees them. */
async function pdfjsLayers(bytes: Uint8Array): Promise<Array<[string, boolean]>> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const task = pdfjs.getDocument({
    data: bytes,
    useWorkerFetch: false,
    isEvalSupported: false,
    disableFontFace: true,
  } as never)
  const pdf = await task.promise
  try {
    const config = await pdf.getOptionalContentConfig()
    return [...config].map(([, group]) => [group.name, group.visible])
  } finally {
    await task.destroy()
  }
}

/** The text of the first page, the way a viewer's copy feature reads it. */
async function pdfjsText(bytes: Uint8Array): Promise<string> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const task = pdfjs.getDocument({
    data: bytes,
    useWorkerFetch: false,
    isEvalSupported: false,
    disableFontFace: true,
  } as never)
  const pdf = await task.promise
  try {
    const page = await pdf.getPage(1)
    const content = await page.getTextContent()
    return content.items.map(item => ('str' in item ? item.str : '')).join(' ')
  } finally {
    await task.destroy()
  }
}

/** A PDF with layers: a group that is shown and a group that is hidden. */
async function makeLayeredPdf(pages = 2): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const context = doc.context
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const shownGroup = context.register(context.obj({ Type: 'OCG', Name: PDFString.of('Shown') }))
  const hiddenGroup = context.register(context.obj({ Type: 'OCG', Name: PDFString.of('Hidden') }))
  doc.catalog.set(PDFName.of('OCProperties'), context.obj({
    OCGs: context.obj([shownGroup, hiddenGroup]),
    D: context.obj({
      Order: context.obj([shownGroup, hiddenGroup]),
      ON: context.obj([shownGroup]),
      OFF: context.obj([hiddenGroup]),
    }),
  }))
  for (let index = 0; index < pages; index++) {
    const page = doc.addPage([200, 200])
    page.node.setFontDictionary(PDFName.of('F1'), font.ref)
    const content = [
      '/OC /Shown BDC',
      `BT /F1 12 Tf 20 150 Td (Shown ${index + 1}) Tj ET`,
      'EMC',
      '/OC /Hidden BDC',
      `BT /F1 12 Tf 20 120 Td (Hidden ${index + 1}) Tj ET`,
      'EMC',
    ].join('\n')
    const stream = context.flateStream(new TextEncoder().encode(content), {})
    page.node.set(PDFName.of('Contents'), context.obj([context.register(stream)]))
    const resources = page.node.Resources()
    assert.ok(resources, 'the page has resources')
    resources.set(PDFName.of('Properties'), context.obj({
      Shown: context.obj({ Type: 'OCMD', OC: shownGroup }),
      Hidden: context.obj({ Type: 'OCMD', OC: hiddenGroup }),
    }))
  }
  return doc.save()
}

/** A tagged PDF: marked content with a structure tree. */
async function makeTaggedPdf(pages = 2): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const context = doc.context
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const elements: PDFRef[] = []
  const nums: PDFObject[] = []
  for (let index = 0; index < pages; index++) {
    const page = doc.addPage([200, 200])
    page.node.setFontDictionary(PDFName.of('F1'), font.ref)
    const content = [
      '/P <</MCID 0>> BDC',
      `BT /F1 12 Tf 20 150 Td (Page heading ${index + 1}) Tj ET`,
      'EMC',
    ].join('\n')
    const stream = context.flateStream(new TextEncoder().encode(content), {})
    page.node.set(PDFName.of('Contents'), context.obj([context.register(stream)]))
    const heading = context.obj({
      Type: 'StructElem', S: 'H1', T: PDFString.of(`Heading ${index + 1}`), Pg: page.ref,
      K: context.obj([0]),
    })
    const headingRef = context.register(heading)
    elements.push(headingRef)
    nums.push(PDFNumber.of(index), context.obj([headingRef]))
    page.node.set(PDFName.of('StructParents'), context.obj(index))
  }
  const documentElement = context.obj({
    Type: 'StructElem', S: 'Document', K: context.obj(elements),
  })
  const documentRef = context.register(documentElement)
  doc.catalog.set(PDFName.of('StructTreeRoot'), context.register(context.obj({
    Type: 'StructTreeRoot',
    K: context.obj([documentRef]),
    ParentTree: context.register(context.obj({ Nums: context.obj(nums) })),
  })))
  doc.catalog.set(PDFName.of('MarkInfo'), context.obj({ Marked: true }))
  return doc.save()
}

/** A tagged page with an annotation that belongs to an element of the structure. */
async function makeTaggedAnnotationPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const context = doc.context
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const page = doc.addPage([200, 200])
  page.node.setFontDictionary(PDFName.of('F1'), font.ref)
  page.node.set(PDFName.of('TrimBox'), context.obj([10, 20, 190, 180]))
  const stream = context.flateStream(new TextEncoder().encode(
    '/P <</MCID 0>> BDC\nBT /F1 12 Tf 20 150 Td (Marked) Tj ET\nEMC'), {})
  page.node.set(PDFName.of('Contents'), context.obj([context.register(stream)]))
  const element = context.obj({
    Type: 'StructElem', S: 'Figure', T: PDFString.of('The mark'), Pg: page.ref,
  })
  const elementRef = context.register(element)
  const annotRef = context.register(context.obj({
    Type: 'Annot', Subtype: 'PrinterMark', Rect: [20, 40, 60, 60], StructParent: 1,
    P: page.ref,
  }))
  page.node.addAnnot(annotRef)
  // The element names the annotation as an object of its page.
  element.set(PDFName.of('K'), context.obj([
    0,
    context.obj({ Type: 'OBJR', Obj: annotRef, Pg: page.ref }),
  ]))
  doc.catalog.set(PDFName.of('StructTreeRoot'), context.register(context.obj({
    Type: 'StructTreeRoot',
    K: context.obj([elementRef]),
    ParentTree: context.register(context.obj({
      Nums: context.obj([PDFNumber.of(0), context.obj([elementRef]), PDFNumber.of(1), elementRef]),
    })),
  })))
  doc.catalog.set(PDFName.of('MarkInfo'), context.obj({ Marked: true }))
  page.node.set(PDFName.of('StructParents'), context.obj(0))
  return doc.save()
}

/** A PDF with a multimedia annotation whose media is an embedded file. */
async function makeMediaPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const context = doc.context
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const page = doc.addPage([200, 200])
  page.drawText('A page with a model', { x: 20, y: 100, size: 12, font })
  const file = context.flateStream(new TextEncoder().encode('the model of the source'), {
    Type: 'EmbeddedFile', Subtype: 'application#2Foctet-stream', Params: { Size: 18 },
  })
  const spec = context.register(context.obj({
    Type: 'Filespec', F: PDFString.of('model.u3d'), UF: PDFString.of('model.u3d'),
    EF: { F: context.register(file) },
  }))
  page.node.addAnnot(context.register(context.obj({
    Type: 'Annot', Subtype: 'RichMedia', Rect: [20, 40, 80, 60], F: 4,
    RichMediaContent: { Assets: { Names: context.obj([PDFString.of('model.u3d'), spec]) } },
  })))
  return doc.save()
}

/** A PDF with an output intent, the color profile of the document. */async function makeIntentPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const context = doc.context
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const page = doc.addPage([200, 200])
  page.drawText('A page with a color profile', { x: 20, y: 100, size: 12, font })
  const profile = context.flateStream(
    new TextEncoder().encode('the color profile of the source'), { N: 4 })
  doc.catalog.set(PDFName.of('OutputIntents'), context.obj([
    context.register(context.obj({
      Type: 'OutputIntent',
      S: 'GTS_PDFA1',
      OutputConditionIdentifier: PDFString.of('sRGB IEC61966-2.1'),
      Info: PDFString.of('sRGB IEC61966-2.1'),
      DestOutputProfile: context.register(profile),
    })),
  ]))
  return doc.save()
}

/** A PDF with an article thread that runs through its pages. */
async function makeThreadedPdf(pages = 2): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const context = doc.context
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const beads: PDFRef[] = []
  for (let index = 0; index < pages; index++) {
    const page = doc.addPage([200, 200])
    page.drawText(`Column ${index + 1}`, { x: 20, y: 100, size: 12, font })
    beads.push(context.register(context.obj({
      Type: 'Bead', P: page.ref, R: [20, 90, 180, 120],
    })))
  }
  const infoRef = context.register(context.obj({ Title: PDFString.of('The article') }))
  const threadRef = context.register(context.obj({ Type: 'Thread', F: beads[0], I: infoRef }))
  // The beads of a thread form a ring.
  beads.forEach((bead, index) => {
    const dict = context.lookup(bead, PDFDict)
    if (!dict) return
    dict.set(PDFName.of('T'), threadRef)
    dict.set(PDFName.of('N'), beads[(index + 1) % beads.length])
    dict.set(PDFName.of('V'), beads[(index - 1 + beads.length) % beads.length])
  })
  doc.catalog.set(PDFName.of('Threads'), context.obj([threadRef]))
  return doc.save()
}

/** A PDF with the article beads of the old form, in its pages. */
async function makeBeadedPdf(pages = 2): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const context = doc.context
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const beads: PDFRef[] = []
  for (let index = 0; index < pages; index++) {
    const page = doc.addPage([200, 200])
    page.drawText(`Column ${index + 1}`, { x: 20, y: 100, size: 12, font })
    const bead = context.register(context.obj({
      Type: 'Bead', P: page.ref, R: [20, 90, 180, 120],
    }))
    beads.push(bead)
    // A document of PDF 1.6 and older lists the beads of a page in the page.
    page.node.set(PDFName.of('B'), context.obj([bead]))
  }
  // The beads of an article form a chain that runs through the pages.
  beads.forEach((bead, index) => {
    const dict = context.lookup(bead, PDFDict)
    if (!dict) return
    dict.set(PDFName.of('N'), beads[(index + 1) % beads.length])
    dict.set(PDFName.of('V'), beads[(index - 1 + beads.length) % beads.length])
  })
  return doc.save()
}

function linkAnnotations(doc: PDFDocument, pageIndex: number): PDFDict[] {
  const annots = doc.getPage(pageIndex).node.Annots()
  const links: PDFDict[] = []
  if (!annots) return links
  for (let index = 0; index < annots.size(); index++) {
    const annot = annots.lookupMaybe(index, PDFDict)
    if (annot?.get(PDFName.of('Subtype'))?.toString() === '/Link') links.push(annot)
  }
  return links
}

function destinationPage(doc: PDFDocument, annot: PDFDict): number {
  const dest = annot.lookup(PDFName.of('Dest'), PDFArray)
  const first = dest.get(0)
  return doc.getPages().findIndex(page => page.ref.toString() === first.toString())
}

function outlineTopLevel(doc: PDFDocument): PDFDict[] {
  const root = doc.catalog.lookupMaybe(PDFName.of('Outlines'), PDFDict)
  const items: PDFDict[] = []
  let cursor = root?.get(PDFName.of('First'))
  for (let guard = 0; cursor && guard < 32; guard++) {
    const item = doc.context.lookupMaybe(cursor, PDFDict)
    if (!item) break
    items.push(item)
    cursor = item.get(PDFName.of('Next'))
  }
  return items
}

function outlineTitle(item: PDFDict): string {
  const title = item.get(PDFName.of('Title'))
  return title instanceof PDFString || title instanceof PDFHexString
    ? title.decodeText() : ''
}

function outlineChild(item: PDFDict): PDFDict | undefined {
  return item.lookupMaybe(PDFName.of('First'), PDFDict)
}

function fieldNames(doc: PDFDocument): string[] {
  return doc.getForm().getFields().map(field => field.getName()).sort()
}

function fieldText(doc: PDFDocument, name: string): string {
  const field = doc.getForm().getField(name)
  assert.ok(field instanceof PDFTextField, `${name} is a text field`)
  return field.getText() ?? ''
}

const base = await makePdf([[100, 200], [300, 400], [500, 600]], 'Source PDF')
const info = await readPdfInfo(base)
assert.equal(info.pageCount, 3)
assert.equal(info.title, 'Source PDF')
assert.equal(info.author, 'Source Author')
assert.deepEqual(info.keywords, ['one', 'two'])
assert.deepEqual(info.pages.map(page => [page.width, page.height]), [[100, 200], [300, 400], [500, 600]])
assert.deepEqual(info.pages.map(page => page.rotation), [0, 0, 0])

const extracted = await readPdfInfo(await extractPdfPages(base, [2, 0]))
assert.equal(extracted.pageCount, 2)
assert.deepEqual(extracted.pages.map(page => [page.width, page.height]), [[500, 600], [100, 200]])
assert.equal(extracted.title, 'Source PDF')

const reordered = await readPdfInfo(await reorderPdfPages(base, [1, 2, 0]))
assert.deepEqual(reordered.pages.map(page => [page.width, page.height]), [[300, 400], [500, 600], [100, 200]])

const deleted = await readPdfInfo(await deletePdfPages(base, [1]))
assert.equal(deleted.pageCount, 2)
assert.deepEqual(deleted.pages.map(page => [page.width, page.height]), [[100, 200], [500, 600]])

const rotated = await readPdfInfo(await rotatePdfPages(base, { 0: 90, 2: 180 }))
assert.deepEqual(rotated.pages.map(page => page.rotation), [90, 0, 180])

const insertedSource = await makePdf([[200, 100]], 'Inserted')
const inserted = await readPdfInfo(await insertPdfPages(base, insertedSource, 1))
assert.equal(inserted.pageCount, 4)
assert.deepEqual(inserted.pages.map(page => [page.width, page.height]), [
  [100, 200], [200, 100], [300, 400], [500, 600],
])
assert.equal(inserted.title, 'Source PDF')
const appended = await readPdfInfo(await insertPdfPages(base, insertedSource, 3))
assert.equal(appended.pageCount, 4)
assert.deepEqual(appended.pages.map(page => [page.width, page.height]), [
  [100, 200], [300, 400], [500, 600], [200, 100],
])

const merged = await readPdfInfo(await mergePdfDocuments([base, insertedSource]))
assert.equal(merged.pageCount, 4)
assert.deepEqual(merged.pages.map(page => [page.width, page.height]), [
  [100, 200], [300, 400], [500, 600], [200, 100],
])

const remapped = await readPdfInfo(await updatePdfMetadata(base, {
  title: 'Updated', author: 'New Author', subject: 'Subject', keywords: ['three'],
}))
assert.equal(remapped.title, 'Updated')
assert.equal(remapped.author, 'New Author')
assert.equal(remapped.subject, 'Subject')
assert.deepEqual(remapped.keywords, ['three'])

const rotatedOnExtract = await readPdfInfo(await extractPdfPages(base, [0, 2], undefined, { 0: 270 }))
assert.deepEqual(rotatedOnExtract.pages.map(page => page.rotation), [270, 0])

assert.throws(() => assertPdfBytes(new Uint8Array()), /empty/)
await assert.rejects(readPdfInfo(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])), /%PDF/)
await assert.rejects(extractPdfPages(base, []), /at least one/)
await assert.rejects(extractPdfPages(base, [9]), /outside/)
await assert.rejects(extractPdfPages(base, [0, 0]), /more than once/)
await assert.rejects(reorderPdfPages(base, [0, 1]), /every page/)
await assert.rejects(deletePdfPages(base, [0, 1, 2]), /at least one page/)
await assert.rejects(rotatePdfPages(base, { 0: 45 }), /multiple of 90/)
await assert.rejects(insertPdfPages(base, insertedSource, 4), /outside/)
await assert.rejects(mergePdfDocuments([]), /at least one/)
const manyPages = (count: number) => Array.from({ length: count }, () => [10, 10] as [number, number])
const bigA = await makePdf(manyPages(257), 'Big A')
const bigB = await makePdf(manyPages(257), 'Big B')
await assert.rejects(insertPdfPages(bigA, bigB, 0), /limited to 512 pages/)

// ---------- AcroForm fields survive page operations ----------
const formPdf = await makeFormPdf('Name', 'Alice')
const extractedForm = await loadPdfDocument(await extractPdfPages(formPdf, [0]))
assert.deepEqual(fieldNames(extractedForm), ['Name'])
assert.equal(fieldText(extractedForm, 'Name'), 'Alice')
const extractedWidget = extractedForm.getForm().getField('Name').acroField.getWidgets()[0]
assert.equal(extractedWidget.P()?.toString(), extractedForm.getPages()[0].ref.toString(),
  'copied widget points at its new page')

const reorderedForm = await loadPdfDocument(
  await reorderPdfPages(await makeFormPdf('Name', 'Alice', 2), [1, 0]))
assert.deepEqual(fieldNames(reorderedForm), ['Name'])
assert.equal(fieldText(reorderedForm, 'Name'), 'Alice')

const deletedForm = await loadPdfDocument(
  await deletePdfPages(await makeFormPdf('Name', 'Alice', 2), [0]))
// Check before getForm(), which lazily creates an empty AcroForm in memory.
assert.equal(deletedForm.catalog.get(PDFName.of('AcroForm')), undefined,
  'no empty AcroForm is written')
assert.deepEqual(fieldNames(deletedForm), [], 'deleting the widget page drops the field')

const insertedForm = await loadPdfDocument(
  await insertPdfPages(formPdf, await makeFormPdf('Other', 'Bob'), 0))
assert.deepEqual(fieldNames(insertedForm), ['Name', 'Other'])
assert.equal(fieldText(insertedForm, 'Name'), 'Alice')
assert.equal(fieldText(insertedForm, 'Other'), 'Bob')

const mergedForm = await loadPdfDocument(await mergePdfDocuments([formPdf, formPdf]))
assert.deepEqual(fieldNames(mergedForm), ['Name', 'Name_2'],
  'merged documents keep independent fields with unique names')
assert.equal(fieldText(mergedForm, 'Name'), 'Alice')
assert.equal(fieldText(mergedForm, 'Name_2'), 'Alice')

// Merged forms that use the same default resource name keep their own font.
const mergedFonts = await loadPdfDocument(await mergePdfDocuments([
  await makeNamedFontFormPdf('First', 'A', StandardFonts.Helvetica),
  await makeNamedFontFormPdf('Second', 'B', StandardFonts.TimesRoman),
]))
const firstFont = mergedFonts.getForm().getField('First').acroField.dict
  .lookup(PDFName.of('DR'), PDFDict)
  ?.lookupMaybe(PDFName.of('Font'), PDFDict)
  ?.lookupMaybe(PDFName.of('Helv'), PDFDict)
  ?.lookup(PDFName.of('BaseFont'))?.toString()
const secondFont = mergedFonts.getForm().getField('Second').acroField.dict
  .lookup(PDFName.of('DR'), PDFDict)
  ?.lookupMaybe(PDFName.of('Font'), PDFDict)
  ?.lookupMaybe(PDFName.of('Helv'), PDFDict)
  ?.lookup(PDFName.of('BaseFont'))?.toString()
assert.equal(firstFont, '/Helvetica', 'the first field keeps its own default font')
assert.equal(secondFont, '/Times-Roman',
  'the second field keeps its own default font instead of the first document\'s')

// A field that inherits the default appearance of its form keeps that
// appearance when forms that name the same resource differently are merged.
const mergedInheritedAppearance = await loadPdfDocument(await mergePdfDocuments([
  await makeInheritedAppearanceFormPdf('First', 'A', StandardFonts.Helvetica, 'Helv', '/Helv 8 Tf 0 0 1 rg'),
  await makeInheritedAppearanceFormPdf('Second', 'B', StandardFonts.TimesRoman, 'Helv', '/Helv 19 Tf 1 0 0 rg'),
]))
const fieldDefaultAppearance = (name: string): string | undefined => {
  let field: PDFDict | undefined = mergedInheritedAppearance.getForm().getField(name).acroField.dict
  for (let depth = 0; field && depth < 32; depth++) {
    const da = field.lookupMaybe(PDFName.of('DA'), PDFString, PDFHexString)
    if (da) return da.decodeText()
    const parent = field.get(PDFName.of('Parent'))
    field = parent instanceof PDFRef ? mergedInheritedAppearance.context.lookup(parent, PDFDict) : undefined
  }
  return mergedInheritedAppearance.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict)
    ?.lookupMaybe(PDFName.of('DA'), PDFString, PDFHexString)?.decodeText()
}
assert.equal(fieldDefaultAppearance('First'), '/Helv 8 Tf 0 0 1 rg',
  'the first field keeps the default appearance of its own form')
assert.equal(fieldDefaultAppearance('Second'), '/Helv 19 Tf 1 0 0 rg',
  'the second field does not inherit the first form\'s size and colour')

// ---------- Merged forms keep the resources of their own document ----------
// Two documents that name their default face differently keep both names in the
// merged form, and every widget appearance finds the face of the document it
// came from.
const mergedResources = await loadPdfDocument(await mergePdfDocuments([
  await makeBareAppearanceFormPdf('First', 'Alice', StandardFonts.Helvetica, 'Helv'),
  await makeBareAppearanceFormPdf('Second', 'Bob', StandardFonts.TimesRoman, 'Zeus', true),
]))
const mergedDefaults = mergedResources.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict)
  ?.lookupMaybe(PDFName.of('DR'), PDFDict)
  ?.lookupMaybe(PDFName.of('Font'), PDFDict)
assert.ok(mergedDefaults, 'the merged form keeps its default resources')
assert.equal(mergedDefaults?.lookupMaybe(PDFName.of('Helv'), PDFDict)
  ?.lookup(PDFName.of('BaseFont'))?.toString(), '/Helvetica',
  'the default resources of the first document survive')
assert.equal(mergedDefaults?.lookupMaybe(PDFName.of('Zeus'), PDFDict)
  ?.lookup(PDFName.of('BaseFont'))?.toString(), '/Times-Roman',
  'the default resources of the second document are added name by name')
const appearanceFont = (name: string, resourceName: string): string | undefined => {
  const widget = mergedResources.getForm().getField(name).acroField.getWidgets()[0]
  const fonts = widget.dict.lookupMaybe(PDFName.of('AP'), PDFDict)
    ?.lookupMaybe(PDFName.of('N'), PDFStream)
    ?.dict.lookupMaybe(PDFName.of('Resources'), PDFDict)
    ?.lookupMaybe(PDFName.of('Font'), PDFDict)
  return fonts?.lookupMaybe(PDFName.of(resourceName), PDFDict)
    ?.lookup(PDFName.of('BaseFont'))?.toString()
}
assert.equal(appearanceFont('First', 'Helv'), '/Helvetica',
  'the appearance of the first widget finds the face of its own document')
assert.equal(appearanceFont('Second', 'Zeus'), '/Times-Roman',
  'an appearance with incomplete resources finds the face of its own document')

// Checkbox and radio widgets keep their normal appearance in a state
// dictionary; every state stream still needs the resources of its source.
const mergedStates = await loadPdfDocument(await mergePdfDocuments([
  await makeBareAppearanceFormPdf('First', 'Alice', StandardFonts.Helvetica, 'Helv'),
  await makeBareAppearanceFormPdf('Second', 'Bob', StandardFonts.TimesRoman, 'Helv', false, true),
]))
const stateWidget = mergedStates.getForm().getField('Second').acroField.getWidgets()[0]
const stateNormal = stateWidget.dict.lookupMaybe(PDFName.of('AP'), PDFDict)?.get(PDFName.of('N'))
const stateResolved = stateNormal ? mergedStates.context.lookup(stateNormal) : undefined
const stateStream = stateResolved instanceof PDFDict
  ? stateResolved.lookupMaybe(PDFName.of('On'), PDFStream)
  : undefined
const stateFont = stateStream?.dict.lookupMaybe(PDFName.of('Resources'), PDFDict)
  ?.lookupMaybe(PDFName.of('Font'), PDFDict)
  ?.lookupMaybe(PDFName.of('Helv'), PDFDict)
  ?.lookup(PDFName.of('BaseFont'))?.toString()
assert.equal(stateFont, '/Times-Roman',
  'a state appearance finds the face of its own document')

// A field whose widgets span pages stays one field when pages are reordered or
// when an inserted page splits the document.
const reorderedShared = await loadPdfDocument(
  await reorderPdfPages(await makeMultiWidgetFormPdf(), [1, 0]))
assert.deepEqual(fieldNames(reorderedShared), ['Shared'])
assert.equal(reorderedShared.getForm().getField('Shared').acroField.getWidgets().length, 2)
const insertedShared = await loadPdfDocument(await insertPdfPages(
  await makeMultiWidgetFormPdf(), await makePdf([[10, 10]], 'Inserted'), 1))
assert.deepEqual(fieldNames(insertedShared), ['Shared'])
assert.equal(insertedShared.getForm().getField('Shared').acroField.getWidgets().length, 2,
  'inserting between widget pages keeps one shared field')

// The calculation order of a form survives a page operation.
const calculatedForm = await loadPdfDocument(
  await extractPdfPages(await makeCalculatedFormPdf(['First', 'Second']), [0]))
const calculatedOrder = calculatedForm.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict)
  ?.lookupMaybe(PDFName.of('CO'), PDFArray)
assert.equal(calculatedOrder?.size(), 2, 'the calculation order survives a page operation')
const calculatedNames = calculatedOrder?.asArray().map(entry => {
  const field = calculatedForm.context.lookup(entry, PDFDict)
  return field?.lookupMaybe(PDFName.of('T'), PDFString, PDFHexString)?.decodeText()
})
assert.deepEqual(calculatedNames, ['Second', 'First'], 'the calculation order keeps its order')
// A field that was not copied is left out of the order, because a calculation
// cannot run on a field that is not there.
const calculatedMerged = await loadPdfDocument(await mergePdfDocuments([
  await makeCalculatedFormPdf(['First', 'Second']),
  await makeCalculatedFormPdf(['Third']),
]))
const calculatedMergedOrder = calculatedMerged.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict)
  ?.lookupMaybe(PDFName.of('CO'), PDFArray)
assert.equal(calculatedMergedOrder?.size(), 3,
  'the calculation orders of both documents are kept')

// Signature widgets keep their field type and signable flags.
const extractedSignature = await loadPdfDocument(await extractPdfPages(await makeSignaturePdf(), [0]))
const signatureFields = extractedSignature.getForm().getFields()
assert.equal(signatureFields.length, 1)
assert.ok(signatureFields[0] instanceof PDFSignature)
assert.equal(signatureFields[0].getName(), 'Signature')
assert.equal(
  extractedSignature.getForm().acroForm.dict.lookup(PDFName.of('SigFlags'))?.toString(), '1')

// Nested fields keep their hierarchy: only the root is registered in Fields,
// and the child remains addressable by its fully qualified name.
const nested = await loadPdfDocument(await extractPdfPages(await makeNestedFormPdf('Nested'), [0]))
const nestedAcroForm = nested.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict)
const nestedFields = nestedAcroForm?.lookupMaybe(PDFName.of('Fields'), PDFArray)
assert.equal(nestedFields?.size(), 1, 'AcroForm.Fields has one root entry')
const nestedRoot = nested.context.lookup(nestedFields?.get(0), PDFDict)
const nestedRootName = nestedRoot?.get(PDFName.of('T'))
assert.ok(nestedRootName instanceof PDFString)
assert.equal(nestedRootName.decodeText(), 'form')
assert.deepEqual(fieldNames(nested), ['form.child'],
  'pdf-lib exposes the terminal field by its fully qualified name')
const nestedChild = nested.getForm().getField('form.child')
assert.ok(nestedChild instanceof PDFTextField)
assert.equal(nestedChild.getText(), 'Nested')
assert.equal(nestedChild.acroField.getWidgets()[0].P()?.toString(),
  nested.getPages()[0].ref.toString())

// ---------- Internal links and bookmarks survive page operations ----------
const linked = await makeLinkAndOutlinePdf()

const extractedLinked = await loadPdfDocument(await extractPdfPages(linked, [2, 0]))
const extractedUriLinks = linkAnnotations(extractedLinked, 0)
assert.equal(extractedUriLinks.length, 1, 'URI link survives extraction')
assert.equal(
  extractedUriLinks[0].lookup(PDFName.of('A'), PDFDict)
    .get(PDFName.of('URI'))?.toString(),
  '(https://example.com/docs)')
const extractedInternalLinks = linkAnnotations(extractedLinked, 1)
assert.equal(extractedInternalLinks.length, 1,
  'internal link to a retained page survives extraction')
assert.equal(destinationPage(extractedLinked, extractedInternalLinks[0]), 0,
  'internal destination is remapped to the copied target page')
assert.equal(extractedInternalLinks[0].get(PDFName.of('P'))?.toString(),
  extractedLinked.getPage(1).ref.toString(),
  'restored link points at its copied page')
const extractedOutline = outlineTopLevel(extractedLinked)
assert.deepEqual(extractedOutline.map(outlineTitle), ['Start', 'End'])
assert.equal(destinationPage(extractedLinked, extractedOutline[0]), 1)
assert.equal(destinationPage(extractedLinked, extractedOutline[1]), 0)
assert.equal(outlineChild(extractedOutline[1]), undefined,
  'bookmark to an unselected page loses its dropped child')

const deletedLinked = await loadPdfDocument(await deletePdfPages(linked, [2]))
assert.equal(linkAnnotations(deletedLinked, 0).length, 0,
  'link to a deleted page is removed')
assert.equal(linkAnnotations(deletedLinked, 1).length, 0)
const deletedOutline = outlineTopLevel(deletedLinked)
assert.deepEqual(deletedOutline.map(outlineTitle), ['Start', 'End'])
assert.equal(destinationPage(deletedLinked, deletedOutline[0]), 0)
assert.equal(deletedOutline[1].get(PDFName.of('Dest')), undefined,
  'bookmark to a deleted page keeps only its surviving children')
const deletedMiddle = outlineChild(deletedOutline[1])
assert.ok(deletedMiddle)
assert.equal(outlineTitle(deletedMiddle), 'Middle')
assert.equal(destinationPage(deletedLinked, deletedMiddle), 1)

const mergedLinked = await loadPdfDocument(await mergePdfDocuments([linked, linked]))
assert.equal(destinationPage(mergedLinked, linkAnnotations(mergedLinked, 0)[0]), 2,
  'first document link targets the first copied page set')
assert.equal(destinationPage(mergedLinked, linkAnnotations(mergedLinked, 3)[0]), 5,
  'second document link targets the second copied page set')
const mergedOutline = outlineTopLevel(mergedLinked)
assert.deepEqual(mergedOutline.map(outlineTitle), ['Start', 'End', 'Start', 'End'])
assert.deepEqual(mergedOutline.map(item => destinationPage(mergedLinked, item)),
  [0, 2, 3, 5], 'merged outlines keep their document page mapping')

const insertedLinked = await loadPdfDocument(
  await insertPdfPages(linked, await makePdf([[10, 10]], 'Inserted'), 1))
assert.equal(destinationPage(insertedLinked, linkAnnotations(insertedLinked, 0)[0]), 3,
  'link destinations follow pages shifted by an insertion')
const insertedOutline = outlineTopLevel(insertedLinked)
assert.deepEqual(insertedOutline.map(outlineTitle), ['Start', 'End'])
assert.deepEqual(insertedOutline.map(item => destinationPage(insertedLinked, item)),
  [0, 3], 'outline destinations follow inserted pages')

// ---------- The open action and the page effects survive page operations ----------
const presentation = await makePresentationPdf()
const presented = await loadPdfDocument(await reorderPdfPages(presentation, [1, 0]))
const openAction = presented.catalog.lookupMaybe(PDFName.of('OpenAction'), PDFDict)
assert.ok(openAction, 'the document keeps its open action')
assert.equal(openAction?.lookup(PDFName.of('S'))?.toString(), '/GoTo')
const openDestination = openAction?.lookupMaybe(PDFName.of('D'), PDFArray)
const openPage = openDestination?.get(0)
assert.ok(openPage instanceof PDFRef, 'the open action points at a page')
assert.equal(openPage.toString(), presented.getPage(0).ref.toString(),
  'the open action points at the copied page')
const presentedPage = presented.getPage(0)
assert.ok(presentedPage.node.get(PDFName.of('Trans')), 'the copied page keeps its transition')
assert.equal(presentedPage.node.get(PDFName.of('Dur'))?.toString(), '3',
  'the copied page keeps its display duration')
assert.ok(presentedPage.node.get(PDFName.of('Thumb')), 'the copied page keeps its thumbnail')
assert.equal(await pdfjsText(await reorderPdfPages(presentation, [1, 0])), '',
  'the copied presentation is a readable PDF')
const cutPresentation = await loadPdfDocument(await extractPdfPages(presentation, [0]))
assert.equal(cutPresentation.catalog.get(PDFName.of('OpenAction')), undefined,
  'an open action that points at a removed page is dropped')

// ---------- The structures of the catalog survive page operations ----------
const structured = await loadPdfDocument(
  await reorderPdfPages(await makeCatalogStructuresPdf(), [1, 0]))
const structuredNames = structured.catalog.lookupMaybe(PDFName.of('Names'), PDFDict)
const structuredFiles = structuredNames
  ?.lookupMaybe(PDFName.of('EmbeddedFiles'), PDFDict)
  ?.lookupMaybe(PDFName.of('Names'), PDFArray)
assert.equal(structuredFiles?.size(), 2, 'the attachment of the document is kept')
assert.equal(structuredFiles?.get(0).toString(), '(notes.txt)',
  'the attachment keeps its name')
const structuredFile = structured.context.lookup(structuredFiles?.get(1))
assert.ok(structuredFile instanceof PDFDict, 'the attachment keeps its file specification')
const structuredEmbedded = structured.context.lookup(
  structuredFile.lookupMaybe(PDFName.of('EF'), PDFDict)?.get(PDFName.of('F')))
assert.ok(structuredEmbedded instanceof PDFRawStream, 'the file of the attachment is copied')
assert.match(new TextDecoder().decode(structuredEmbedded.getContents()), /attachment content/,
  'the file keeps its content')
const structuredDests = structuredNames
  ?.lookupMaybe(PDFName.of('Dests'), PDFDict)
  ?.lookupMaybe(PDFName.of('Names'), PDFArray)
assert.equal(structuredDests?.size(), 2, 'the named destination is kept')
const structuredDest = structuredDests?.get(1)
assert.ok(structuredDest instanceof PDFArray, 'the named destination points at a destination')
assert.equal(structuredDest.get(0).toString(), structured.getPage(0).ref.toString(),
  'the named destination points at the copied page')
assert.equal(structured.catalog.lookupMaybe(PDFName.of('ViewerPreferences'), PDFDict)
  ?.get(PDFName.of('FitWindow'))?.toString(), 'true',
  'the viewer preferences of the source are copied')
assert.equal(structured.catalog.lookup(PDFName.of('Lang'), PDFString).decodeText(), 'en-US',
  'the language of the source is copied')
assert.equal(structured.catalog.lookupMaybe(PDFName.of('URI'), PDFDict)
  ?.lookup(PDFName.of('Base'), PDFString).decodeText(), 'https://example.com/handbook/',
  'the base URI of the source is copied')
assert.equal(structured.catalog.lookup(PDFName.of('PageLayout'), PDFName).decodeText(),
  'TwoColumnLeft', 'the page layout of the source is copied')
assert.equal(structured.catalog.lookup(PDFName.of('PageMode'), PDFName).decodeText(),
  'UseAttachments', 'the page mode of the source is copied when the export has the files')
assert.equal(structured.catalog.lookup(PDFName.of('Legal'), PDFString).decodeText(),
  'Copyright the example studio', 'the legal notice of the source is copied')
assert.equal(structured.catalog.lookup(PDFName.of('Version'), PDFString).decodeText(), '1.7',
  'the version of the source is copied')
assert.equal(structured.catalog.lookupMaybe(PDFName.of('SpiderInfo'), PDFDict)
  ?.lookupMaybe(PDFName.of('Fonts'), PDFArray)?.size(), 1,
  'the web-capture information of the source is copied')
const structuredPortfolio = structured.catalog.lookupMaybe(PDFName.of('Collection'), PDFDict)
assert.ok(structuredPortfolio, 'the portfolio of the source is copied')
const structuredPortfolioItems = structuredPortfolio
  ?.lookupMaybe(PDFName.of('Schema'), PDFDict)
  ?.lookupMaybe(PDFName.of('Items'), PDFArray)
assert.equal(structuredPortfolioItems?.size(), 1, 'the portfolio keeps its items')
const structuredPortfolioItem = structured.context.lookup(structuredPortfolioItems!.get(0))
assert.ok(structuredPortfolioItem instanceof PDFDict, 'the item of the portfolio is a dictionary')
const structuredPortfolioStream = structured.context.lookup(
  structuredPortfolioItem.lookupMaybe(PDFName.of('EF'), PDFDict)?.get(PDFName.of('F')))
assert.ok(structuredPortfolioStream instanceof PDFRawStream, 'the file of the portfolio is copied')
assert.equal(new TextDecoder().decode(decodePDFRawStream(structuredPortfolioStream).decode()),
  'the sheet of the source', 'the file of the portfolio keeps its content')
assert.equal(structured.catalog.lookupMaybe(PDFName.of('PieceInfo'), PDFDict)
  ?.lookupMaybe(PDFName.of('Private'), PDFDict)
  ?.lookup(PDFName.of('Owner'), PDFString).decodeText(), 'Example studio',
  'the private data of the source is copied')
const structuredAssociated = structured.catalog.lookupMaybe(PDFName.of('AF'), PDFArray)
assert.equal(structuredAssociated?.size(), 1, 'the associated file of the source is copied')
const structuredAssociatedSpec = structured.context.lookup(structuredAssociated!.get(0))
assert.ok(structuredAssociatedSpec instanceof PDFDict, 'the associated file is a dictionary')
assert.equal(structuredAssociatedSpec.lookup(PDFName.of('UF'), PDFString).decodeText(),
  'model.u3d', 'the associated file keeps its name')
const structuredAssociatedStream = structured.context.lookup(
  structuredAssociatedSpec.lookupMaybe(PDFName.of('EF'), PDFDict)?.get(PDFName.of('F')))
assert.ok(structuredAssociatedStream instanceof PDFRawStream, 'the file of the annotation is copied')
assert.equal(new TextDecoder().decode(decodePDFRawStream(structuredAssociatedStream).decode()),
  'the model of the source', 'the associated file keeps its content')
const structuredLabels = structured.catalog.lookupMaybe(PDFName.of('PageLabels'), PDFDict)
  ?.lookupMaybe(PDFName.of('Nums'), PDFArray)
assert.equal(structuredLabels?.size(), 4, 'the page labels are written for the pages')
assert.equal(structuredLabels?.get(0).toString(), '0', 'the first page keeps its label')
assert.equal(structuredLabels?.get(2).toString(), '1', 'the second page keeps its label')
const structuredPacket = structured.context.lookup(structured.catalog.lookup(PDFName.of('Metadata')))
assert.ok(structuredPacket instanceof PDFRawStream, 'the XMP packet of the source is copied')
assert.match(new TextDecoder().decode(structuredPacket.getContents()), /<x:xmpmeta/,
  'the XMP packet keeps its content')
const structuredScripts = structuredNames
  ?.lookupMaybe(PDFName.of('JavaScript'), PDFDict)
  ?.lookupMaybe(PDFName.of('Names'), PDFArray)
assert.equal(structuredScripts?.size(), 2, 'the script of the document is kept')
const structuredScript = structured.context.lookup(structuredScripts?.get(1))
assert.ok(structuredScript instanceof PDFDict, 'the script is an action')
assert.match(String(structuredScript.lookup(PDFName.of('JS'))?.toString()), /hello/,
  'the script keeps its code')
const structuredActions = structured.catalog.lookupMaybe(PDFName.of('AA'), PDFDict)
const structuredClose = structured.context.lookup(structuredActions?.get(PDFName.of('WC')))
assert.ok(structuredClose instanceof PDFDict, 'the action of the document is kept')
assert.match(String(structuredClose.lookup(PDFName.of('JS'))?.toString()), /closed/,
  'the action keeps its code')
// The pages of the fixture were reordered, so the jump of the action points at
// the first page of the output and the jump of the script at the second.
const structuredCloseNext = structuredClose.lookupMaybe(PDFName.of('Next'), PDFDict)
const structuredCloseDestination = structuredCloseNext?.lookupMaybe(PDFName.of('D'), PDFArray)
assert.equal(structuredCloseDestination?.get(0).toString(), structured.getPage(0).ref.toString(),
  'the jump of the action points at the copied page')
const structuredScriptNext = structuredScript.lookupMaybe(PDFName.of('Next'), PDFDict)
const structuredScriptDestination = structuredScriptNext?.lookupMaybe(PDFName.of('D'), PDFArray)
assert.equal(structuredScriptDestination?.get(0).toString(), structured.getPage(1).ref.toString(),
  'the jump of the script points at the copied page')
const structuredPageObjects = [...structured.context.enumerateIndirectObjects()]
  .filter(([, object]) => object instanceof PDFDict &&
    object.lookupMaybe(PDFName.of('Type'), PDFName)?.decodeText() === 'Page')
assert.equal(structuredPageObjects.length, 2, 'the output holds no page of the source')
// The first page of the source is the second page of the output, and its jump
// points at the second page of the source, which is the first page of the
// output.
const structuredPageActions = structured.getPages()[1].node
  .lookupMaybe(PDFName.of('AA'), PDFDict)
const structuredOpen = structuredPageActions?.lookupMaybe(PDFName.of('O'), PDFDict)
assert.ok(structuredOpen, 'the actions of the page are kept')
const structuredOpenNext = structuredOpen?.lookupMaybe(PDFName.of('Next'), PDFDict)
const structuredOpenDestination = structuredOpenNext?.lookupMaybe(PDFName.of('D'), PDFArray)
assert.equal(structuredOpenDestination?.get(0).toString(), structured.getPage(0).ref.toString(),
  'the jump of the page points at the copied page')

// ---------- The structure of a tagged PDF survives page operations ----------
const tagged = await makeTaggedPdf(2)

const extractedTagged = await loadPdfDocument(await extractPdfPages(tagged, [1]))
const taggedRoot = extractedTagged.catalog.lookupMaybe(PDFName.of('StructTreeRoot'), PDFDict)
assert.ok(taggedRoot, 'the structure tree survives extraction')
const taggedKids = taggedRoot.lookupMaybe(PDFName.of('K'), PDFArray)
assert.equal(taggedKids?.size(), 1, 'the tree keeps its document element')
const taggedDocument = extractedTagged.context.lookup(taggedKids!.get(0))
assert.ok(taggedDocument instanceof PDFDict, 'the document element is a dictionary')
const taggedElements = taggedDocument.lookupMaybe(PDFName.of('K'), PDFArray)
assert.equal(taggedElements?.size(), 1, 'only the elements of the copied pages are kept')
const taggedHeading = extractedTagged.context.lookup(taggedElements!.get(0))
assert.ok(taggedHeading instanceof PDFDict, 'the heading is a dictionary')
assert.equal(taggedHeading.get(PDFName.of('Pg'))?.toString(),
  extractedTagged.getPage(0).ref.toString(), 'the heading points at the copied page')
assert.equal(taggedHeading.lookupMaybe(PDFName.of('K'), PDFArray)?.get(0).toString(), '0',
  'the marked content keeps its number')
assert.equal(extractedTagged.getPage(0).node.get(PDFName.of('StructParents'))?.toString(), '0',
  'the page points at its entry of the parent tree')
const taggedParentTree = taggedRoot.lookupMaybe(PDFName.of('ParentTree'), PDFDict)
assert.ok(taggedParentTree, 'the parent tree survives extraction')
const taggedNums = taggedParentTree.lookupMaybe(PDFName.of('Nums'), PDFArray)
assert.equal(taggedNums?.size(), 2, 'the parent tree holds the page')
const taggedTreeArray = extractedTagged.context.lookup(taggedNums!.get(1))
assert.ok(taggedTreeArray instanceof PDFArray, 'the parent tree entry is a list')
assert.equal(extractedTagged.context.lookup(taggedTreeArray.get(0)), taggedHeading,
  'the parent tree points at the element of the marked content')

// An annotation of a copied page keeps its place in the structure: the parent
// tree of the output has its own numbers, so the annotation names the entry of
// the output that holds the element it belongs to.
const taggedAnnotation = await loadPdfDocument(
  await extractPdfPages(await makeTaggedAnnotationPdf(), [0]))
const taggedAnnotationAnnots = taggedAnnotation.getPages()[0].node
  .lookupMaybe(PDFName.of('Annots'), PDFArray)
assert.equal(taggedAnnotationAnnots?.size(), 1, 'the annotation of the page is copied')
const taggedAnnotationStructParent = taggedAnnotation.context
  .lookup(taggedAnnotationAnnots!.get(0), PDFDict)
  ?.lookup(PDFName.of('StructParent'), PDFNumber)
assert.ok(taggedAnnotationStructParent, 'the annotation names its place in the structure')
const taggedAnnotationNums = taggedAnnotation.catalog
  .lookupMaybe(PDFName.of('StructTreeRoot'), PDFDict)
  ?.lookupMaybe(PDFName.of('ParentTree'), PDFDict)
  ?.lookupMaybe(PDFName.of('Nums'), PDFArray)
assert.ok(taggedAnnotationNums, 'the output carries the parent tree')
const taggedAnnotationEntry = taggedAnnotation.context.lookup(
  taggedAnnotationNums!.get(taggedAnnotationStructParent.asNumber() * 2 + 1))
assert.ok(taggedAnnotationEntry instanceof PDFDict, 'the entry of the annotation is an element')
assert.equal(taggedAnnotationEntry.lookup(PDFName.of('S'))?.toString(), '/Figure',
  'the annotation belongs to the element of the source')
// The element names the annotation as an object of its page. The copied page
// keeps its annotation, so the reference has to point at that one.
const taggedAnnotationElement = taggedAnnotation.context.lookup(
  taggedAnnotation.catalog.lookupMaybe(PDFName.of('StructTreeRoot'), PDFDict)!
    .lookupMaybe(PDFName.of('K'), PDFArray)!.get(0))
assert.ok(taggedAnnotationElement instanceof PDFDict, 'the element of the output is a dictionary')
const taggedAnnotationKids = taggedAnnotationElement.lookupMaybe(PDFName.of('K'), PDFArray)
assert.equal(taggedAnnotationKids?.size(), 2,
  'the element keeps its marked content and its object')
const taggedAnnotationObject = taggedAnnotation.context.lookup(taggedAnnotationKids!.get(1))
assert.ok(taggedAnnotationObject instanceof PDFDict, 'the object of the element is a dictionary')
assert.equal(taggedAnnotationObject.lookup(PDFName.of('Type'))?.toString(), '/OBJR',
  'the element names an object of its page')
assert.equal(taggedAnnotationObject.get(PDFName.of('Obj'))?.toString(),
  taggedAnnotationAnnots!.get(0).toString(),
  'the structure names the annotation that is on the page')
// The boxes of a copied page stay with it: a printer needs the trim of the
// page to cut it.
assert.equal(taggedAnnotation.getPages()[0].node.get(PDFName.of('TrimBox'))?.toString(),
  '[ 10 20 190 180 ]', 'the copied page keeps its trim box')

const reorderedTagged = await loadPdfDocument(await reorderPdfPages(tagged, [1, 0]))
const reorderedElements = reorderedTagged.catalog
  .lookupMaybe(PDFName.of('StructTreeRoot'), PDFDict)
  ?.lookupMaybe(PDFName.of('K'), PDFArray)
assert.equal(reorderedElements?.size(), 1, 'the tree survives a reordering')
const reorderedDocument = reorderedTagged.context.lookup(reorderedElements!.get(0))
assert.ok(reorderedDocument instanceof PDFDict, 'the document element is a dictionary')
const reorderedHeadings = reorderedDocument.lookupMaybe(PDFName.of('K'), PDFArray)
assert.equal(reorderedHeadings?.size(), 2, 'both pages keep their element')
const reorderedHeading = reorderedTagged.context.lookup(reorderedHeadings!.get(0))
assert.ok(reorderedHeading instanceof PDFDict, 'the heading is a dictionary')
assert.equal(reorderedHeading.get(PDFName.of('Pg'))?.toString(),
  reorderedTagged.getPage(1).ref.toString(),
  'the element follows its page through a reordering')
const reorderedSecondHeading = reorderedTagged.context.lookup(reorderedHeadings!.get(1))
assert.ok(reorderedSecondHeading instanceof PDFDict, 'the heading is a dictionary')
assert.equal(reorderedSecondHeading.get(PDFName.of('Pg'))?.toString(),
  reorderedTagged.getPage(0).ref.toString(),
  'the element of the moved page points at its new place')

const mergedTagged = await loadPdfDocument(await mergePdfDocuments([tagged, tagged]))
const mergedRoot = mergedTagged.catalog.lookupMaybe(PDFName.of('StructTreeRoot'), PDFDict)
assert.ok(mergedRoot, 'the merged document carries a structure tree')
const mergedKids = mergedRoot.lookupMaybe(PDFName.of('K'), PDFArray)
assert.equal(mergedKids?.size(), 2, 'the trees of both documents are merged')
const mergedFirst = mergedTagged.context.lookup(mergedKids!.get(0))
assert.ok(mergedFirst instanceof PDFDict, 'the first document element is a dictionary')
const mergedFirstHeadings = mergedFirst.lookupMaybe(PDFName.of('K'), PDFArray)
assert.equal(mergedFirstHeadings?.size(), 2, 'the first document keeps its elements')
const mergedFirstHeading = mergedTagged.context.lookup(mergedFirstHeadings!.get(0))
assert.ok(mergedFirstHeading instanceof PDFDict, 'the heading is a dictionary')
assert.equal(mergedFirstHeading.get(PDFName.of('Pg'))?.toString(),
  mergedTagged.getPage(0).ref.toString(), 'the first document keeps its page')
const mergedSecond = mergedTagged.context.lookup(mergedKids!.get(1))
assert.ok(mergedSecond instanceof PDFDict, 'the second document element is a dictionary')
const mergedSecondHeadings = mergedSecond.lookupMaybe(PDFName.of('K'), PDFArray)
assert.equal(mergedSecondHeadings?.size(), 2, 'the second document keeps its elements')
const mergedSecondHeading = mergedTagged.context.lookup(mergedSecondHeadings!.get(0))
assert.ok(mergedSecondHeading instanceof PDFDict, 'the heading is a dictionary')
assert.equal(mergedSecondHeading.get(PDFName.of('Pg'))?.toString(),
  mergedTagged.getPage(2).ref.toString(), 'the second document keeps its page')

// ---------- The media of a multimedia annotation survives page operations ----------
const media = await makeMediaPdf()

const extractedMedia = await loadPdfDocument(await extractPdfPages(media, [0]))
const mediaFiles = extractedMedia.catalog.lookupMaybe(PDFName.of('Names'), PDFDict)
  ?.lookupMaybe(PDFName.of('EmbeddedFiles'), PDFDict)
  ?.lookupMaybe(PDFName.of('Names'), PDFArray)
assert.equal(mediaFiles?.size(), 2, 'the media of the annotation is listed as a file')
const mediaFile = extractedMedia.context.lookup(mediaFiles?.get(1))
assert.ok(mediaFile instanceof PDFDict, 'the file of the annotation is a dictionary')
const mediaStream = extractedMedia.context.lookup(
  mediaFile.lookupMaybe(PDFName.of('EF'), PDFDict)?.get(PDFName.of('F')))
assert.ok(mediaStream instanceof PDFRawStream, 'the file of the annotation is copied')
assert.equal(new TextDecoder().decode(decodePDFRawStream(mediaStream).decode()),
  'the model of the source', 'the media of the annotation keeps its content')

// ---------- The color profile of a PDF survives page operations ----------
const intent = await makeIntentPdf()

const extractedIntent = await loadPdfDocument(await extractPdfPages(intent, [0]))
const extractedIntents = extractedIntent.catalog.lookupMaybe(PDFName.of('OutputIntents'), PDFArray)
assert.equal(extractedIntents?.size(), 1, 'the color profile survives extraction')
const extractedIntentEntry = extractedIntent.context.lookup(extractedIntents!.get(0))
assert.ok(extractedIntentEntry instanceof PDFDict, 'the output intent is a dictionary')
assert.equal(extractedIntentEntry.get(PDFName.of('S'))?.toString(), '/GTS_PDFA1',
  'the output intent keeps its kind')
const extractedProfile = extractedIntent.context.lookup(
  extractedIntentEntry.get(PDFName.of('DestOutputProfile')))
assert.ok(extractedProfile instanceof PDFRawStream, 'the color profile is a stream')
assert.equal(Buffer.from(
  decodePDFRawStream(extractedProfile as PDFRawStream).decode()).toString('latin1'),
  'the color profile of the source',
  'the color profile travels into the output document')

// A merged document shows one profile for all of its pages, so the profile of
// the first document that has one is used.
const mergedIntent = await loadPdfDocument(await mergePdfDocuments([intent, base]))
const mergedIntents = mergedIntent.catalog.lookupMaybe(PDFName.of('OutputIntents'), PDFArray)
assert.equal(mergedIntents?.size(), 1, 'the merged document holds one color profile')

// ---------- The article threads of a PDF survive page operations ----------
const threaded = await makeThreadedPdf(2)

const extractedThreaded = await loadPdfDocument(await extractPdfPages(threaded, [1]))
const extractedThreads = extractedThreaded.catalog.lookupMaybe(PDFName.of('Threads'), PDFArray)
assert.equal(extractedThreads?.size(), 1, 'the thread survives extraction')
const extractedThread = extractedThreaded.context.lookup(extractedThreads!.get(0))
assert.ok(extractedThread instanceof PDFDict, 'the thread is a dictionary')
const extractedInfo = extractedThread.lookupMaybe(PDFName.of('I'), PDFDict)
assert.equal(extractedInfo?.lookup(PDFName.of('Title'))?.toString(), '(The article)',
  'the thread keeps its title')
const extractedBead = extractedThreaded.context.lookup(extractedThread.get(PDFName.of('F')))
assert.ok(extractedBead instanceof PDFDict, 'the bead is a dictionary')
assert.equal(extractedBead.get(PDFName.of('P'))?.toString(),
  extractedThreaded.getPage(0).ref.toString(), 'the bead points at the copied page')
// The bead of the page that was not copied is left out, so the ring is closed
// around the bead that stayed.
assert.equal(extractedBead.get(PDFName.of('N'))?.toString(),
  extractedBead.get(PDFName.of('V'))?.toString(), 'the ring is closed around the bead that stayed')

const reorderedThreaded = await loadPdfDocument(await reorderPdfPages(threaded, [1, 0]))
const reorderedThreads = reorderedThreaded.catalog.lookupMaybe(PDFName.of('Threads'), PDFArray)
assert.equal(reorderedThreads?.size(), 1, 'the thread survives a reordering')
const reorderedThread = reorderedThreaded.context.lookup(reorderedThreads!.get(0))
assert.ok(reorderedThread instanceof PDFDict, 'the thread is a dictionary')
const reorderedBead = reorderedThreaded.context.lookup(reorderedThread.get(PDFName.of('F')))
assert.ok(reorderedBead instanceof PDFDict, 'the bead is a dictionary')
assert.equal(reorderedBead.get(PDFName.of('P'))?.toString(),
  reorderedThreaded.getPage(1).ref.toString(), 'the bead follows its page through a reordering')

const mergedThreaded = await loadPdfDocument(await mergePdfDocuments([threaded, threaded]))
const mergedThreads = mergedThreaded.catalog.lookupMaybe(PDFName.of('Threads'), PDFArray)
assert.equal(mergedThreads?.size(), 2, 'the threads of both documents are kept')
const mergedThread = mergedThreaded.context.lookup(mergedThreads!.get(1))
assert.ok(mergedThread instanceof PDFDict, 'the thread of the second document is a dictionary')
const mergedBead = mergedThreaded.context.lookup(mergedThread.get(PDFName.of('F')))
assert.ok(mergedBead instanceof PDFDict, 'the bead is a dictionary')
assert.equal(mergedBead.get(PDFName.of('P'))?.toString(),
  mergedThreaded.getPage(2).ref.toString(), 'the thread keeps the pages of its own document')

// ---------- The article beads of the pages of a PDF survive page operations ----------
const beaded = await makeBeadedPdf(2)

const extractedBeaded = await loadPdfDocument(await extractPdfPages(beaded, [1]))
const extractedBeadList = extractedBeaded.getPage(0).node.lookupMaybe(PDFName.of('B'), PDFArray)
assert.equal(extractedBeadList?.size(), 1, 'the bead of the copied page survives extraction')
const extractedOldBead = extractedBeaded.context.lookup(extractedBeadList!.get(0))
assert.ok(extractedOldBead instanceof PDFDict, 'the bead is a dictionary')
assert.equal(extractedOldBead.get(PDFName.of('P'))?.toString(),
  extractedBeaded.getPage(0).ref.toString(), 'the bead points at the copied page')
// The bead of the page that was not copied is left out, so the chain is closed
// around the bead that stayed.
assert.equal(extractedOldBead.get(PDFName.of('N'))?.toString(),
  extractedOldBead.get(PDFName.of('V'))?.toString(), 'the chain is closed around the bead that stayed')

const reorderedBeaded = await loadPdfDocument(await reorderPdfPages(beaded, [1, 0]))
const reorderedBeadList = reorderedBeaded.getPage(0).node.lookupMaybe(PDFName.of('B'), PDFArray)
assert.equal(reorderedBeadList?.size(), 1, 'the bead survives a reordering')
const reorderedOldBead = reorderedBeaded.context.lookup(reorderedBeadList!.get(0))
assert.ok(reorderedOldBead instanceof PDFDict, 'the bead is a dictionary')
// The second page of the source is the first page of the output, and its bead
// follows it there.
assert.equal(reorderedOldBead.get(PDFName.of('P'))?.toString(),
  reorderedBeaded.getPage(0).ref.toString(), 'the bead follows its page through a reordering')

const mergedBeaded = await loadPdfDocument(await mergePdfDocuments([beaded, beaded]))
const mergedBeadList = mergedBeaded.getPage(0).node.lookupMaybe(PDFName.of('B'), PDFArray)
assert.equal(mergedBeadList?.size(), 1, 'the bead of the first document is kept')
const mergedOldBead = mergedBeaded.context.lookup(mergedBeadList!.get(0))
assert.ok(mergedOldBead instanceof PDFDict, 'the bead is a dictionary')
assert.equal(mergedOldBead.get(PDFName.of('P'))?.toString(),
  mergedBeaded.getPage(0).ref.toString(), 'the bead keeps the pages of its own document')

// ---------- The layers of a PDF survive page operations ----------
const layered = await makeLayeredPdf(2)

const extractedLayered = await loadPdfDocument(await extractPdfPages(layered, [1]))
const layeredProperties = extractedLayered.catalog.lookupMaybe(PDFName.of('OCProperties'), PDFDict)
assert.ok(layeredProperties, 'the layers survive extraction')
const layeredGroups = layeredProperties.lookupMaybe(PDFName.of('OCGs'), PDFArray)
assert.equal(layeredGroups?.size(), 2, 'the groups of the source are listed')
const layeredConfig = layeredProperties.lookupMaybe(PDFName.of('D'), PDFDict)
assert.ok(layeredConfig, 'the layers keep their state')
const layeredOn = layeredConfig.lookupMaybe(PDFName.of('ON'), PDFArray)
const layeredOff = layeredConfig.lookupMaybe(PDFName.of('OFF'), PDFArray)
assert.equal(layeredOn?.size(), 1, 'the shown layer stays shown')
assert.equal(layeredOff?.size(), 1, 'the hidden layer stays hidden')
// The group of the page is the group that the state hides, so the page keeps
// the layers it had.
const layeredPageProperties = extractedLayered.getPage(0).node.Resources()
  ?.lookupMaybe(PDFName.of('Properties'), PDFDict)
assert.ok(layeredPageProperties, 'the page keeps the properties of its groups')
const layeredHiddenProperty = layeredPageProperties.lookupMaybe(PDFName.of('Hidden'), PDFDict)
assert.ok(layeredHiddenProperty, 'the page names the hidden group')
assert.equal(layeredHiddenProperty.get(PDFName.of('OC'))?.toString(),
  layeredOff!.get(0).toString(), 'the hidden group of the page is the group that stays hidden')
const layeredShownProperty = layeredPageProperties.lookupMaybe(PDFName.of('Shown'), PDFDict)
assert.ok(layeredShownProperty, 'the page names the shown group')
assert.equal(layeredShownProperty.get(PDFName.of('OC'))?.toString(),
  layeredOn!.get(0).toString(), 'the shown group of the page is the group that stays shown')
// A reader sees the same layers as the source.
const extractedLayers = await pdfjsLayers(await extractPdfPages(layered, [1]))
assert.deepEqual(extractedLayers.sort((a, b) => a[0].localeCompare(b[0])),
  [['Hidden', false], ['Shown', true]], 'a reader sees the layers of the source')
const extractedText = await pdfjsText(await extractPdfPages(layered, [1]))
assert.match(extractedText, /Shown 2/, 'the text of the page stays in the page')

const mergedLayered = await loadPdfDocument(await mergePdfDocuments([layered, layered]))
const mergedLayeredProperties = mergedLayered.catalog.lookupMaybe(PDFName.of('OCProperties'), PDFDict)
assert.ok(mergedLayeredProperties, 'the merged document carries the layers')
const mergedLayeredGroups = mergedLayeredProperties.lookupMaybe(PDFName.of('OCGs'), PDFArray)
assert.equal(mergedLayeredGroups?.size(), 4, 'the layers of both documents are listed')
const mergedLayeredConfig = mergedLayeredProperties.lookupMaybe(PDFName.of('D'), PDFDict)
assert.equal(mergedLayeredConfig?.lookupMaybe(PDFName.of('ON'), PDFArray)?.size(), 2,
  'both shown layers stay shown')
assert.equal(mergedLayeredConfig?.lookupMaybe(PDFName.of('OFF'), PDFArray)?.size(), 2,
  'both hidden layers stay hidden')

// Page-index and page-order guards used by page reordering and extraction.
assert.deepStrictEqual(assertPageIndices([0, 1], 3), [0, 1], 'valid indices pass through')
assert.throws(() => assertPageIndices([], 3), /Select at least one PDF page/, 'empty selection is refused')
assert.throws(() => assertPageIndices([0, 0], 3), /is selected more than once/, 'duplicate index is refused')
assert.throws(() => assertPageIndices([5], 3), /is outside the document/, 'out-of-range index is refused')
assert.deepStrictEqual(assertPageOrder([1, 0], 2), [1, 0], 'valid order passes through')
assert.throws(() => assertPageOrder([0], 2), /must include every page/, 'incomplete order is refused')

// Operation size caps and the default form resource categories.
assert.strictEqual(MAX_PDF_OPERATION_PAGES, 512, 'operation page cap')
assert.strictEqual(MAX_PDF_PAGE_POINTS, 14_400, 'page point cap')
assert.deepStrictEqual([...PDF_FORM_RESOURCE_CATEGORIES], ['Font', 'XObject', 'ExtGState', 'ColorSpace', 'Pattern', 'Shading', 'Properties'], 'form resource categories')
assert.ok(MAX_PDF_OPERATION_PAGES > 0 && MAX_PDF_PAGE_POINTS > 0, 'caps are positive')

// mergePdfMetadata: export fields win; undefined keeps the source value.
{
  const source = { title: 'Src', author: 'A', keywords: ['k1'] }
  const merged = mergePdfMetadata(source, { title: 'Exp' })
  assert.equal(merged.title, 'Exp', 'export title wins')
  assert.equal(merged.author, 'A', 'source author kept')
  assert.deepEqual(merged.keywords, ['k1'], 'source keywords kept')
  assert.deepEqual(mergePdfMetadata(source, undefined), source, 'no export info copies the source')
  assert.deepEqual(mergePdfMetadata(undefined, { title: 'Only' }), { title: 'Only' }, 'export-only metadata')
}

// keywordsOf splits the Info Keywords value on commas/semicolons and trims.
{
  const doc = await PDFDocument.create()
  const info = (doc as unknown as { getInfoDict(): PDFDict }).getInfoDict()
  info.set(PDFName.of('Keywords'), PDFHexString.fromText(' alpha , beta;gamma,  delta '))
  assert.deepEqual(keywordsOf(doc), ['alpha', 'beta', 'gamma', 'delta'], 'keywords split and trim')
  assert.deepEqual(keywordsOf(await PDFDocument.create()), [], 'no keywords yields an empty list')
}

// writePdfXmpMetadata puts a Metadata stream in the catalog.
{
  const doc = await PDFDocument.create()
  writePdfXmpMetadata(doc, '<x:xmpmeta/>')
  assert.ok(doc.catalog.lookup(PDFName.of('Metadata')), 'the catalog carries Metadata')
}

// pdfDestinationArray resolves arrays, nested dicts and named destinations.
{
  const pdf = await PDFDocument.create()
  const page = await pdf.addPage([100, 100])
  const destArr = pdf.context.obj([page.ref, PDFName.of('XYZ'), 0, 0, null])
  pdf.catalog.set(PDFName.of('Dests'), pdf.context.obj({ top: pdf.context.register(destArr) }))
  assert.strictEqual(pdfDestinationArray(pdf, undefined), null, 'no value resolves to null')
  assert.strictEqual(pdfDestinationArray(pdf, PDFNumber.of(5)), null, 'a non-name, non-array resolves to null')
  assert.strictEqual(pdfDestinationArray(pdf, destArr), destArr, 'an explicit array resolves to itself')
  assert.strictEqual(pdfDestinationArray(pdf, PDFName.of('top')), destArr, 'a name resolves through the Dests dict')
  assert.strictEqual(pdfDestinationArray(pdf, PDFHexString.fromText('top')), destArr, 'a hex name resolves too')
  assert.strictEqual(pdfDestinationArray(pdf, pdf.context.obj({ D: PDFName.of('top') })), destArr, 'a dict nests into D')
  assert.strictEqual(pdfDestinationArray(pdf, pdf.context.obj({})), null, 'a dict without D resolves to null')
  assert.strictEqual(pdfDestinationArray(pdf, PDFName.of('missing')), null, 'an unknown name resolves to null')
  // The Names/Dests name tree branch.
  const tree = pdf.context.obj({
    Names: pdf.context.obj([PDFHexString.fromText('named'), pdf.context.obj([page.ref, PDFName.of('Fit')])]),
  })
  pdf.catalog.set(PDFName.of('Names'), pdf.context.register(pdf.context.obj({ Dests: pdf.context.register(tree) })))
  const treeArr = pdfDestinationArray(pdf, PDFName.of('named'))
  assert.ok(treeArr instanceof PDFArray, 'a name resolves through the name tree')
  assert.strictEqual(treeArr!.size(), 2, 'the tree destination array')
  // A cycle hits the depth guard.
  const cycle = pdf.context.obj({})
  const cycleRef = pdf.context.register(cycle)
  cycle.set(PDFName.of('D'), cycleRef)
  assert.strictEqual(pdfDestinationArray(pdf, cycleRef), null, 'the depth guard stops a cycle')
}

// mergePdfFormResources copies per-category resources across contexts,
// skipping keys the target already carries.
{
  const src = await PDFDocument.create()
  const dst = await PDFDocument.create()
  const copier = PDFObjectCopier.for(src.context, dst.context)
  assert.strictEqual(mergePdfFormResources(dst.context, dst.context.obj({}), null, copier), 0, 'a null source copies nothing')
  const srcForm = src.context.obj({
    Font: src.context.obj({ F1: src.context.register(src.context.obj({ BaseFont: 'Helvetica' })) }),
    XObject: src.context.obj({ X1: src.context.register(src.context.obj({ Subtype: '/Form' })) }),
  })
  const dstForm = dst.context.obj({ Font: dst.context.obj({ F0: dst.context.obj({}) }) })
  assert.strictEqual(mergePdfFormResources(dst.context, dstForm, srcForm, copier), 2, 'the missing font and xobject are copied')
  const font = dstForm.lookupMaybe(PDFName.of('Font'), PDFDict)!
  assert.ok(font.has(PDFName.of('F0')), 'the target key survives')
  assert.ok(font.has(PDFName.of('F1')), 'the copied font lands')
  const xobject = dstForm.lookupMaybe(PDFName.of('XObject'), PDFDict)!
  assert.ok(xobject.has(PDFName.of('X1')), 'a missing category is created')
  assert.strictEqual(mergePdfFormResources(dst.context, dstForm, srcForm, copier), 0, 'existing keys are skipped on a second pass')
}

// savePdfDocument guards an empty document and saves with object streams.
{
  const empty = await PDFDocument.create()
  await assert.rejects(() => savePdfDocument(empty), /at least one page/, 'an empty document is refused')
  const doc = await PDFDocument.create()
  await doc.addPage([120, 90])
  const bytes = await savePdfDocument(doc)
  assert.ok(bytes.length > 0, 'the save produces bytes')
  assert.strictEqual(Buffer.from(bytes.slice(0, 5)).toString(), '%PDF-', 'the bytes carry a PDF header')
  const round = await loadPdfDocument(bytes)
  assert.strictEqual(round.getPageCount(), 1, 'the saved document round-trips')
}

// writePdfThreads appends thread refs to the catalog and raises the version.
{
  const out = await PDFDocument.create()
  await out.addPage([120, 90])
  assert.strictEqual(writePdfThreads(out, []), 0, 'no refs write nothing')
  assert.strictEqual(out.catalog.lookupMaybe(PDFName.of('Threads'), PDFArray), undefined, 'no Threads key without refs')
  const first = out.context.register(out.context.obj({ Type: 'Thread' }))
  assert.strictEqual(writePdfThreads(out, [first]), 1, 'one ref writes one')
  const second = out.context.register(out.context.obj({ Type: 'Thread' }))
  assert.strictEqual(writePdfThreads(out, [second]), 1, 'a second write appends')
  const threads = out.catalog.lookupMaybe(PDFName.of('Threads'), PDFArray)!
  assert.strictEqual(threads.size(), 2, 'the catalog keeps both threads')
  assert.strictEqual((out.catalog.get(PDFName.of('Version')) as PDFString).decodeText(), '2.0', 'the version is raised to 2.0')
}

console.log('PDF page operations, page-index/order guards and size/resource constants validation passed')


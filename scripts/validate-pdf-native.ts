import {
  pdfEditableText, pdfEditableVectors, pdfEditableTextWidgets,
  pdfEditableButtonWidgets, pdfEditableChoiceWidgets,
  pdfEditableLinkAnnotations, pdfEditableMarkupAnnotations,
  pdfEditableNoteAnnotations, pdfEditableFreeTextAnnotations,
  pdfEditableDrawingAnnotations, pdfEditablePushButtonWidgets,
  pdfEditableSignatureWidgets, pdfEditableStampAnnotations,
  pdfEditableImages, pdfEditableOutline, pdfFieldActions, safePdfLinkUrl,
  pdfEditableFileAttachmentAnnotations, pdfEditableNamedDestinations,
  pdfRecoveryStatus,
  pdfUnsupportedAnnotationTypes, pdfUnsupportedAnnotationWarning, pdfStandardStampName, pdfWidgetBorderInfo, type PdfOps,
} from '../src/editor/formats/pdf-native'
import { pdfImagePixels, pdfImagePixelSize, MAX_PDF_RECOVERED_IMAGE_EDGE, MAX_PDF_RECOVERED_IMAGE_PIXELS } from '../src/editor/formats/pdf-image-data'
import { pdfRichTextPlainText } from '../src/editor/formats/pdf-form-source'

function check(ok: unknown, message: string) {
  if (!ok) throw new Error('PDF native editable-object validation: ' + message)
}
const viewport = [2, 0, 0, -2, 0, 240] as const
const text = pdfEditableText({
  styles: { F1: { fontFamily: 'Helvetica' } },
  items: [
    { str: 'Editable PDF text', transform: [16, 0, 0, 16, 12, 44], fontName: 'F1', dir: 'ltr' },
    { str: 'Rotated', transform: [0, 16, -16, 0, 50, 60], fontName: 'F1' },
    { str: '', transform: [16, 0, 0, 16, 50, 60], fontName: 'F1' },
  ],
}, viewport, 400, 240, 2)
check(text.length === 1, 'skip empty/rotated text while retaining horizontal text')
check(text[0].kind === 'text' && text[0].text?.content === 'Editable PDF text', 'text remains native editable')
check(text[0].text?.fontSize === 32, 'font size follows page zoom')
check(Math.abs((text[0].text?.x ?? -1) - 24) < .01, 'text X placement')
check(text[0].visible === false, 'visual-reference appearance preserved')
check(text[0].metadata?.pageNumber === 2, 'page provenance retained')
check(text[0].metadata?.sourceObjectKey === 'pdf:p2:text:0', 'text provenance key is page-scoped')
check(text[0].metadata?.sourceTextIndex === 0 && text[0].metadata?.sourceText === 'Editable PDF text',
  'PDF text keeps its source item index and original value')
check(JSON.stringify(text[0].metadata?.sourceTextTransform) === JSON.stringify([16, 0, 0, 16, 12, 44]),
  'PDF text keeps its original transform')

// Annotation types the editor cannot recover are reported to the user.
check(pdfUnsupportedAnnotationTypes.has('Watermark') && pdfUnsupportedAnnotationTypes.has('PrinterMark'),
  'watermarks and printer marks are known unsupported annotation types')
check(pdfUnsupportedAnnotationWarning(new Map()) === null,
  'no warning when every annotation was recovered')
check(pdfUnsupportedAnnotationWarning(new Map([['Link', 3]])) === null,
  'recovered annotation types do not trigger a warning')
const unsupportedWarning = pdfUnsupportedAnnotationWarning(new Map([
  ['Watermark', 2], ['PrinterMark', 1], ['Link', 5],
]))
check(unsupportedWarning !== null && unsupportedWarning.includes('watermarks (2)'),
  'the warning names the unsupported annotations and their count')
check(unsupportedWarning !== null && unsupportedWarning.includes('printer marks (1)'),
  'the warning lists print-only annotations')
check(unsupportedWarning !== null && !unsupportedWarning.includes('Link'),
  'recovered annotations stay out of the warning')

// A rich-text value keeps its words, line breaks and entities.
check(pdfRichTextPlainText('<body><p>Hello <b>rich</b> text</p></body>') === 'Hello rich text',
  'rich-text markup is reduced to plain text')
check(pdfRichTextPlainText('one<br/>two') === 'one\ntwo', 'rich-text line breaks survive')
const amp = String.fromCharCode(38)
check(pdfRichTextPlainText(`a ${amp}amp; b ${amp}lt;c${amp}gt;`) === 'a & b <c>',
  'rich-text entities are decoded')
check(pdfRichTextPlainText('&#65;&#x42;') === 'AB', 'rich-text numeric entities are decoded')
check(pdfRichTextPlainText('') === '', 'an empty rich-text value stays empty')

const ops: PdfOps = {
  save: 10, restore: 11, transform: 12,
  setLineWidth: 2, setFillRGBColor: 59, setStrokeRGBColor: 58,
  setFillGray: 57, setStrokeGray: 56, setFillCMYKColor: 61,
  setStrokeCMYKColor: 60, constructPath: 91, clip: 29, eoClip: 30,
  setGState: 9, beginGroup: 76, endGroup: 77,
  paintImageXObject: 85, paintInlineImageXObject: 86,
  paintImageXObjectRepeat: 88, paintInlineImageXObjectGroup: 87,
  paintFormXObjectBegin: 74, paintFormXObjectEnd: 75,
  beginAnnotation: 80, endAnnotation: 81,
}
const rect = new Float32Array([
  0, 0, 0, 1, 200, 0, 1, 200, 120, 1, 0, 120, 4,
])
const vector = pdfEditableVectors({
  fnArray: [59, 91], argsArray: [[1, 0, 0], [22, [rect], [0, 0, 200, 120]]],
}, ops, viewport, 400, 240, 1)
check(vector.length === 1, 'filled PDF rectangle becomes editable vector')
const shape = vector[0].shape
check(shape?.shape === 'path' && shape.pathClosed && shape.pathAnchors?.length === 4, 'closed native Bezier path')
check(shape?.fill === '#ff0000' && shape?.stroke === null, 'PDF RGB fill preserved')
check(shape?.pathAnchors?.[0].x === 0 && shape.pathAnchors[0].y === 240, 'PDF coordinates mapped from bottom-left')
check(shape?.pathAnchors?.[2].x === 400 && shape.pathAnchors[2].y === 0, 'vector scaled to page pixels')
check(vector[0].visible === false, 'original raster remains visual authority')
check(vector[0].metadata?.sourceObjectKey === 'pdf:p1:vector:1', 'vector provenance key is page-scoped')
check(vector[0].metadata?.sourceOperatorIndex === 1 && vector[0].metadata?.sourcePaintOperator === 22,
  'PDF path keeps its operator location and original paint opcode')

// Image XObjects and inline images become hidden smart-object placements. The
// pixel payload stays in PDF.js, so these tests only cover placement geometry.
const imagePlacement = pdfEditableImages({
  fnArray: [12, 85],
  argsArray: [[1, 0, 0, 1, 10, 20], ['img_p1_1', 4, 3]],
}, ops, viewport, 400, 240)
check(imagePlacement.length === 1, 'image XObject becomes a smart-object placement')
check(imagePlacement[0].objId === 'img_p1_1', 'image object id is retained for PDF.js pixel lookup')
check(Math.abs(imagePlacement[0].quad[0].x - 20) < .01 &&
  Math.abs(imagePlacement[0].quad[0].y - 198) < .01, 'image top-left maps through the viewport')
check(Math.abs(imagePlacement[0].quad[2].x - 22) < .01 &&
  Math.abs(imagePlacement[0].quad[2].y - 200) < .01, 'image bottom-right maps through the viewport')
check(imagePlacement[0].fillAlpha === 1 && imagePlacement[0].approximate === false,
  'plain image placement is exact')
check(Math.abs(imagePlacement[0].matrix[4] - 20) < .01 &&
  Math.abs(imagePlacement[0].matrix[5] - 200) < .01, 'image matrix is in rendered page pixels')

const inlineImage = pdfEditableImages({
  fnArray: [86],
  argsArray: [[{ width: 4, height: 3, kind: 2, data: new Uint8Array(36) }]],
}, ops, viewport, 400, 240)
check(inlineImage.length === 1 && inlineImage[0].inlineImage,
  'inline image payload is retained for direct decoding')

const fadedImage = pdfEditableImages({
  fnArray: [9, 85],
  argsArray: [[[['ca', 0.4]]], ['img', 4, 3]],
}, ops, viewport, 400, 240)
check(fadedImage.length === 1 && fadedImage[0].fillAlpha === 0.4,
  'image fill alpha is carried onto the smart-object layer')
check(fadedImage[0].approximate === false, 'fill alpha alone does not make placement approximate')

const clippedImage = pdfEditableImages({
  fnArray: [29, 85],
  argsArray: [[], ['img', 4, 3]],
}, ops, viewport, 400, 240)
check(clippedImage.length === 1 && clippedImage[0].approximate,
  'clipped image placement is marked approximate')

const formImage = pdfEditableImages({
  fnArray: [74, 85, 75],
  argsArray: [[[2, 0, 0, 2, 0, 0], null], ['img', 4, 3], []],
}, ops, viewport, 400, 240)
check(formImage.length === 1 &&
  Math.abs(formImage[0].quad[0].x) < .01 &&
  Math.abs(formImage[0].quad[0].y - 236) < .01,
  'image placements inherit the form XObject matrix')

const repeatedImage = pdfEditableImages({
  fnArray: [88],
  argsArray: [['img', 2, 2, [0, 0, 10, 10]]],
}, ops, viewport, 400, 240)
check(repeatedImage.length === 2 && repeatedImage[0].repeatIndex === 0 &&
  repeatedImage[1].repeatIndex === 1, 'repeated image tiles become separate placements')

const groupImage = pdfEditableImages({
  fnArray: [87],
  argsArray: [[{ width: 4, height: 3, kind: 2, data: new Uint8Array(36) },
    [{ transform: [1, 0, 0, 1, 0, 0], x: 0, y: 0, w: 4, h: 3 }]]],
}, ops, viewport, 400, 240)
check(groupImage.length === 1 && groupImage[0].sourceRect === undefined,
  'full-image inline groups are recovered without a crop')

const croppedGroupImage = pdfEditableImages({
  fnArray: [87],
  argsArray: [[{ width: 4, height: 3, kind: 2, data: new Uint8Array(36) },
    [{ transform: [1, 0, 0, 1, 0, 0], x: 1, y: 0, w: 2, h: 3 }]]],
}, ops, viewport, 400, 240)
check(croppedGroupImage.length === 1 &&
  croppedGroupImage[0].sourceRect?.x === 1 &&
  croppedGroupImage[0].sourceRect?.y === 0 &&
  croppedGroupImage[0].sourceRect?.width === 2 &&
  croppedGroupImage[0].sourceRect?.height === 3,
  'packed inline image tiles carry their atlas crop rectangle')

const outOfBoundsGroupImage = pdfEditableImages({
  fnArray: [87],
  argsArray: [[{ width: 4, height: 3, kind: 2, data: new Uint8Array(36) },
    [{ transform: [1, 0, 0, 1, 0, 0], x: 3, y: 0, w: 2, h: 3 }]]],
}, ops, viewport, 400, 240)
check(outOfBoundsGroupImage.length === 0,
  'inline image tiles outside the atlas are rejected')

const fractionalGroupImage = pdfEditableImages({
  fnArray: [87],
  argsArray: [[{ width: 4, height: 3, kind: 2, data: new Uint8Array(36) },
    [{ transform: [1, 0, 0, 1, 0, 0], x: 0.5, y: 0, w: 2, h: 3 }]]],
}, ops, viewport, 400, 240)
check(fractionalGroupImage.length === 0,
  'malformed inline image crop rectangles are rejected')

const maskImage = pdfEditableImages({
  fnArray: [83, 84, 89],
  argsArray: [[{ data: 'mask', width: 4, height: 3 }], [], []],
}, ops, viewport, 400, 240)
check(maskImage.length === 0, 'stencil image masks are not recovered as pictures')

const annotationImage = pdfEditableImages({
  fnArray: [80, 85, 81],
  argsArray: [[], ['img', 4, 3], []],
}, ops, viewport, 400, 240)
check(annotationImage.length === 0,
  'annotation appearance images stay with the dedicated annotation recovery')

// PDF.js packed image payloads must decode without a DOM so smart-object
// sources carry the same pixels PDF.js painted.
const rgbPixels = pdfImagePixels({
  width: 2, height: 1, kind: 2,
  data: new Uint8Array([1, 2, 3, 4, 5, 6]),
})
check(rgbPixels?.rgba.length === 8 && rgbPixels.rgba[0] === 1 &&
  rgbPixels.rgba[1] === 2 && rgbPixels.rgba[2] === 3 && rgbPixels.rgba[3] === 255,
  'packed RGB image data expands to opaque RGBA')
check(rgbPixels?.rgba[4] === 4 && rgbPixels?.rgba[5] === 5 && rgbPixels?.rgba[6] === 6,
  'second RGB pixel keeps its channels')

const rgbaPixels = pdfImagePixels({
  width: 1, height: 1, kind: 3,
  data: new Uint8ClampedArray([10, 20, 30, 40]),
})
check(rgbaPixels?.rgba[0] === 10 && rgbaPixels.rgba[1] === 20 &&
  rgbaPixels.rgba[2] === 30 && rgbaPixels.rgba[3] === 40,
  'packed RGBA image data preserves alpha')

const monoPixels = pdfImagePixels({
  width: 9, height: 2, kind: 1,
  data: new Uint8Array([0xaa, 0x80, 0x55, 0x00]),
})
check(monoPixels?.rgba[0] === 255 && monoPixels.rgba[4] === 0 &&
  monoPixels.rgba[8] === 255, '1-bit image rows decode to black and white RGBA')
check(monoPixels?.rgba[9 * 4] === 0 && monoPixels.rgba[10 * 4] === 255,
  '1-bit row padding is skipped correctly')

check(pdfImagePixelSize({ width: 0, height: 1 }) === null,
  'zero-width PDF.js images are rejected')
check(pdfImagePixels({ width: 2, height: 2, kind: 2, data: new Uint8Array(3) }) === null,
  'truncated packed RGB image data is rejected')
check(pdfImagePixels({ width: 1, height: 1, kind: 99, data: new Uint8Array(4) }) === null,
  'unsupported PDF.js image kinds are rejected')

// Packed PDF.js RGB channels must remain byte-valued even when a channel is 1.
const nearBlack = pdfEditableVectors({
  fnArray: [59, 91],
  argsArray: [[new Uint8Array([1, 2, 3])], [22, [rect], [0, 0, 200, 120]]],
}, ops, viewport, 400, 240, 1)
check(nearBlack[0]?.shape?.fill === '#010203',
  'packed Uint8 PDF colors must not promote low byte channels to white')
const clampedNearBlack = pdfEditableVectors({
  fnArray: [59, 91],
  argsArray: [[new Uint8ClampedArray([1, 2, 3])], [22, [rect], [0, 0, 200, 120]]],
}, ops, viewport, 400, 240, 1)
check(clampedNearBlack[0]?.shape?.fill === '#010203',
  'clamped packed PDF colors must retain low byte channels')
const normalizedRgb = pdfEditableVectors({
  fnArray: [59, 91],
  argsArray: [[1, 0.5, 0], [22, [rect], [0, 0, 200, 120]]],
}, ops, viewport, 400, 240, 1)
check(normalizedRgb[0]?.shape?.fill === '#ff8000',
  'normalized float PDF colors must remain normalized')


// Unsupported paint must remain in the authoritative raster reference.
const invalidFill = pdfEditableVectors({
  fnArray: [59, 91],
  argsArray: [[Number.NaN, 0, 0], [22, [rect], [0, 0, 200, 120]]],
}, ops, viewport, 400, 240, 1)
check(invalidFill.length === 0, 'invalid PDF fill color must not become an editable shape')
const invalidStroke = pdfEditableVectors({
  fnArray: [58, 91],
  argsArray: [[Number.NaN, 0, 0], [20, [rect], [0, 0, 200, 120]]],
}, ops, viewport, 400, 240, 1)
check(invalidStroke.length === 0, 'invalid PDF stroke color must not become an editable shape')

// Malformed PDF graphics states must never become misleading native shapes.
for (const malformed of [null, '1', Number.NaN, Infinity]) {
  const badColor = pdfEditableVectors({
    fnArray: [59, 91],
    argsArray: [[malformed, 0, 0], [22, [rect], [0, 0, 200, 120]]],
  }, ops, viewport, 400, 240, 1)
  check(badColor.length === 0, 'invalid channel must stay in the visual reference')
}
const badLineWidth = pdfEditableVectors({
  fnArray: [2, 91],
  argsArray: [[Infinity], [20, [rect], [0, 0, 200, 120]]],
}, ops, viewport, 400, 240, 1)
check(badLineWidth.length === 0, 'invalid PDF line width must not become a shape')
const overflowTransform = pdfEditableVectors({
  fnArray: [12, 91],
  argsArray: [[1e308, 0, 0, 1e308, 0, 0], [22, [rect], [0, 0, 200, 120]]],
}, ops, viewport, 400, 240, 1)
check(overflowTransform.length === 0, 'overflowing PDF transforms must not become shapes')
const inheritedPaint = pdfEditableVectors({
  fnArray: [10, 59, 11, 91],
  argsArray: [[], [1, 0, 0], [], [22, [rect], [0, 0, 200, 120]]],
}, ops, viewport, 400, 240, 1)
check(inheritedPaint[0]?.shape?.fill === '#000000', 'PDF save/restore must restore paint state')

// The native path model must not silently fill unclosed PDF contours.
const unclosed = new Float32Array([0, 0, 0, 1, 20, 0, 1, 20, 20])
const openFill = pdfEditableVectors({
  fnArray: [91], argsArray: [[22, [unclosed], [0, 0, 20, 20]]],
}, ops, viewport, 400, 240, 1)
check(openFill.length === 0, 'filled open PDF contours must stay in raster reference')
const openStroke = pdfEditableVectors({
  fnArray: [91], argsArray: [[20, [unclosed], [0, 0, 20, 20]]],
}, ops, viewport, 400, 240, 1)
check(openStroke.length === 1 && openStroke[0].shape?.pathClosed === false,
  'an open stroked PDF contour must remain editable')
const unmatchedRestore = pdfEditableVectors({
  fnArray: [11, 91], argsArray: [[], [22, [rect], [0, 0, 200, 120]]],
}, ops, viewport, 400, 240, 1)
check(unmatchedRestore.length === 0, 'unbalanced PDF graphics restore must not create shapes')
const unknownGroup = pdfEditableVectors({
  fnArray: [77, 91], argsArray: [[], [22, [rect], [0, 0, 200, 120]]],
}, ops, viewport, 400, 240, 1)
check(unknownGroup.length === 0, 'unbalanced transparency group must not create shapes')

// Control points outside the path endpoints must expand its editable bounds.
const longHandles = new Float32Array([
  0, 10, 10, 2, 100, 10, 120, 10, 20, 20, 1, 30, 30, 4,
])
const handledShape = pdfEditableVectors({
  fnArray: [91],
  argsArray: [[22, [longHandles], [10, 10, 120, 20]]],
}, ops, viewport, 400, 240, 1)
check(handledShape.length === 1 && (handledShape[0].shape?.w ?? 0) > 200,
  'PDF Bezier handles outside endpoints must contribute to shape bounds')

const complex = pdfEditableVectors({
  fnArray: [29, 91], argsArray: [[], [22, [rect], [0, 0, 200, 120]]],
}, ops, viewport, 400, 240, 1)
check(complex.length === 0, 'clipped paths not misrepresented as unmasked vectors')
const multiple = pdfEditableVectors({
  fnArray: [91], argsArray: [[22, [new Float32Array([
    0, 0, 0, 1, 10, 10, 0, 20, 20, 1, 30, 30,
  ])], [0, 0, 30, 30]]],
}, ops, viewport, 400, 240, 1)
check(multiple.length === 0, 'compound paths cannot become a mismatched single shape')
// Standard stamp names are recovered by normalising away punctuation/case.
check(pdfStandardStampName('Approved') === 'Approved', 'exact stamp name')
check(pdfStandardStampName('approved') === 'Approved', 'case-insensitive match')
check(pdfStandardStampName('top secret') === 'TopSecret', 'spaces are stripped')
check(pdfStandardStampName('for-comment') === 'ForComment', 'dashes are stripped')
check(pdfStandardStampName('') === undefined, 'an empty value has no stamp')
check(pdfStandardStampName('!!!') === undefined, 'a punctuation-only value has no stamp')
check(pdfStandardStampName('banana') === undefined, 'an unknown label has no stamp')

console.log('PDF native text and vector conversions: OK')
// Recovered-image size caps bound the raster a PDF export may rebuild.
check(MAX_PDF_RECOVERED_IMAGE_EDGE === 8192, 'recovered image edge cap')
check(MAX_PDF_RECOVERED_IMAGE_PIXELS === 16_000_000, 'recovered image pixel cap')
check(MAX_PDF_RECOVERED_IMAGE_PIXELS < MAX_PDF_RECOVERED_IMAGE_EDGE * MAX_PDF_RECOVERED_IMAGE_EDGE, 'the pixel cap is tighter than the edge cap squared')
check(MAX_PDF_RECOVERED_IMAGE_EDGE > 0 && MAX_PDF_RECOVERED_IMAGE_PIXELS > 0, 'caps are positive')

// Widget border info clamps the width, filters the dash array and keeps a 90-degree rotation.
check(pdfWidgetBorderInfo({ borderStyle: { width: 2, style: 'solid' }, borderColor: null, backgroundColor: null, rotation: 0 } as never)?.width === 2, 'a widget width is kept')
check(pdfWidgetBorderInfo({ borderStyle: { width: 99, style: 'solid' }, borderColor: null, backgroundColor: null, rotation: 0 } as never)?.width === 8, 'an over-wide width clamps to 8')
check(pdfWidgetBorderInfo({ borderColor: null, backgroundColor: null, rotation: 0 } as never) === undefined, 'a widget with no border info yields undefined')
check(JSON.stringify(pdfWidgetBorderInfo({ borderStyle: { width: 1, style: 'dashed', dashArray: [3, 2, -1, 'x' as never] }, borderColor: null, backgroundColor: null, rotation: 0 } as never)?.dashArray) === '[3,2]', 'the dash array keeps only non-negative numbers')
check(pdfWidgetBorderInfo({ borderStyle: { width: 1, style: 'solid' }, borderColor: null, backgroundColor: null, rotation: 90 } as never)?.rotation === 90, 'a 90-degree rotation is kept')

console.log('PDF native widget border info: OK')




const textWidgets = pdfEditableTextWidgets([
  { subtype: 'Widget', fieldType: 'Tx', fieldName: 'Customer', fieldValue: 'Alice',
    defaultFieldValue: 'Alicia', doNotScroll: true,
    fieldFlags: 0x100000 | 0x400000 | 0x800000,
    actions: new Map([
      ['Calculate', ['AFNumber_Keystroke("Amount");']],
      ['Format', ['AFNumber_Format(2, 0, 0, 0, "", false);']],
    ]),
    rect: [10, 20, 210, 50], id: 'field-a' },
  { subtype: 'Widget', fieldType: 'Tx', fieldName: 'Secret', fieldValue: 'hidden',
    rect: [10, 20, 210, 50], password: true },
  { subtype: 'Widget', fieldType: 'Btn', fieldValue: 'on', rect: [10, 20, 210, 50] },
  { subtype: 'Widget', fieldType: 'Tx', fieldName: 'Blank', fieldValue: '',
    required: true, maxLen: 12, textAlignment: 1, comb: true,
    alternativeText: 'Your full name', fieldFlags: 6,
    rect: [10, 60, 210, 90], id: 'field-b' },
], [1, 0, 0, -1, 0, 240], 400, 240, 1)
check(textWidgets.length === 3, 'supported visible text widgets become editable, including blank ones and password fields')
check(textWidgets[0].visible === false && textWidgets[0].text?.content === 'Alice',
  'PDF widget value is preserved without changing its visual reference')
check(textWidgets[0].metadata?.sourceDefaultValue === 'Alicia' &&
  textWidgets[0].metadata?.sourceDoNotScroll === true &&
  textWidgets[0].metadata?.sourceFieldFlags === (0x100000 | 0x400000 | 0x800000),
  'text default value and editing flags survive recovery')
check(textWidgets[0].metadata?.sourceObjectKey === 'pdf:p1:widget:0',
  'PDF widget source index and page must remain traceable')
const recoveredActions = textWidgets[0].metadata?.sourceFieldActions as
  Array<{ event: string; scripts: string[] }> | undefined
check(recoveredActions?.length === 2 &&
  recoveredActions[0].event === 'C' &&
  recoveredActions[0].scripts[0] === 'AFNumber_Keystroke("Amount");' &&
  recoveredActions[1].event === 'F',
  'field JavaScript actions are recovered with their PDF `/AA` keys')
check(pdfFieldActions({
  actions: new Map([
    ['Keystroke', ['keystroke();']],
    ['Focus', ['focus();']],
    ['PageOpen', ['page();']],
    ['Action', ['action();']],
  ]),
}).length === 2, 'only field-level action events are recovered')
check(textWidgets[1].text?.content === 'hidden' &&
  textWidgets[1].metadata?.sourcePassword === true,
  'a password field is recovered and keeps the password flag')
check(textWidgets[2].text?.content === '' &&
  textWidgets[2].metadata?.sourceRequired === true &&
  textWidgets[2].metadata?.sourceMaxLength === 12 &&
  textWidgets[2].metadata?.sourceTextAlignment === 1 &&
  textWidgets[2].metadata?.sourceComb === true &&
  textWidgets[2].metadata?.sourceTooltip === 'Your full name' &&
  textWidgets[2].metadata?.sourceFieldFlags === 6,
  'blank widgets keep required, max-length, alignment, comb and tooltip flags')

const signatureWidgets = pdfEditableSignatureWidgets([
  { subtype: 'Widget', fieldType: 'Sig', fieldName: 'Approval',
    alternativeText: 'Sign here', required: true, fieldFlags: 2,
    rect: [10, 20, 210, 80], id: 'sig-1' },
  { subtype: 'Widget', fieldType: 'Sig', fieldName: 'Signed',
    rect: [10, 90, 210, 150], id: 'sig-2' },
  { subtype: 'Widget', fieldType: 'Sig', fieldName: 'Hidden',
    rect: [10, 20, 210, 80], hidden: true },
], [1, 0, 0, -1, 0, 240], 400, 240, 4, new Set(['Signed']))
check(signatureWidgets.length === 3,
  'unsigned, signed and hidden signature widgets recover')
check(signatureWidgets[2].metadata?.sourceHidden === true,
  'a hidden signature widget is marked as hidden')
check(signatureWidgets[0].visible === false &&
  signatureWidgets[0].metadata?.editableObject === 'formSignature',
  'signature placeholder stays hidden and retains its editable-object type')
check(signatureWidgets[0].metadata?.sourceFieldName === 'Approval' &&
  signatureWidgets[0].metadata?.sourceRequired === true &&
  signatureWidgets[0].metadata?.sourceTooltip === 'Sign here' &&
  signatureWidgets[0].metadata?.sourceFieldFlags === 2 &&
  signatureWidgets[0].metadata?.sourceObjectKey === 'pdf:p4:widget:0',
  'signature field name, flags, tooltip and provenance are preserved')
check(signatureWidgets[0].metadata?.sourceSignedSignature === false &&
  signatureWidgets[1].metadata?.sourceSignedSignature === true,
  'a signed signature field is marked as signed')
check(signatureWidgets[0].name.includes('Signature: Approval') &&
  signatureWidgets[1].name.includes('Signature (signed): Signed'),
  'the name of a signed signature says that it is signed')
check(JSON.stringify(signatureWidgets[0].metadata?.sourceWidgetRect) ===
  JSON.stringify([10, 160, 200, 60]),
  'signature widget rectangle is mapped to document pixels')
const nestedSigned = pdfEditableSignatureWidgets([
  { subtype: 'Widget', fieldType: 'Sig', fieldName: 'Approval.Signature',
    rect: [10, 20, 210, 80] },
], [1, 0, 0, -1, 0, 240], 400, 240, 4, new Set(['Signature']))
check(nestedSigned.length === 1 &&
  nestedSigned[0].metadata?.sourceSignedSignature === true,
  'nested signed fields match the signature partial name')

const choiceWidgets = pdfEditableButtonWidgets([
  { subtype: 'Widget', fieldType: 'Btn', checkBox: true, fieldValue: 'Yes',
    fieldName: 'Subscribe', required: true, alternativeText: 'Accept terms',
    defaultFieldValue: 'Off', fieldFlags: 6, rect: [10, 10, 30, 30], id: 'cb-1' },
  { subtype: 'Widget', fieldType: 'Btn', radioButton: true, fieldValue: 'Off',
    fieldName: 'Preference', buttonValue: 'Pro', defaultFieldValue: 'Pro',
    rect: [40, 10, 60, 30], id: 'rb-1' },
  { subtype: 'Widget', fieldType: 'Btn', fieldValue: 'Push',
    rect: [70, 10, 90, 30] },
  { subtype: 'Widget', fieldType: 'Btn', checkBox: true, fieldValue: 'Yes',
    rect: [10, 10, 30, 30], hidden: true },
], [1, 0, 0, -1, 0, 240], 400, 240, 3)
check(choiceWidgets.length === 3, 'checkbox/radio widgets recover; push buttons do not')
check(choiceWidgets[2].metadata?.sourceHidden === true,
  'a hidden checkbox is marked as hidden')
check(choiceWidgets[0].shape?.shape === 'rect' && choiceWidgets[1].shape?.shape === 'ellipse',
  'button widget geometry matches checkbox and radio categories')
check(choiceWidgets[0].metadata?.checked === true && choiceWidgets[1].metadata?.checked === false,
  'PDF choice field values and checked states remain available')
check(choiceWidgets[0].metadata?.defaultChecked === false &&
  choiceWidgets[1].metadata?.defaultChecked === true,
  'button default states remain separate from current checked states')
check(choiceWidgets[0].metadata?.sourceDefaultValue === 'Off' &&
  choiceWidgets[1].metadata?.sourceDefaultValue === 'Pro',
  'button default values survive recovery')
check(choiceWidgets[0].metadata?.sourceRequired === true &&
  choiceWidgets[0].metadata?.sourceTooltip === 'Accept terms' &&
  choiceWidgets[0].metadata?.sourceFieldFlags === 6,
  'button required, tooltip and field flags survive recovery')
check(choiceWidgets[0].metadata?.sourceObjectKey === 'pdf:p3:widget:0',
  'PDF choice widget source identity is preserved')

const choiceFields = pdfEditableChoiceWidgets([
  { subtype: 'Widget', fieldType: 'Ch', fieldName: 'Plan', combo: true,
    fieldValue: ['pro'], defaultFieldValue: ['basic'], readOnly: true, required: true,
    alternativeText: 'Choose a plan', fieldFlags: 2, id: 'ch-1',
    options: [
      { exportValue: 'basic', displayValue: 'Basic' },
      { exportValue: 'pro', displayValue: 'Pro' },
    ],
    backgroundColor: [255, 255, 255], borderColor: [51, 51, 51],
    borderStyle: { width: 1 }, rect: [10, 10, 110, 40] },
  { subtype: 'Widget', fieldType: 'Ch', fieldName: 'Tags', combo: false,
    multiSelect: true, fieldValue: ['a', 'c'], defaultFieldValue: ['b'], id: 'ch-2',
    options: [
      { exportValue: 'a', displayValue: 'Alpha' },
      { exportValue: 'b', displayValue: 'Beta' },
      { exportValue: 'c', displayValue: 'Gamma' },
    ],
    rect: [10, 50, 110, 100] },
  { subtype: 'Widget', fieldType: 'Ch', fieldName: 'Hidden', combo: true,
    fieldValue: ['x'], hidden: true, rect: [10, 110, 110, 130] },
  { subtype: 'Widget', fieldType: 'Ch', fieldName: 'Empty', combo: true,
    fieldValue: [], id: 'ch-4', rect: [10, 140, 110, 160] },
], [1, 0, 0, -1, 0, 240], 400, 240, 5)
check(choiceFields.length === 4, 'choice widgets recover, hidden ones as well')
check(choiceFields[2].metadata?.sourceHidden === true,
  'a hidden choice widget is marked as hidden')
check(choiceFields[0].kind === 'text' && choiceFields[0].text?.content === 'Pro',
  'dropdown displays its selected option display value')
check(choiceFields[0].metadata?.sourceChoiceCombo === true &&
  choiceFields[0].metadata?.sourceChoiceEditable === false &&
  choiceFields[0].metadata?.readOnlyField === true &&
  choiceFields[0].metadata?.sourceRequired === true &&
  choiceFields[0].metadata?.sourceTooltip === 'Choose a plan' &&
  choiceFields[0].metadata?.sourceFieldFlags === 2,
  'choice flags survive recovery')
check(JSON.stringify(choiceFields[0].metadata?.sourceDefaultValue) === JSON.stringify(['basic']) &&
  JSON.stringify(choiceFields[1].metadata?.sourceDefaultValue) === JSON.stringify(['b']),
  'choice default values survive recovery')
const recoveredOptions = choiceFields[0].metadata?.sourceChoiceOptions as
  Array<{ value: string; display: string }>
check(recoveredOptions.length === 2 && recoveredOptions[1].value === 'pro' &&
  recoveredOptions[1].display === 'Pro', 'choice export and display values survive recovery')
check(Array.isArray(choiceFields[0].metadata?.sourceBackgroundColor) &&
  (choiceFields[0].metadata?.sourceBackgroundColor as number[])[0] === 255,
  'widget background color survives recovery')
check(choiceFields[1].text?.content === 'Alpha\nGamma' &&
  choiceFields[1].metadata?.sourceChoiceMultiSelect === true,
  'list box shows every selected display value and keeps multi-select')
check(choiceFields[3].text?.content === ' ' &&
  Array.isArray(choiceFields[3].metadata?.sourceFieldValue) &&
  (choiceFields[3].metadata?.sourceFieldValue as string[]).length === 0,
  'empty choice widget keeps a blank editable placeholder')

const linkLayers = pdfEditableLinkAnnotations([
  { subtype: 'Link', url: 'https://example.com/docs', id: 'link-1',
    rect: [10, 10, 110, 40] },
  { subtype: 'Link', unsafeUrl: 'mailto:studio@example.com', id: 'link-2',
    rect: [10, 50, 110, 60] },
  { subtype: 'Link', url: 'javascript:alert(1)', id: 'link-3',
    rect: [10, 70, 110, 80] },
  { subtype: 'Link', url: 'https://hidden.example.com', hidden: true,
    rect: [10, 90, 110, 100] },
  { subtype: 'Widget', fieldType: 'Tx', fieldName: 'Not a link',
    rect: [10, 110, 110, 120] },
  { subtype: 'Widget', fieldType: 'Btn', pushButton: true,
    fieldName: 'Submit', url: 'https://example.com/submit',
    rect: [10, 130, 110, 150] },
  { subtype: 'Widget', fieldType: 'Btn', pushButton: true,
    fieldName: 'Unsafe', url: 'javascript:alert(1)',
    rect: [10, 160, 110, 180] },
], [1, 0, 0, -1, 0, 240], 400, 240, 6)
check(linkLayers.length === 2,
  'safe external links recover; script and hidden links and push buttons do not')
check(linkLayers[0].kind === 'shape' && linkLayers[0].visible === true &&
  linkLayers[0].shape?.fillOpacity === 0 && linkLayers[0].shape?.strokeOpacity === 0,
  'link layers are transparent so the page appearance is unchanged')
check(linkLayers[0].metadata?.editableObject === 'link' &&
  linkLayers[0].metadata?.sourceUrl === 'https://example.com/docs',
  'link URL and source identity survive recovery')
const linkRect = linkLayers[0].metadata?.sourceWidgetRect as number[]
check(linkRect.length === 4 && linkRect[2] === 100 && linkRect[3] === 30,
  'link rectangle is retained in document space')
check(linkLayers[1].metadata?.sourceUrl === 'mailto:studio@example.com',
  'mailto links are retained')
check(safePdfLinkUrl('file:///etc/passwd') === null &&
  safePdfLinkUrl('data:text/html,hi') === null &&
  safePdfLinkUrl('https://example.com') === 'https://example.com',
  'only ordinary web and contact URI schemes are re-emitted')

const samePageDest = [{ num: 4, gen: 0 }, { name: 'XYZ' }, 20, 80, 1.25]
const internalLinkLayers = pdfEditableLinkAnnotations([
  { subtype: 'Link', dest: samePageDest, rect: [10, 10, 110, 40], id: 'int-1' },
  { subtype: 'Link', dest: [{ num: 5, gen: 0 }, { name: 'Fit' }],
    rect: [10, 50, 110, 80], id: 'int-2' },
  { subtype: 'Link', dest: 'intro', rect: [10, 90, 110, 120], id: 'int-3' },
  { subtype: 'Link', dest: 'missing', rect: [10, 130, 110, 160], id: 'int-4' },
  { subtype: 'Link', dest: [0, { name: 'Fit' }], rect: [10, 170, 110, 200], id: 'int-5' },
  { subtype: 'Link', dest: [{ num: 4, gen: 0 }, { name: 'Bogus' }],
    rect: [10, 210, 110, 230], id: 'int-6' },
  { subtype: 'Link', dest: [{ num: 4, gen: 0 }, { name: 'FitR' }, 10, 20, 110, 120],
    rect: [210, 10, 310, 40], id: 'int-7' },
], [1, 0, 0, -1, 0, 240], 400, 240, 6, {
  pageRef: { num: 4, gen: 0 }, pageIndex: 0,
  pageScale: 2, pageOriginX: 10, pageOriginY: 20, pageRotation: 0,
  namedDestinations: new Map([['intro', samePageDest]]),
})
check(internalLinkLayers.length === 4,
  'same-page explicit, named and page-index destinations recover; cross-page and invalid do not')
const explicitDest = internalLinkLayers[0].metadata?.sourceDest as
  { type: string; args: Array<number | null> }
check(explicitDest.type === 'XYZ' && explicitDest.args[0] === 20 &&
  explicitDest.args[1] === 80 && explicitDest.args[2] === 1.25,
  'explicit internal destination view survives recovery')
check(internalLinkLayers[0].metadata?.sourcePageScale === 2 &&
  internalLinkLayers[0].metadata?.sourcePageOriginX === 10 &&
  internalLinkLayers[0].metadata?.sourcePageOriginY === 20,
  'source raster scale and view-box origin are retained for destination scaling')
const namedDest = internalLinkLayers[1].metadata?.sourceDest as { type: string }
check(namedDest.type === 'XYZ', 'named destinations resolve through the catalog')
const indexedDest = internalLinkLayers[2].metadata?.sourceDest as { type: string }
check(indexedDest.type === 'Fit', 'page-index destinations resolve against the current page')
const rectDest = internalLinkLayers[3].metadata?.sourceDest as
  { type: string; args: Array<number | null> }
check(rectDest.type === 'FitR' && rectDest.args.join(',') === '10,20,110,120',
  'rectangle destinations keep all four view coordinates')
const rotatedLinkLayers = pdfEditableLinkAnnotations([
  { subtype: 'Link', dest: samePageDest, rect: [10, 10, 110, 40], id: 'int-rotated' },
], [1, 0, 0, -1, 0, 240], 400, 240, 6, {
  pageRef: { num: 4, gen: 0 }, pageIndex: 0,
  pageScale: 2, pageRotation: 90,
  namedDestinations: new Map([['intro', samePageDest]]),
})
check(rotatedLinkLayers.length === 0,
  'rotated pages keep internal destinations in the original PDF reference')

// A destination that points at another imported page is recovered as well: the
// coordinates live in the default user space of the target page.
const crossPageDest = [{ num: 9, gen: 0 }, { name: 'XYZ' }, 30, 40, 0]
const crossPageLinkLayers = pdfEditableLinkAnnotations([
  { subtype: 'Link', dest: crossPageDest, rect: [10, 10, 110, 40], id: 'cross-1' },
  { subtype: 'Link', dest: [{ num: 11, gen: 0 }, { name: 'Fit' }],
    rect: [10, 50, 110, 80], id: 'cross-2' },
], [1, 0, 0, -1, 0, 240], 400, 240, 6, {
  pageRef: { num: 4, gen: 0 }, pageIndex: 0,
  pageScale: 2, pageOriginX: 10, pageOriginY: 20, pageRotation: 0,
  pages: [
    { refKey: '4:0', pageNumber: 1, scale: 2, originX: 10, originY: 20, rotation: 0 },
    { refKey: '9:0', pageNumber: 7, scale: 3, originX: 5, originY: 6, rotation: 0 },
    { refKey: '11:0', pageNumber: 9, scale: 3, originX: 5, originY: 6, rotation: 90 },
  ],
})
check(crossPageLinkLayers.length === 1,
  'a destination on another imported page recovers; a rotated target does not')
const crossDest = crossPageLinkLayers[0].metadata?.sourceDest as
  { type: string; args: Array<number | null>; targetPage: number }
check(crossDest.type === 'XYZ' && crossDest.targetPage === 7,
  'the destination keeps the page it points at')
check(crossPageLinkLayers[0].metadata?.sourcePageScale === 3 &&
  crossPageLinkLayers[0].metadata?.sourcePageOriginX === 5 &&
  crossPageLinkLayers[0].metadata?.sourcePageOriginY === 6,
  'the scale and the view-box origin of the target page are retained')

const highlightQuad = [10, 10, 110, 10, 10, 30, 110, 30]
const markupLayers = pdfEditableMarkupAnnotations([
  { subtype: 'Highlight', quadPoints: highlightQuad, color: [255, 255, 0],
    opacity: 0.5, contents: 'Important', title: 'Reviewer',
    modificationDate: 'D:20260301120000Z', creationDate: 'D:20260228120000Z',
    id: 'hl-1', rect: [10, 10, 110, 30] },
  { subtype: 'Underline', quadPoints: highlightQuad, color: [0, 0, 255],
    id: 'ul-1', rect: [10, 10, 110, 30] },
  { subtype: 'StrikeOut', quadPoints: highlightQuad, hidden: true,
    id: 'so-1', rect: [10, 10, 110, 30] },
  { subtype: 'Squiggly', quadPoints: [10, 40, 110, 40, 10], id: 'sq-1',
    rect: [10, 40, 110, 60] },
], [1, 0, 0, -1, 0, 240], 400, 240, 7)
check(markupLayers.length === 2,
  'visible text-markup annotations recover; hidden and malformed quads do not')
check(markupLayers[0].kind === 'shape' && markupLayers[0].shape?.fill === '#ffff00' &&
  markupLayers[0].shape?.fillOpacity === 50 &&
  markupLayers[0].blendMode === 'multiply' && markupLayers[0].visible === false,
  'highlights keep their color, opacity and multiply blend and start hidden')
check(markupLayers[0].shape?.x === 10 && markupLayers[0].shape?.y === 210 &&
  markupLayers[0].shape?.w === 100 && markupLayers[0].shape?.h === 20,
  'highlight quad becomes a document-space rectangle')
check(markupLayers[0].metadata?.sourceContents === 'Important' &&
  markupLayers[0].metadata?.sourceTitle === 'Reviewer' &&
  markupLayers[0].metadata?.sourceAnnotationSubtype === 'Highlight' &&
  markupLayers[0].metadata?.sourceModificationDate === 'D:20260301120000Z' &&
  markupLayers[0].metadata?.sourceCreationDate === 'D:20260228120000Z',
  'annotation comment, author and dates survive recovery')
check(Math.abs((markupLayers[1].shape?.h ?? 0) - 2.4) < 0.001 &&
  Math.abs((markupLayers[1].shape?.y ?? 0) - 227.6) < 0.001,
  'underline becomes a thin strip at the bottom of its quad')

const noteLayers = pdfEditableNoteAnnotations([
  { subtype: 'Text', name: 'Note', rect: [10, 10, 32, 32],
    color: [255, 255, 0], opacity: 0.6, contentsObj: { str: 'Check the crop' },
    titleObj: { str: 'Reviewer' },
    modificationDate: 'D:20260201120000Z', creationDate: 'D:20260131120000Z',
    id: 'note-1' },
  { subtype: 'Text', name: 'Note', rect: [10, 40, 32, 62], hidden: true,
    contents: 'Hidden', id: 'note-2' },
  { subtype: 'Text', name: 'NoIcon', rect: [10, 70, 210, 170],
    contents: 'Custom icon appearance', id: 'note-3' },
  { subtype: 'Widget', fieldType: 'Tx', rect: [10, 180, 60, 200],
    fieldName: 'Not a note', id: 'note-4' },
  { subtype: 'Text', name: 'Note', rect: [10, 10, 10, 10],
    contents: 'Degenerate rect', id: 'note-5' },
], [1, 0, 0, -1, 0, 240], 400, 240, 8)
check(noteLayers.length === 2,
  'visible sticky notes recover; hidden, widget and degenerate annotations do not')
check(noteLayers[0].kind === 'shape' && noteLayers[0].visible === false &&
  noteLayers[0].opacity === 60 &&
  noteLayers[0].shape?.x === 10 &&
  noteLayers[0].shape?.y === 208 && noteLayers[0].shape?.w === 22 &&
  noteLayers[0].shape?.h === 22 && noteLayers[0].shape?.fill === '#ffff00',
  'sticky note keeps its document-space icon box, color and opacity')
check(noteLayers[0].metadata?.editableObject === 'annotationNote' &&
  noteLayers[0].metadata?.sourceContents === 'Check the crop' &&
  noteLayers[0].metadata?.sourceTitle === 'Reviewer' &&
  noteLayers[0].metadata?.sourceIcon === 'Note' &&
  noteLayers[0].metadata?.sourceOpacity === 0.6 &&
  noteLayers[0].metadata?.sourceModificationDate === 'D:20260201120000Z' &&
  noteLayers[0].metadata?.sourceCreationDate === 'D:20260131120000Z',
  'note comment, author, icon, opacity and dates survive recovery')
check(noteLayers[1].shape?.w === 32 && noteLayers[1].shape?.h === 32,
  'custom note appearances stay compact instead of covering the page')

const stampLayers = pdfEditableStampAnnotations([
  { subtype: 'Stamp', rect: [20, 20, 220, 90], contents: 'APPROVED',
    title: 'Reviewer', color: [0, 128, 0], opacity: 0.8,
    modificationDate: 'D:20260101120000Z', id: 'stamp-1' },
  { subtype: 'Stamp', rect: [20, 100, 220, 170], contents: 'Hidden', hidden: true },
  { subtype: 'Stamp', rect: [20, 180, 220, 230], contents: 'Draft', id: 'stamp-2' },
  { subtype: 'Text', rect: [20, 20, 40, 40], contents: 'Not a stamp' },
  { subtype: 'Stamp', rect: [20, 20, 20, 90], contents: 'Degenerate' },
], [1, 0, 0, -1, 0, 240], 400, 240, 8)
check(stampLayers.length === 2,
  'visible stamps recover; hidden, text and degenerate annotations do not')
check(stampLayers[0].kind === 'shape' && stampLayers[0].visible === false &&
  stampLayers[0].opacity === 80 &&
  stampLayers[0].shape?.x === 20 && stampLayers[0].shape?.y === 150 &&
  stampLayers[0].shape?.w === 200 && stampLayers[0].shape?.h === 70 &&
  stampLayers[0].shape?.fill === '#008000' && stampLayers[0].shape?.dash === 'dashed',
  'stamp keeps its document-space badge box, color, opacity and dashed border')
check(stampLayers[0].metadata?.editableObject === 'annotationStamp' &&
  stampLayers[0].metadata?.sourceAnnotationSubtype === 'Stamp' &&
  stampLayers[0].metadata?.sourceContents === 'APPROVED' &&
  stampLayers[0].metadata?.sourceTitle === 'Reviewer' &&
  stampLayers[0].metadata?.sourceStampName === 'Approved' &&
  stampLayers[0].metadata?.sourceModificationDate === 'D:20260101120000Z',
  'stamp comment, author, standard name and date survive recovery')
check(stampLayers[1].metadata?.sourceStampName === 'Draft' &&
  stampLayers[1].shape?.y === 10 && stampLayers[1].shape?.h === 50,
  'stamp labels map to standard names and document space')

const freeTextLayers = pdfEditableFreeTextAnnotations([
  { subtype: 'FreeText', rect: [10, 50, 210, 90],
    contents: 'Hello\r\nWorld', defaultAppearanceData: { fontSize: 12, fontColor: [255, 0, 0] },
    id: 'ft-1' },
  { subtype: 'FreeText', rect: [10, 100, 210, 140], contents: 'Hidden',
    hidden: true, id: 'ft-2' },
  { subtype: 'FreeText', rect: [10, 150, 210, 190], contents: '   ', id: 'ft-3' },
  { subtype: 'FreeText', rect: [10, 190, 10, 220], contents: 'Degenerate', id: 'ft-4' },
], [1, 0, 0, -1, 0, 240], 400, 240, 9)
check(freeTextLayers.length === 1,
  'visible free-text annotations with content recover; hidden, blank and degenerate do not')
check(freeTextLayers[0].kind === 'text' && freeTextLayers[0].visible === false &&
  freeTextLayers[0].text?.content === 'Hello\nWorld' &&
  freeTextLayers[0].text?.fontSize === 12 &&
  freeTextLayers[0].text?.color === '#ff0000' &&
  freeTextLayers[0].text?.x === 12 && freeTextLayers[0].text?.y === 152,
  'free text recovers as editable text with its size, color and inset position')
check(freeTextLayers[0].metadata?.editableObject === 'annotationFreeText' &&
  freeTextLayers[0].metadata?.sourceAnnotationSubtype === 'FreeText',
  'free text keeps its annotation identity')

const pushButtonLayers = pdfEditablePushButtonWidgets([
  { subtype: 'Widget', fieldType: 'Btn', pushButton: true,
    fieldName: 'submit', alternativeText: 'Submit order',
    rect: [10, 200, 110, 230], backgroundColor: [230, 230, 230],
    borderColor: [0, 0, 0], id: 'pb-1' },
  { subtype: 'Widget', fieldType: 'Btn', pushButton: true,
    fieldName: 'unlabeled', rect: [10, 160, 110, 190], id: 'pb-2' },
  { subtype: 'Widget', fieldType: 'Btn', pushButton: true, hidden: true,
    fieldName: 'hidden', rect: [10, 120, 110, 150], id: 'pb-3' },
  { subtype: 'Widget', fieldType: 'Btn', checkBox: true,
    fieldName: 'not-push', rect: [10, 80, 110, 110], id: 'pb-4' },
  { subtype: 'Widget', fieldType: 'Btn', pushButton: true,
    fieldName: 'degenerate', rect: [10, 10, 10, 10], id: 'pb-5' },
], [1, 0, 0, -1, 0, 240], 400, 240, 9)
check(pushButtonLayers.length === 3,
  'push buttons recover, hidden ones as well; checkbox and degenerate widgets do not')
check(pushButtonLayers[2].metadata?.sourceHidden === true,
  'a hidden push button is marked as hidden')
check(pushButtonLayers[0].kind === 'shape' && pushButtonLayers[0].visible === false &&
  pushButtonLayers[0].shape?.x === 10 && pushButtonLayers[0].shape?.y === 10 &&
  pushButtonLayers[0].shape?.w === 100 && pushButtonLayers[0].shape?.h === 30 &&
  pushButtonLayers[0].shape?.fill === '#e6e6e6' &&
  pushButtonLayers[0].shape?.stroke === '#000000',
  'push buttons stay hidden placeholders with their box and colors')
check(pushButtonLayers[0].metadata?.editableObject === 'formPushButton' &&
  pushButtonLayers[0].metadata?.sourceButtonLabel === 'Submit order' &&
  pushButtonLayers[1].metadata?.sourceButtonLabel === 'unlabeled',
  'push-button label falls back to the field name')
check(pushButtonLayers[0].metadata?.sourceUrl === undefined,
  'a push button without a web address keeps no link')

// A push button is a form control, so it is recovered once: the link path
// leaves it to the push-button path, which keeps the web address of its
// action.
const uriPushButtonLayers = pdfEditablePushButtonWidgets([
  { subtype: 'Widget', fieldType: 'Btn', pushButton: true,
    fieldName: 'Send', url: 'https://example.com/send',
    rect: [10, 10, 110, 30], id: 'pb-uri' },
  { subtype: 'Widget', fieldType: 'Btn', pushButton: true,
    fieldName: 'Unsafe', url: 'javascript:alert(1)',
    rect: [10, 40, 110, 60], id: 'pb-unsafe' },
], [1, 0, 0, -1, 0, 240], 400, 240, 1)
check(uriPushButtonLayers.length === 2, 'push buttons with an action recover as form controls')
check(uriPushButtonLayers[0].metadata?.sourceUrl === 'https://example.com/send',
  'a push button keeps the web address of its action')
check(uriPushButtonLayers[1].metadata?.sourceUrl === undefined,
  'an unsafe action of a push button is not kept')
const uriPushLinkStatus = pdfRecoveryStatus()
check(pdfEditableLinkAnnotations([
  { subtype: 'Widget', fieldType: 'Btn', pushButton: true,
    fieldName: 'Send', url: 'https://example.com/send',
    rect: [10, 10, 110, 30], id: 'pb-uri' },
], [1, 0, 0, -1, 0, 240], 400, 240, 1, undefined, uriPushLinkStatus).length === 0,
  'the link path does not recover a push button a second time')
check(!uriPushLinkStatus.incomplete,
  'a push button that the form path recovers does not mark the page')

// A link that cannot be recovered, a mark with more quads than the editor
// keeps and ink with more strokes than the editor keeps are recorded, so the
// export fails closed for the page instead of losing them.
const linkStatus = pdfRecoveryStatus()
const linkLayersWithStatus = pdfEditableLinkAnnotations([
  { subtype: 'Link', url: 'https://example.com/docs', rect: [10, 10, 110, 40], id: 'link-ok' },
  { subtype: 'Link', url: 'javascript:alert(1)', rect: [10, 50, 110, 60], id: 'link-unsafe' },
], [1, 0, 0, -1, 0, 240], 400, 240, 1, undefined, linkStatus)
check(linkLayersWithStatus.length === 1, 'only the safe link recovers')
check(linkStatus.incomplete, 'a link that cannot be recovered marks the page')
const quadStatus = pdfRecoveryStatus()
const manyQuads = new Array(70).fill(0).flatMap(() => [20, 40, 120, 40, 20, 30, 120, 30])
pdfEditableMarkupAnnotations([
  { subtype: 'Highlight', quadPoints: manyQuads, rect: [20, 30, 120, 40], id: 'mark-1' },
], [1, 0, 0, -1, 0, 240], 400, 240, 1, quadStatus)
check(quadStatus.incomplete, 'a mark with too many quads marks the page')
const inkStatus = pdfRecoveryStatus()
pdfEditableDrawingAnnotations([
  { subtype: 'Ink', inkLists: new Array(20).fill([20, 100, 120, 100]), id: 'ink-many' },
], [1, 0, 0, -1, 0, 240], 400, 240, 1, inkStatus)
check(inkStatus.incomplete, 'ink with too many strokes marks the page')
const drawingStatus = pdfRecoveryStatus()
pdfEditableDrawingAnnotations(new Array(120).fill(0).map((_, index) => ({
  subtype: 'Square', rect: [10, 10, 110, 50], color: [0, 0, 255], id: `square-${index}`,
})), [1, 0, 0, -1, 0, 240], 400, 240, 1, drawingStatus)
check(drawingStatus.incomplete, 'too many drawings on one page mark the page')

const drawingLayers = pdfEditableDrawingAnnotations([
  { subtype: 'Ink', inkLists: [[20, 100, 120, 100]], color: [0, 0, 0],
    borderStyle: { width: 2 }, opacity: 0.5, contents: 'Signature',
    id: 'ink-1' },
  { subtype: 'Ink', inkLists: [[20, 100, NaN, 100]], id: 'ink-2' },
  { subtype: 'Ink', inkLists: [[20, 100]], id: 'ink-3' },
  { subtype: 'Ink', inkLists: [[20, 100, 120, 100]], hidden: true, id: 'ink-4' },
  { subtype: 'Ink', inkLists: [[20, 100, 120, 100]], opacity: 0, id: 'ink-5' },
  { subtype: 'Line', lineCoordinates: [10, 10, 110, 10], color: [0, 0, 255],
    borderStyle: { width: 1 }, id: 'line-1' },
  { subtype: 'Square', rect: [10, 150, 110, 200], color: [0, 0, 255],
    interiorColor: [0, 255, 0], borderStyle: { width: 1 }, id: 'square-1' },
  { subtype: 'Circle', rect: [10, 150, 110, 200], color: [0, 0, 255],
    borderStyle: { width: 1 }, id: 'circle-1' },
  { subtype: 'Polygon', vertices: [20, 20, 120, 20, 70, 60],
    interiorColor: [255, 0, 0], color: [0, 0, 0], id: 'polygon-1' },
  { subtype: 'PolyLine', vertices: [20, 20, 120, 20, 70, 60],
    color: [0, 0, 0], id: 'polyline-1' },
], [1, 0, 0, -1, 0, 240], 400, 240, 10)
check(drawingLayers.length === 6,
  'visible ink, line and geometric annotations recover; hidden, empty and invalid do not')
check(drawingLayers[0].visible === false &&
  drawingLayers[0].shape?.shape === 'path' &&
  drawingLayers[0].shape?.pathAnchors?.length === 2 &&
  drawingLayers[0].shape?.fillOpacity === 0 &&
  drawingLayers[0].shape?.strokeWidth === 2 &&
  drawingLayers[0].shape?.strokeOpacity === 50 &&
  drawingLayers[0].metadata?.editableObject === 'annotationInk',
  'ink strokes recover as native open paths with width and opacity')
check(drawingLayers[1].shape?.pathAnchors?.length === 2 &&
  drawingLayers[1].shape?.pathClosed === false &&
  drawingLayers[1].shape?.x === 10 && drawingLayers[1].shape?.y === 230,
  'line annotations map both endpoints into document space')
check(drawingLayers[2].shape?.pathClosed === true &&
  drawingLayers[2].shape?.pathAnchors?.length === 4 &&
  drawingLayers[2].shape?.fill === '#00ff00' &&
  drawingLayers[2].shape?.stroke === '#0000ff' &&
  drawingLayers[2].metadata?.editableObject === 'annotationShape',
  'square annotations recover as closed filled paths')
check(drawingLayers[3].shape?.pathAnchors?.length === 4 &&
  drawingLayers[3].shape?.pathAnchors?.every(anchor => anchor.pair === true),
  'circle annotations recover as four cubic anchors')
check(drawingLayers[4].shape?.pathClosed === true &&
  drawingLayers[4].shape?.fill === '#ff0000' &&
  drawingLayers[5].shape?.pathClosed === false,
  'polygons fill and close while polylines stay open')

const realPdfRect = pdfEditableVectors({
  fnArray: [59, 91, 22],
  argsArray: [[1, 0, 0], [[19], new Float32Array([0, 0, 200, 120]), new Float32Array([0, 0, 200, 120])], []],
}, ops, viewport, 400, 240, 1)
check(realPdfRect.length === 1 && realPdfRect[0].shape?.fill === '#ff0000' &&
  realPdfRect[0].shape?.pathAnchors?.length === 4,
  'separate real PDF.js rectangle and fill operators recover editable vector')

const packedRectangle = pdfEditableVectors({
  fnArray: [59, 91],
  argsArray: [[1, 0, 0], [22, [new Float32Array([5, 0, 0, 200, 120])], new Float32Array([0, 0, 200, 120])]],
}, ops, viewport, 400, 240, 1)
check(packedRectangle.length === 1 && packedRectangle[0].shape?.pathAnchors?.length === 4,
  'packed PDF.js rectangle opcode is recovered as four editable anchors')

const legacyPaintedRectangle = pdfEditableVectors({
  fnArray: [59, 91],
  argsArray: [[1, 0, 0], [22, [new Float32Array([0, 0, 0, 1, 200, 0, 1, 200, 120, 1, 0, 120, 4])], [0, 0, 200, 120]]],
}, ops, viewport, 400, 240, 1)
check(legacyPaintedRectangle.length === 1,
  'existing compact painted constructPath remains editable alongside new PDF.js path forms')

const evaluatorRectangle = pdfEditableVectors({
  fnArray: [59, 91],
  argsArray: [[1, 0, 0], [22, [new Float32Array([19, 0, 0, 200, 120])], new Float32Array([0, 0, 200, 120])]],
}, ops, viewport, 400, 240, 1)
check(evaluatorRectangle.length === 1 && evaluatorRectangle[0].shape?.pathAnchors?.length === 4,
  'PDF.js evaluator rectangle opcode 19 yields a native four-corner shape')

const resolvedHexColor = pdfEditableVectors({
  fnArray: [59, 91],
  argsArray: [['#FF0000'], [22, [new Float32Array([0, 0, 0, 1, 200, 0, 1, 200, 120, 1, 0, 120, 4])], [0, 0, 200, 120]]],
}, ops, viewport, 400, 240, 1)
check(resolvedHexColor.length === 1 && resolvedHexColor[0].shape?.fill === '#ff0000',
  'PDF.js resolved CSS hex color produces a native editable filled path')

// Bookmarks keep their title, their nesting and their destination.
const outline = pdfEditableOutline([
  {
    title: 'Chapter 1',
    // PDF.js reports bookmark colours as 8-bit channels in a typed array.
    color: new Uint8ClampedArray([26, 51, 77]),
    bold: true,
    italic: true,
    dest: [{ num: 3, gen: 0 }, { name: 'XYZ' }, 100, 200, null],
    count: -2,
    items: [
      { title: 'Named target', dest: 'chapter', items: [] },
      { title: 'Website', url: 'https://example.com/', items: [] },
      { title: 'Script', url: 'javascript:alert(1)', items: [] },
      { title: 'Missing page', dest: [{ num: 9, gen: 0 }, { name: 'Fit' }], items: [] },
      { title: 'Rotated page', dest: [{ num: 4, gen: 0 }, { name: 'Fit' }], items: [] },
    ],
  },
  { title: 'Appendix', count: 1, color: [1, 2, 'x'], items: [] },
  { title: '   ', items: [] },
], {
  pages: [
    { refKey: '3:0', pageNumber: 1, scale: 2, originX: 0, originY: 0, rotation: 0 },
    { refKey: '4:0', pageNumber: 2, scale: 2, originX: 0, originY: 0, rotation: 90 },
  ],
  namedDestinations: new Map([['chapter', [{ num: 3, gen: 0 }, { name: 'Fit' }]]]),
})
check(outline.length === 2, 'a bookmark without a title and without children is dropped')
check(outline[0].title === 'Chapter 1', 'the bookmark keeps its title')
check(outline[0].closed === true, 'a closed bookmark keeps its closed state')
check(outline[1].closed === undefined, 'an open bookmark stays open')
check(outline[1].color === undefined, 'a colour that cannot be used is left out')
check(outline[0].color?.[0] === 26 / 255 && outline[0].color?.[1] === 51 / 255 &&
  outline[0].color?.[2] === 77 / 255,
  'a bookmark keeps the 8-bit colour of its title as a PDF colour')
check(outline[0].bold === true && outline[0].italic === true,
  'a bookmark keeps the bold and italic style of its title')
check(outline[0].dest?.type === 'XYZ' && outline[0].dest?.targetPage === 1 &&
  outline[0].dest?.args.length === 3 && outline[0].dest?.args[0] === 100 &&
  outline[0].dest?.scale === 2,
  'the bookmark keeps its destination and the scale of its target page')
check(outline[0].items.length === 5, 'every nested bookmark is recovered')
check(outline[0].items[0].dest?.type === 'Fit' && outline[0].items[0].dest?.targetPage === 1,
  'a named destination is resolved to its page')
check(outline[0].items[1].url === 'https://example.com/',
  'a safe web address is kept')
check(outline[0].items[2].url === undefined,
  'an unsafe web address is dropped')
check(outline[0].items[3].dest === undefined && outline[0].items[3].title === 'Missing page',
  'a destination that points at a page outside the import keeps the bookmark')
check(outline[0].items[4].dest === undefined,
  'a destination on a rotated page is not re-emitted')
check(pdfEditableOutline(null, { pages: [] }).length === 0,
  'a document without bookmarks recovers none')

// Paperclips are recovered so their files can be copied into the export.
check(!pdfUnsupportedAnnotationTypes.has('FileAttachment'),
  'paperclips are recovered instead of staying in the page image')
const attachmentLayers = pdfEditableFileAttachmentAnnotations([
  {
    subtype: 'FileAttachment',
    rect: [20, 60, 60, 100],
    file: { filename: 'notes.txt', description: 'Some notes' },
    name: 'PushPin',
  },
  { subtype: 'FileAttachment', rect: [20, 60, 60, 100], hidden: true },
], viewport, 400, 240, 1)
check(attachmentLayers.length === 1, 'a visible paperclip is recovered')
check(attachmentLayers[0].metadata?.editableObject === 'annotationFileAttachment',
  'the paperclip keeps its own editable object')
check(attachmentLayers[0].metadata?.sourcePdfRect?.[0] === 20 &&
  attachmentLayers[0].metadata?.sourcePdfRect?.[3] === 100,
  'the paperclip keeps the rectangle of the source page')
check(attachmentLayers[0].metadata?.sourceFileName === 'notes.txt',
  'the paperclip keeps the name of its file')
check(attachmentLayers[0].metadata?.sourceFileDescription === 'Some notes',
  'the paperclip keeps the description of its file')

// Named destinations keep their name and their target.
const namedDestinations = pdfEditableNamedDestinations(new Map([
  ['chapter', [{ num: 3, gen: 0 }, { name: 'XYZ' }, 100, 200, null] as const],
  ['appendix', [{ num: 4, gen: 0 }, { name: 'Fit' }] as const],
  ['outside', [{ num: 9, gen: 0 }, { name: 'Fit' }] as const],
]), {
  pages: [
    { refKey: '3:0', pageNumber: 1, scale: 2, originX: 0, originY: 0, rotation: 0 },
    { refKey: '4:0', pageNumber: 2, scale: 2, originX: 0, originY: 0, rotation: 0 },
  ],
})
check(namedDestinations.length === 2, 'a destination outside the import is dropped')
check(namedDestinations[0].name === 'appendix' || namedDestinations[0].name === 'chapter',
  'a named destination keeps its name')
check(namedDestinations.some(entry => entry.name === 'chapter' &&
  entry.dest.type === 'XYZ' && entry.dest.targetPage === 1 &&
  entry.dest.args[0] === 100),
  'a named destination keeps its target')
check(pdfEditableNamedDestinations(null, { pages: [] }).length === 0,
  'a document without named destinations recovers none')

// The navigation of the source is document-wide. A target that cannot be
// mapped, a bookmark that is dropped and a limit that is reached all lose
// navigation that no editor layer represents, so the document is marked and
// the export fails closed for the whole document.
const navigationPages = [
  { refKey: '3:0', pageNumber: 1, scale: 2, originX: 0, originY: 0, rotation: 0 },
]
const completeNavigation = pdfRecoveryStatus()
pdfEditableOutline([
  { title: 'Chapter', dest: [{ num: 3, gen: 0 }, { name: 'Fit' }], items: [] },
], { pages: navigationPages }, completeNavigation)
check(!completeNavigation.incomplete,
  'a bookmark that reaches its target leaves the navigation complete')

const unmappableOutline = pdfRecoveryStatus()
pdfEditableOutline([
  { title: 'Missing page', dest: [{ num: 9, gen: 0 }, { name: 'Fit' }], items: [] },
  { title: 'Script', url: 'javascript:alert(1)', items: [] },
], { pages: navigationPages }, unmappableOutline)
check(unmappableOutline.incomplete,
  'a bookmark whose target cannot be mapped marks the document')

const emptyOutline = pdfRecoveryStatus()
pdfEditableOutline([
  { title: '   ', items: [] },
], { pages: navigationPages }, emptyOutline)
check(emptyOutline.incomplete, 'a bookmark that is dropped marks the document')

const deepOutline = pdfRecoveryStatus()
let deepItem: { title: string; items: unknown[] } = { title: 'Bottom', items: [] }
for (let level = 0; level < 40; level++) {
  deepItem = { title: `Level ${level}`, items: [deepItem] }
}
pdfEditableOutline([deepItem as never], { pages: navigationPages }, deepOutline)
check(deepOutline.incomplete, 'a bookmark tree that is too deep marks the document')

const wideOutline = pdfRecoveryStatus()
pdfEditableOutline(
  new Array(2100).fill(0).map((_, index) => ({
    title: `Entry ${index}`, dest: [{ num: 3, gen: 0 }, { name: 'Fit' }], items: [],
  })),
  { pages: navigationPages }, wideOutline)
check(wideOutline.incomplete, 'a bookmark tree that is too wide marks the document')

const unmappableDestination = pdfRecoveryStatus()
pdfEditableNamedDestinations(new Map([
  ['outside', [{ num: 9, gen: 0 }, { name: 'Fit' }] as const],
]), { pages: navigationPages }, unmappableDestination)
check(unmappableDestination.incomplete,
  'a named destination that cannot be mapped marks the document')

const manyDestinations = pdfRecoveryStatus()
pdfEditableNamedDestinations(new Map(
  new Array(600).fill(0).map((_, index) => [
    `target-${index}`, [{ num: 3, gen: 0 }, { name: 'Fit' }] as const,
  ])), { pages: navigationPages }, manyDestinations)
check(manyDestinations.incomplete,
  'a document with too many named destinations marks the document')

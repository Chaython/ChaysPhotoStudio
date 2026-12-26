// Headless validation of normalizePdfSourceId in
// src/editor/formats/pdf-source-object.ts: a recovered PDF source id must be a
// trimmed, control-free string of at most 200 characters, else undefined.
import assert from 'node:assert/strict'
import { normalizePdfSourceId, pdfPositiveCanvasRect, pdfLooksLikePdfContentSourceObjectKey, pdfCanonicalSourceObjectKey, pdfRecoveredSourcePageNumber, pdfSourcePageState, pdfRecoveredSourceObjectKind, pdfSourceObjectKey, pdfLayerCanvasRect, pdfSourceContainerState, pdfSourceAnnotationIdentityState } from '../src/editor/formats/pdf-source-object'

assert.strictEqual(normalizePdfSourceId('  hi  '), 'hi', 'trims surrounding whitespace')
assert.strictEqual(normalizePdfSourceId(' a '), 'a', 'trims inner padding')
assert.strictEqual(normalizePdfSourceId(''), undefined, 'an empty string is rejected')
assert.strictEqual(normalizePdfSourceId(5 as never), undefined, 'a non-string is rejected')
assert.strictEqual(normalizePdfSourceId({} as never), undefined, 'an object is rejected')
assert.strictEqual(normalizePdfSourceId('a\u0001b'), undefined, 'a control character is rejected')
assert.strictEqual(normalizePdfSourceId('a\u007fb'), undefined, 'a DEL character is rejected')
assert.strictEqual(normalizePdfSourceId('x'.repeat(200))?.length, 200, 'exactly 200 chars is allowed')
assert.strictEqual(normalizePdfSourceId('x'.repeat(201)), undefined, '201 chars is rejected')

// A source rect must be four finite numbers with a positive width and height.
assert.deepStrictEqual(pdfPositiveCanvasRect([1, 2, 3, 4]), [1, 2, 3, 4], 'a positive rect passes through')
assert.strictEqual(pdfPositiveCanvasRect([1, 2, 0, 4]), null, 'a zero width is rejected')
assert.strictEqual(pdfPositiveCanvasRect([1, 2, 3]), null, 'a short array is rejected')
assert.strictEqual(pdfPositiveCanvasRect([1, NaN, 3, 4]), null, 'a non-finite entry is rejected')
assert.strictEqual(pdfPositiveCanvasRect('x' as never), null, 'a non-array is rejected')

// The content-source key shape is an exact pdf:p<page>:<kind> prefix.
assert.strictEqual(pdfLooksLikePdfContentSourceObjectKey('pdf:p3:text:abc'), true, 'a text key matches')
assert.strictEqual(pdfLooksLikePdfContentSourceObjectKey('pdf:p1:image'), true, 'a bare image key matches')
assert.strictEqual(pdfLooksLikePdfContentSourceObjectKey('pdf:p0:text'), false, 'page zero is rejected')
assert.strictEqual(pdfLooksLikePdfContentSourceObjectKey('other'), false, 'a non-pdf key is rejected')
assert.strictEqual(pdfLooksLikePdfContentSourceObjectKey(5 as never), false, 'a non-string is rejected')

// The canonical key parses page, kind and a canonical index suffix.
assert.deepStrictEqual(pdfCanonicalSourceObjectKey('pdf:p3:text:0'), { key: 'pdf:p3:text:0', pageNumber: 3, kind: 'text' }, 'a text key parses')
assert.deepStrictEqual(pdfCanonicalSourceObjectKey('pdf:p3:image:0:5'), { key: 'pdf:p3:image:0:5', pageNumber: 3, kind: 'image' }, 'an image key carries two indices')
assert.strictEqual(pdfCanonicalSourceObjectKey('pdf:p3:text:abc'), null, 'a non-index text suffix is rejected')
assert.strictEqual(pdfCanonicalSourceObjectKey('pdf:p3:image:0'), null, 'an image key needs two indices')
assert.strictEqual(pdfCanonicalSourceObjectKey('pdf:p0:text:0'), null, 'page zero is rejected')
assert.strictEqual(pdfCanonicalSourceObjectKey(' pdf:p3:text:0 '), null, 'surrounding whitespace is rejected')
assert.strictEqual(pdfCanonicalSourceObjectKey(5 as never), null, 'a non-string is rejected')

// The recovered page number comes from an explicit page or a legacy key.
assert.strictEqual(pdfRecoveredSourcePageNumber({ sourceFormat: 'pdf', pageNumber: 3 } as never), 3, 'an explicit page is used')
assert.strictEqual(pdfRecoveredSourcePageNumber({ sourceFormat: 'pdf', pageNumber: 0 } as never), null, 'a non-positive explicit page is rejected')
assert.strictEqual(pdfRecoveredSourcePageNumber({ sourceFormat: 'pdf', sourceObjectKey: 'pdf:p5:text:0' } as never), 5, 'a legacy key proves its page')
assert.strictEqual(pdfRecoveredSourcePageNumber({ sourceFormat: 'png' } as never), null, 'a non-pdf record has no page')
assert.strictEqual(pdfRecoveredSourcePageNumber(null as never), null, 'a null record has no page')

// The page state distinguishes exact, malformed and missing provenance.
assert.strictEqual(pdfSourcePageState({ sourceFormat: 'pdf', pageNumber: 3 } as never), 'exact', 'a valid page is exact')
assert.strictEqual(pdfSourcePageState({ sourceFormat: 'pdf', pageNumber: -1 } as never), 'malformed', 'an invalid page is malformed')
assert.strictEqual(pdfSourcePageState({ sourceFormat: 'png' } as never), 'missing', 'a non-pdf record is missing')

// The recovered kind is read from the discriminator; an unknown one is malformed.
assert.strictEqual(pdfRecoveredSourceObjectKind({ sourceFormat: 'pdf', sourceObjectKind: 'text' } as never), 'text', 'an explicit text kind is kept')
assert.strictEqual(pdfRecoveredSourceObjectKind({ sourceFormat: 'pdf', sourceObjectKind: 'bogus' } as never), 'malformed', 'an unknown kind is malformed')
assert.strictEqual(pdfRecoveredSourceObjectKind({ sourceFormat: 'png' } as never), null, 'a non-pdf record has no kind')

// The source key is only exact when the page and kind agree with the key.
assert.strictEqual(pdfSourceObjectKey({ sourceFormat: 'pdf', sourceObjectKey: 'pdf:p3:text:0', pageNumber: 3 } as never), 'pdf:p3:text:0', 'a matching key is exact')
assert.strictEqual(pdfSourceObjectKey({ sourceFormat: 'pdf', sourceObjectKey: 'pdf:p3:text:0', pageNumber: 5 } as never), undefined, 'a page mismatch is not exact')
assert.strictEqual(pdfSourceObjectKey({ sourceFormat: 'pdf', sourceObjectKey: 'bad' } as never), undefined, 'a malformed key is rejected')
assert.strictEqual(pdfSourceObjectKey({ sourceFormat: 'png' } as never), undefined, 'a non-pdf record has no key')

// The layer rect prefers a positive widget/annotation rect on a pdf source.
assert.deepStrictEqual(pdfLayerCanvasRect({ pdfSource: { sourceFormat: 'pdf', sourceWidgetRect: [0, 0, 5, 5] } } as never), [0, 0, 5, 5], 'a positive widget rect is used')
assert.strictEqual(pdfLayerCanvasRect({ pdfSource: { sourceFormat: 'png' } } as never), null, 'a non-pdf source has no rect')
assert.strictEqual(pdfLayerCanvasRect({ pdfSource: { sourceFormat: 'pdf' } } as never), null, 'a pdf source without a rect has none')
assert.strictEqual(pdfLayerCanvasRect({ pdfSource: { sourceFormat: 'pdf', sourceWidgetRect: [0, 0, 0, 5] } } as never), null, 'a zero-width rect is rejected')

// The container state reads the source-pdf identity.
assert.strictEqual(pdfSourceContainerState({ sourceFormat: 'pdf', sourcePdfId: 'x' } as never), 'exact', 'a valid source id is exact')
assert.strictEqual(pdfSourceContainerState({ sourceFormat: 'pdf', sourcePdfId: '' } as never), 'malformed', 'an empty source id is malformed')
assert.strictEqual(pdfSourceContainerState({ sourceFormat: 'pdf' } as never), 'missing', 'a missing source id is missing')
assert.strictEqual(pdfSourceContainerState({ sourceFormat: 'png' } as never), 'missing', 'a non-pdf record is missing')

// pdfSourceAnnotationIdentityState: annotation identity classification.
assert.strictEqual(pdfSourceAnnotationIdentityState({ sourceFormat: 'png' } as never), 'missing', 'a non-pdf record is missing')
assert.strictEqual(pdfSourceAnnotationIdentityState({} as never), 'missing', 'a record without a pdf format is missing')
assert.strictEqual(pdfSourceAnnotationIdentityState({ sourceFormat: 'pdf', sourceAnnotationIdentityState: 'bogus' } as never), 'malformed', 'an unknown declared state is malformed')
assert.strictEqual(pdfSourceAnnotationIdentityState({ sourceFormat: 'pdf', sourceAnnotationIdentityState: 'malformed' } as never), 'malformed', 'a declared malformed state stays malformed')
assert.strictEqual(pdfSourceAnnotationIdentityState({ sourceFormat: 'pdf', sourceObjectKind: 'text' } as never), 'missing', 'recovered content without annotation identity is missing, not malformed')
assert.strictEqual(pdfSourceAnnotationIdentityState({ sourceFormat: 'pdf', sourceObjectKind: 'text', sourceAnnotationIdentityState: 'exact' } as never), 'malformed', 'a declared identity on recovered content is contradictory')
assert.strictEqual(pdfSourceAnnotationIdentityState({ sourceFormat: 'pdf', sourceObjectClass: 'annotation', sourceAnnotationId: '5R' } as never), 'exact', 'a canonical annotation id is exact')
assert.strictEqual(pdfSourceAnnotationIdentityState({ sourceFormat: 'pdf', sourceObjectClass: 'annotation', sourceAnnotationOrdinal: 3 } as never), 'exact', 'a valid annotation ordinal is exact')
assert.strictEqual(pdfSourceAnnotationIdentityState({ sourceFormat: 'pdf', sourceObjectClass: 'annotation', sourcePdfRect: [0, 0, 10, 10] } as never), 'legacy-geometry', 'a valid rect alone is legacy geometry')
assert.strictEqual(pdfSourceAnnotationIdentityState({ sourceFormat: 'pdf', sourceObjectClass: 'annotation', sourceAnnotationId: 'not-an-id' } as never), 'malformed', 'a non-canonical annotation id is malformed')
assert.strictEqual(pdfSourceAnnotationIdentityState({ sourceFormat: 'pdf', sourceObjectClass: 'annotation', sourceAnnotationOrdinal: -1 } as never), 'malformed', 'a negative ordinal is malformed')
assert.strictEqual(pdfSourceAnnotationIdentityState({ sourceFormat: 'pdf', sourceObjectClass: 'annotation', sourcePdfRect: [0, 0, 0, 0] } as never), 'malformed', 'a zero-area rect is malformed')
assert.strictEqual(pdfSourceAnnotationIdentityState({ sourceFormat: 'pdf', sourceObjectClass: 'annotation', sourceAnnotationId: '5R', sourceAnnotationIdentityState: 'missing' } as never), 'malformed', 'a declared state contradicting the derived state is malformed')
assert.strictEqual(pdfSourceAnnotationIdentityState({ sourceFormat: 'pdf', sourceObjectClass: 'annotation', sourceAnnotationId: '5R', sourceAnnotationIdentityState: 'exact' } as never), 'exact', 'a matching declared state is kept')
assert.strictEqual(pdfSourceAnnotationIdentityState({ sourceFormat: 'pdf', editableObject: 'raster', sourceAnnotationIdentityState: 'exact' } as never), 'exact', 'a non-annotation record keeps its declared state')

console.log('pdf source id: normalizePdfSourceId rejection, rect validation, key shape/parsing, page number/state, kind/key identity, layer rect, container state and annotation identity state verified.')





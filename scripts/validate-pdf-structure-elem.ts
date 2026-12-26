// Headless validation of the PDF structure-tree helpers in
// src/editor/formats/pdf-structure.ts. The safe* lookups need a real pdf-lib
// context, so the dicts are allocated against a live document.
import assert from 'node:assert/strict'
import { PDFDocument, PDFDict, PDFName, PDFString } from 'pdf-lib'
import { isStructureElement, pdfStructureRoles } from '../src/editor/formats/pdf-structure'

const doc = await PDFDocument.create()

// isStructureElement: an S key or a StructElem Type marks an element.
{
  const withS = PDFDict.withContext(doc.context)
  withS.set(PDFName.of('S'), PDFName.of('H1'))
  assert.strictEqual(isStructureElement(withS), true, 'an S key marks a structure element')
}
{
  const structElem = PDFDict.withContext(doc.context)
  structElem.set(PDFName.of('Type'), PDFName.of('StructElem'))
  assert.strictEqual(isStructureElement(structElem), true, 'a StructElem Type marks an element')
}
assert.strictEqual(isStructureElement(PDFDict.withContext(doc.context)), false, 'an empty dict is not an element')
{
  const page = PDFDict.withContext(doc.context)
  page.set(PDFName.of('Type'), PDFName.of('Page'))
  assert.strictEqual(isStructureElement(page), false, 'a Page Type is not an element')
}

// pdfStructureRoles collects RoleMap entries whose value is a PDFName.
{
  const roleMap = PDFDict.withContext(doc.context)
  roleMap.set(PDFName.of('Chapter'), PDFName.of('H1'))
  roleMap.set(PDFName.of('Note'), PDFString.of('NotUsed'))
  const root = PDFDict.withContext(doc.context)
  root.set(PDFName.of('RoleMap'), roleMap)
  const roles = pdfStructureRoles(doc, root)
  assert.deepStrictEqual([...roles.custom.entries()], [['Chapter', 'H1']], 'only name-valued roles are custom')
  assert.strictEqual(roles.direct.size, 0, 'no direct roles without a K tree')
}
assert.deepStrictEqual(pdfStructureRoles(doc, PDFDict.withContext(doc.context)).custom.size, 0, 'a root without a RoleMap has no custom roles')

console.log('pdf structure: isStructureElement S/StructElem detection and pdfStructureRoles RoleMap collection verified.')
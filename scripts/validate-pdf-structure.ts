// Headless validation of the structure-tree helpers in
// src/editor/formats/pdf-structure.ts: pdfStructureRoles reads the role map and
// the roles of the tree, and writePdfStructureTree writes the tree, its role
// map, its ID tree and the parent tree of the pages into a catalog.
import assert from 'node:assert/strict'
import { PDFArray, PDFBool, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNull, PDFNumber, PDFString } from 'pdf-lib'
import { pdfStructureRoles, writePdfStructureTree } from '../src/editor/formats/pdf-structure'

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
  const root = out.catalog.lookupMaybe(PDFName.of('StructTreeRoot'), PDFDict)!
  assert.strictEqual((valueOf(root, '/K') as PDFArray).size(), 2, 'the tree carries the elements')
  assert.strictEqual((valueOf(root, '/RoleMap') as PDFArray).size(), 2, 'the role map is written')
  const idTree = valueOf(root, '/IDTree') as PDFDict
  assert.strictEqual((valueOf(idTree, '/Limits') as PDFArray).size(), 2, 'the id limits are written')
  const names = valueOf(idTree, '/Names') as PDFArray
  assert.ok(names.get(0) instanceof PDFString, 'the names are strings')
  assert.strictEqual((names.get(0) as PDFString).decodeText(), 'a', 'the first id')
  assert.strictEqual((names.get(2) as PDFString).decodeText(), 'b', 'the second id')
  const pageDict = out.context.lookup(page.ref, PDFDict)
  assert.strictEqual((valueOf(pageDict, '/StructParents') as PDFNumber).asNumber(), 1, 'the page names its parent tree number')
  const parentTree = out.context.lookup(valueOf(root, '/ParentTree') as never, PDFDict)
  const nums = valueOf(parentTree, '/Nums') as PDFArray
  assert.strictEqual(nums.size(), 4, 'the page entry and the annotation entry are numbered')
  assert.strictEqual((valueOf(root, '/ParentTreeNextKey') as PDFNumber).asNumber(), 2, 'the next key follows the entries')
  const array = out.context.lookup(nums.get(1)) as PDFArray
  assert.strictEqual(array.size(), 3, 'the parent tree covers every number up to the last')
  assert.strictEqual(array.get(1), PDFNull, 'a missing entry is null')
  assert.strictEqual((valueOf(out.catalog.lookupMaybe(PDFName.of('MarkInfo'), PDFDict)!, '/Marked') as PDFBool).asBoolean(), true, 'the document is marked')
}

console.log('pdf-structure: pdfStructureRoles role map split and writePdfStructureTree tree, role map, ID tree, parent tree and MarkInfo verified.')
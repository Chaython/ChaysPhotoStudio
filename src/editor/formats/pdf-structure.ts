/**
 * The logical structure of a PDF.
 *
 * A tagged PDF holds the meaning of its content: the headings, the paragraphs,
 * the tables and the figures. The structure tree of the source is copied into
 * the output, so a reader that shows the structure of a document still finds
 * the same outline.
 *
 * The page of an element is remapped to the page of the output, and the marked
 * content of the source keeps its number: the content of the page is copied
 * byte for byte, so the marked content operators are still there.
 */
import {
  PDFArray,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFNull,
  PDFNumber,
  PDFObjectCopier,
  PDFRef,
  PDFStream,
  PDFString,
  type PDFDocument,
  type PDFObject,
  type PDFPage,
} from 'pdf-lib'

/** The largest number of a marked content that fits in a parent tree entry. */
const STRUCTURE_MCID_LIMIT = 4096

/** Read an entry of a dictionary without failing when it has another type. */
function safeDictArray(dict: PDFDict, key: string): PDFArray | undefined {
  try {
    return dict.lookupMaybe(PDFName.of(key), PDFArray)
  } catch {
    return undefined
  }
}

/** Read an entry of a dictionary without failing when it has another type. */
function safeDictDict(dict: PDFDict, key: string): PDFDict | undefined {
  try {
    return dict.lookupMaybe(PDFName.of(key), PDFDict)
  } catch {
    return undefined
  }
}

/** Read an entry of a dictionary without failing when it has another type. */
function safeDictName(dict: PDFDict, key: string): PDFName | undefined {
  try {
    return dict.lookupMaybe(PDFName.of(key), PDFName)
  } catch {
    return undefined
  }
}

/**
 * The content of a page of the output.
 *
 * The content holds the marked content of the source, so the numbers of the
 * marked content still mean the same. The reference of the content stream of
 * the source is given as well, so a stream of the source can be pointed at the
 * copy of that stream.
 */
export type PdfStructureContent = (
  pageNumber: number,
  streamRef: string | null,
) => PDFRef | null

/** The options of a copy of a structure tree. */
export interface PdfStructureCopyOptions {
  /** The pages of the output, by the number of the page of the source. */
  pages: ReadonlyMap<number, PDFPage>
  /** The content of a page of the output. */
  content: PdfStructureContent
  /** The name of a role of the source in the output. */
  role?: (role: string) => string
  /**
   * The copier of the objects of the source into the output.
   *
   * The same copier is used for the pages and for the resources of the pages,
   * so an object that is named twice in the document is one object in the
   * output as well.
   */
  copier?: PDFObjectCopier
  /**
   * The objects of the source that are written by other means.
   *
   * An annotation that is written back into the output is a new object: its
   * rectangle moved onto the page of the output and its page points at that
   * page. The map holds the object of the output for the reference of the
   * source, so a reference of the structure tree points at the annotation that
   * is really on the page.
   */
  objects?: ReadonlyMap<string, PDFRef>
}

/** The result of a copy of a structure tree. */
export interface PdfStructureCopy {
  /** The copied elements of the top level of the tree. */
  elements: PDFObject[]
  /** The number of copied elements. */
  count: number
  /** The pages of the source that carry a copied element. */
  pages: Set<number>
  /** The element of every marked content, by the page of the source. */
  parentTree: Map<number, Map<number, PDFRef>>
  /** The copied elements, by the reference of the element in the source. */
  refs: Map<string, PDFRef>
  /** The identifiers of the elements, with the element they name. */
  ids: Array<[string, PDFObject]>
  /** The roles of the source that are not standard. */
  roles: Map<string, string>
  /** True when a marked content number is too large for the parent tree. */
  overflow: boolean
}

/**
 * The roles that the elements of a structure tree use.
 *
 * The role map of a document names the roles that the document uses for its
 * own, and the elements that use a role of the role map are copied with the
 * name of that role. The other elements use a standard role of the PDF.
 */
export function pdfStructureRoles(
  source: PDFDocument,
  root: PDFDict,
): { custom: Map<string, string>; direct: Set<string> } {
  const custom = new Map<string, string>()
  const direct = new Set<string>()
  const roleMap = safeDictDict(root, 'RoleMap')
  if (roleMap) {
    for (const [key, value] of roleMap.entries()) {
      if (value instanceof PDFName) custom.set(key.decodeText(), value.decodeText())
    }
  }
  const visit = (element: PDFObject, depth: number): void => {
    if (depth > 32) return
    let dict: PDFDict | null = null
    if (element instanceof PDFRef) {
      const resolved = source.context.lookup(element)
      if (resolved instanceof PDFDict) dict = resolved
    } else if (element instanceof PDFDict) {
      dict = element
    }
    if (!dict) return
    const subtype = dict.get(PDFName.of('S'))
    if (subtype instanceof PDFName) {
      const role = subtype.decodeText()
      if (!custom.has(role)) direct.add(role)
    }
    const kids = dict.get(PDFName.of('K'))
    if (kids instanceof PDFArray) {
      for (const kid of kids.asArray()) visit(kid, depth + 1)
    } else if (kids) {
      visit(kids, depth + 1)
    }
  }
  const kids = root.get(PDFName.of('K'))
  if (kids instanceof PDFArray) {
    for (const kid of kids.asArray()) visit(kid, 0)
  } else if (kids) {
    visit(kids, 0)
  }
  return { custom, direct }
}

/** The state of a copy of a structure tree. */
interface StructureCopyState {
  pages: ReadonlyMap<number, PDFPage>
  content: PdfStructureContent
  role: (role: string) => string
  copier: PDFObjectCopier
  pageNumbers: Map<string, number>
  pageObjects: Map<PDFDict, number>
  contentStreams: Map<string, number>
  elements: Map<string, PDFRef>
  parentTree: Map<number, Map<number, PDFRef>>
  structuredPages: Set<number>
  ids: Array<[string, PDFObject]>
  roles: Map<string, string>
  objects: ReadonlyMap<string, PDFRef>
  count: number
  overflow: boolean
}

/**
 * Copy the structure tree of a document into another document.
 *
 * The elements of the pages that are not in the output are left out: the
 * output shows something else on those pages, and there is no marked content
 * to tag.
 */
export function copyPdfStructureTree(
  out: PDFDocument,
  source: PDFDocument,
  root: PDFDict,
  options: PdfStructureCopyOptions,
): PdfStructureCopy {
  const kids = safeDictArray(root, 'K')
  const state: StructureCopyState = {
    pages: options.pages,
    content: options.content,
    role: options.role ?? ((role: string) => role),
    copier: options.copier ?? PDFObjectCopier.for(source.context, out.context),
    pageNumbers: new Map(),
    pageObjects: new Map(),
    contentStreams: new Map(),
    elements: new Map(),
    parentTree: new Map(),
    structuredPages: new Set(),
    ids: [],
    roles: new Map(),
    objects: options.objects ?? new Map(),
    count: 0,
    overflow: false,
  }
  for (const [index, page] of source.getPages().entries()) {
    state.pageNumbers.set(page.ref.toString(), index + 1)
    state.pageObjects.set(page.node, index + 1)
    const contents = page.node.get(PDFName.of('Contents'))
    if (contents instanceof PDFRef) {
      state.contentStreams.set(contents.toString(), index + 1)
    } else if (contents instanceof PDFArray) {
      for (const entry of contents.asArray()) {
        if (entry instanceof PDFRef) state.contentStreams.set(entry.toString(), index + 1)
      }
    }
  }
  const elements: PDFObject[] = []
  if (kids) {
    for (let index = 0; index < kids.size(); index++) {
      const element = copyStructureElement(out, source, kids.get(index), null, null, state)
      if (element) elements.push(element)
    }
  }
  // The role map names the roles that the source uses for its own.
  const roleMap = safeDictDict(root, 'RoleMap')
  if (roleMap) {
    for (const [key, value] of roleMap.entries()) {
      const name = safeDictName(roleMap, key.decodeText())
      if (!name) continue
      state.roles.set(key.decodeText(), name.decodeText())
    }
  }
  // The tree of the identifiers of the elements is copied as well.
  const idTree = safeDictDict(root, 'IDTree')
  if (idTree) collectStructureIds(out, source, idTree, state, 0)
  return {
    elements,
    count: state.count,
    pages: state.structuredPages,
    parentTree: state.parentTree,
    refs: state.elements,
    ids: state.ids,
    roles: state.roles,
    overflow: state.overflow,
  }
}

/**
 * Write a structure tree into the catalog of a document.
 *
 * The parent tree tells a viewer which element of the structure holds a
 * marked content of a page. The number of the marked content is the place of
 * its element in the list of the page, and the page carries the number of its
 * own list.
 */
export function writePdfStructureTree(
  out: PDFDocument,
  tree: {
    elements: readonly PDFObject[]
    roles: ReadonlyMap<string, string>
    ids: readonly [string, PDFObject][]
    parentTree: ReadonlyMap<number, Map<number, PDFRef>>
    /**
     * The element that owns an annotation, by the number of its entry.
     *
     * An annotation of the structure names the entry of the parent tree that
     * holds the element it belongs to, so the entry holds the element itself
     * rather than a list of elements.
     */
    annotationTree?: ReadonlyMap<number, PDFRef>
  },
  pages: ReadonlyMap<number, PDFPage>,
): number {
  if (!tree.elements.length) return 0
  const root = out.context.obj({
    Type: 'StructTreeRoot',
    K: out.context.obj([...tree.elements]),
  })
  if (tree.roles.size) {
    const roles: PDFObject[] = []
    for (const [role, name] of tree.roles) {
      roles.push(PDFName.of(role), PDFName.of(name))
    }
    root.set(PDFName.of('RoleMap'), out.context.obj(roles))
  }
  if (tree.ids.length) {
    const list: PDFObject[] = []
    let first = ''
    let last = ''
    for (const [key, value] of tree.ids) {
      if (!first) first = key
      last = key
      list.push(PDFString.of(key), value)
    }
    root.set(PDFName.of('IDTree'), out.context.obj({
      Limits: out.context.obj([PDFString.of(first), PDFString.of(last)]),
      Names: out.context.obj(list),
    }))
  }
  const nums: PDFObject[] = []
  for (const [key, page] of pages) {
    const map = tree.parentTree.get(key)
    if (!map) continue
    // The number tells a viewer which entry of the parent tree belongs to the
    // page.
    page.node.set(PDFName.of('StructParents'), out.context.obj(key))
    let last = 0
    for (const mcid of map.keys()) last = Math.max(last, mcid)
    const array = out.context.obj([])
    for (let mcid = 0; mcid <= last; mcid++) {
      array.push(map.get(mcid) ?? PDFNull)
    }
    nums.push(out.context.obj(key), out.context.register(array))
  }
  // An annotation that belongs to an element of the structure names the entry
  // of the parent tree that holds it. The entry holds the element itself
  // rather than a list of elements.
  if (tree.annotationTree) {
    for (const [key, element] of tree.annotationTree) {
      nums.push(out.context.obj(key), element)
    }
  }
  if (nums.length) {
    root.set(PDFName.of('ParentTree'), out.context.register(
      out.context.obj({ Nums: out.context.obj(nums) })))
    // The entries of the parent tree are numbered without a gap, so the next
    // free number is the number of the entries. A reader that adds an entry
    // of its own uses it and does not overwrite an entry of the document.
    root.set(PDFName.of('ParentTreeNextKey'), out.context.obj(nums.length / 2))
  }
  out.catalog.set(PDFName.of('StructTreeRoot'), out.context.register(root))
  out.catalog.set(PDFName.of('MarkInfo'), out.context.obj({ Marked: true }))
  return tree.elements.length
}

/**
 * Copy one element of the structure tree.
 *
 * The page of an element is its own entry or the one of its parent, and an
 * element of a page that is not in the output is left out: the output shows
 * something else on that page, and there is no marked content to tag.
 */
function copyStructureElement(
  out: PDFDocument,
  source: PDFDocument,
  element: PDFObject,
  inheritedPage: number | null,
  parent: PDFRef | null,
  state: StructureCopyState,
): PDFRef | null {
  let dict: PDFDict | null = null
  let key: string | null = null
  if (element instanceof PDFRef) {
    key = element.toString()
    const known = state.elements.get(key)
    if (known) return known
    const resolved = source.context.lookup(element)
    if (resolved instanceof PDFDict) dict = resolved
  } else if (element instanceof PDFDict) {
    dict = element
  }
  if (!dict) return null
  return copyStructureDict(out, source, dict, inheritedPage, parent, state, key)
}

/** Copy the dictionary of one element of the structure tree. */
function copyStructureDict(
  out: PDFDocument,
  source: PDFDocument,
  element: PDFDict,
  inheritedPage: number | null,
  parent: PDFRef | null,
  state: StructureCopyState,
  key: string | null,
): PDFRef | null {
  let page = inheritedPage
  const rawPage = element.get(PDFName.of('Pg'))
  if (rawPage) {
    const number = structurePageNumber(rawPage, state)
    if (number === null) return null
    page = number
  }
  // A page without content in the output has no marked content to tag.
  if (page !== null && !state.content(page, null)) return null
  const dest = out.context.obj({})
  const ref = out.context.register(dest)
  if (key) state.elements.set(key, ref)
  state.count++
  if (page !== null) state.structuredPages.add(page)
  const subtype = element.get(PDFName.of('S'))
  if (subtype instanceof PDFName) {
    dest.set(PDFName.of('S'), PDFName.of(state.role(subtype.decodeText())))
  }
  // The text of an element is copied as it is.
  for (const name of ['T', 'Lang', 'Alt', 'ActualText', 'E', 'ID', 'Name', 'C', 'R']) {
    const value = element.get(PDFName.of(name))
    if (value) dest.set(PDFName.of(name), state.copier.copy(value))
  }
  // The attributes and the reference of an element are dictionaries of the
  // source, so they are copied with everything they point at.
  for (const name of ['A', 'Ref']) {
    const value = element.get(PDFName.of(name))
    if (value) dest.set(PDFName.of(name), state.copier.copy(value))
  }
  if (parent) dest.set(PDFName.of('P'), parent)
  const target = page === null ? undefined : state.pages.get(page)
  if (target) dest.set(PDFName.of('Pg'), target.ref)
  const kids = copyStructureKids(out, source, element, page, ref, state)
  if (kids) dest.set(PDFName.of('K'), kids)
  return ref
}

/**
 * Copy the content of an element: its children and its marked content.
 *
 * The shape of the entry is kept: a list stays a list and a single entry stays
 * a single entry.
 */
function copyStructureKids(
  out: PDFDocument,
  source: PDFDocument,
  element: PDFDict,
  page: number | null,
  parent: PDFRef,
  state: StructureCopyState,
): PDFObject | null {
  const raw = element.get(PDFName.of('K'))
  if (!raw) return null
  if (raw instanceof PDFArray) {
    const list: PDFObject[] = []
    for (const kid of raw.asArray()) {
      const copied = copyStructureKid(out, source, kid, page, parent, state)
      if (copied) list.push(copied)
    }
    return list.length ? out.context.obj(list) : null
  }
  return copyStructureKid(out, source, raw, page, parent, state)
}

/** Copy one entry of the content of an element. */
function copyStructureKid(
  out: PDFDocument,
  source: PDFDocument,
  kid: PDFObject,
  page: number | null,
  parent: PDFRef,
  state: StructureCopyState,
): PDFObject | null {
  // A number is the number of a marked content of the page.
  if (kid instanceof PDFNumber) {
    if (page === null) return null
    const mcid = kid.asNumber()
    if (!Number.isSafeInteger(mcid) || mcid < 0) return null
    if (mcid > STRUCTURE_MCID_LIMIT) {
      state.overflow = true
      return null
    }
    let map = state.parentTree.get(page)
    if (!map) {
      map = new Map()
      state.parentTree.set(page, map)
    }
    map.set(mcid, parent)
    return kid
  }
  if (kid instanceof PDFRef) {
    const resolved = source.context.lookup(kid)
    if (resolved instanceof PDFDict) {
      // A child of the tree.
      if (isStructureElement(resolved)) {
        return copyStructureElement(out, source, kid, page, parent, state)
      }
      // A reference to an object of the page, such as a figure.
      return copyStructureObject(out, source, kid, resolved, page, state)
    }
    if (resolved instanceof PDFStream) {
      // The content stream of the page: the copy of the content keeps the
      // marked content of the source, so the stream points at the copy.
      const owner = state.contentStreams.get(kid.toString())
      if (owner === undefined || owner !== page) return null
      return state.content(page, kid.toString())
    }
    return state.copier.copy(kid)
  }
  if (kid instanceof PDFDict) {
    if (isStructureElement(kid)) {
      return copyStructureElement(out, source, kid, page, parent, state)
    }
    return copyStructureObject(out, source, kid, kid, page, state)
  }
  if (kid instanceof PDFArray) {
    const list: PDFObject[] = []
    for (const entry of kid.asArray()) {
      const copied = copyStructureKid(out, source, entry, page, parent, state)
      if (copied) list.push(copied)
    }
    return list.length ? out.context.obj(list) : null
  }
  return null
}

/**
 * Copy a reference to an object of the page, such as the figure of an
 * element.
 *
 * The reference holds the page and the object itself. The page is remapped to
 * the page of the output, and the object is copied from the source: the
 * resources of the page travel with the content, so the copy is the same
 * object that the page shows.
 *
 * An annotation that was written back into the output is a new object, so the
 * map of the objects of the output names it: the reference of the structure
 * tree then points at the annotation that is really on the page.
 */
function copyStructureObject(
  out: PDFDocument,
  source: PDFDocument,
  key: PDFObject,
  dict: PDFDict,
  page: number | null,
  state: StructureCopyState,
): PDFObject | null {
  const copier = state.copier
  const type = safeDictName(dict, 'Type')?.decodeText()
  if (type !== 'OBJR') return copier.copy(key)
  const dest = out.context.obj({ Type: 'OBJR' })
  const rawPage = dict.get(PDFName.of('Pg'))
  const number = rawPage ? structurePageNumber(rawPage, state) : page
  const target = number === null ? undefined : state.pages.get(number)
  if (target) dest.set(PDFName.of('Pg'), target.ref)
  const object = dict.get(PDFName.of('Obj'))
  if (object) {
    const known = state.objects.get(object.toString())
    dest.set(PDFName.of('Obj'), known ?? copier.copy(object))
  }
  return dest
}

/** True when a dictionary of the source is an element of the structure tree. */
export function isStructureElement(dict: PDFDict): boolean {
  if (dict.get(PDFName.of('S'))) return true
  return safeDictName(dict, 'Type')?.decodeText() === 'StructElem'
}

/**
 * The elements of the structure that own an annotation.
 *
 * The parent tree of a document holds the elements of the structure. The entry
 * of a page is a list of elements, one for every marked content of the page,
 * and the entry of an annotation is the element the annotation belongs to. The
 * number of the annotation names its entry.
 */
export function pdfStructureParents(source: PDFDocument): Map<number, PDFRef> {
  const parents = new Map<number, PDFRef>()
  const root = safeDictDict(source.catalog, 'StructTreeRoot')
  const tree = root ? safeDictDict(root, 'ParentTree') : null
  const nums = tree ? safeDictArray(tree, 'Nums') : null
  if (!nums) return parents
  for (let index = 0; index + 1 < nums.size(); index += 2) {
    const key = nums.get(index)
    if (!(key instanceof PDFNumber)) continue
    const number = key.asNumber()
    if (!Number.isSafeInteger(number) || number < 0) continue
    const value = nums.get(index + 1)
    if (!(value instanceof PDFRef)) continue
    const element = source.context.lookupMaybe(value, PDFDict)
    // The entry of a page is a list of elements; the entry of an annotation
    // is the element itself.
    if (!element || !isStructureElement(element)) continue
    parents.set(number, value)
  }
  return parents
}

/** The number of the page of the source that a page reference names. */
function structurePageNumber(raw: PDFObject, state: StructureCopyState): number | null {
  if (raw instanceof PDFRef) return state.pageNumbers.get(raw.toString()) ?? null
  if (raw instanceof PDFDict) return state.pageObjects.get(raw) ?? null
  return null
}

/**
 * Collect the identifiers of the elements of the structure tree.
 *
 * The identifiers live in a tree of names, which points at the elements of
 * the structure. Every entry is collected into one list, so the copy is a
 * single node of names.
 */
function collectStructureIds(
  out: PDFDocument,
  source: PDFDocument,
  node: PDFDict,
  state: StructureCopyState,
  depth: number,
): void {
  if (depth > 16 || state.ids.length >= 512) return
  const names = safeDictArray(node, 'Names')
  if (names) {
    for (let index = 0; index + 1 < names.size() && state.ids.length < 512; index += 2) {
      const key = names.get(index)
      if (!(key instanceof PDFString) && !(key instanceof PDFHexString)) continue
      const copied = copyStructureTreeValue(out, source, names.get(index + 1), state)
      if (copied) state.ids.push([key.decodeText(), copied])
    }
  }
  const kids = safeDictArray(node, 'Kids')
  if (!kids) return
  for (let index = 0; index < Math.min(kids.size(), 64); index++) {
    const kid = source.context.lookupMaybe(kids.get(index), PDFDict)
    if (kid) collectStructureIds(out, source, kid, state, depth + 1)
  }
}

/** Copy the value of an identifier of the structure tree. */
function copyStructureTreeValue(
  out: PDFDocument,
  source: PDFDocument,
  value: PDFObject,
  state: StructureCopyState,
): PDFObject | null {
  if (value instanceof PDFRef) {
    const known = state.elements.get(value.toString())
    if (known) return known
    const resolved = source.context.lookup(value)
    if (resolved instanceof PDFDict && isStructureElement(resolved)) {
      return copyStructureElement(out, source, value, null, null, state)
    }
  }
  return state.copier.copy(value)
}
// Headless validation: PSD import folders map to native layer groups.
// Asserts decodePsd reconstructs a native group hierarchy (name, children in
// stacking order, nested parent links) from Photoshop folder ancestry, while
// keeping psdGroupPath for provenance (both can coexist).
import assert from 'node:assert/strict'
import { buildPsd, decodePsd, psdNativeGroups, type PsdLayerInput, type PsdNativeGroup } from '../src/editor/formats/psd'

// Minimal headless canvas so buildPsd/decodePsd run without a graphics stack.
class TestImageData {
  data: Uint8ClampedArray
  width: number
  height: number
  constructor(dataOrWidth: Uint8ClampedArray | number, widthOrHeight: number, height?: number) {
    this.width = typeof dataOrWidth === 'number' ? dataOrWidth : widthOrHeight
    this.height = typeof dataOrWidth === 'number' ? widthOrHeight : height!
    this.data = typeof dataOrWidth === 'number'
      ? new Uint8ClampedArray(this.width * this.height * 4)
      : dataOrWidth
  }
}
class TestCanvas {
  width = 1
  height = 1
  pixels = new Uint8ClampedArray(0)
  getContext() {
    const canvas = this
    return {
      getContextAttributes: () => ({ colorType: 'unorm8', colorSpace: 'srgb' }),
      getImageData(x: number, y: number, w: number, h: number) {
        const data = new Uint8ClampedArray(w * h * 4)
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
          const source = ((y + j) * canvas.width + x + i) * 4
          const dest = (j * w + i) * 4
          data.set(canvas.pixels.subarray(source, source + 4), dest)
        }
        return new TestImageData(data, w, h)
      },
      putImageData(img: TestImageData, x: number, y: number) {
        if (canvas.pixels.length !== canvas.width * canvas.height * 4) canvas.pixels = new Uint8ClampedArray(canvas.width * canvas.height * 4)
        for (let j = 0; j < img.height; j++) for (let i = 0; i < img.width; i++) {
          const source = (j * img.width + i) * 4
          const dest = ((y + j) * canvas.width + x + i) * 4
          canvas.pixels.set(img.data.subarray(source, source + 4), dest)
        }
      },
      drawImage() { throw new Error('Unexpected Canvas2D flattening in PSD group-map test') },
    }
  }
}
;(globalThis as any).ImageData = TestImageData
;(globalThis as any).document = { createElement: (tag: string) => {
  assert.equal(tag, 'canvas')
  return new TestCanvas()
} }

function sectionDivider(type: 1 | 2 | 3): Uint8Array {
  const block = new Uint8Array(16)
  block.set(new TextEncoder().encode('8BIMlsct'), 0)
  new DataView(block.buffer).setUint32(8, 4)
  new DataView(block.buffer).setUint32(12, type)
  return block
}

const image = new TestCanvas()
image.width = 2
image.height = 2
image.pixels = new Uint8ClampedArray([0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255])

async function decodeFixture(layers: PsdLayerInput[]) {
  const blob = buildPsd(2, 2, layers, image as unknown as HTMLCanvasElement, { format: 'psd', depth: 8 })
  return decodePsd(new Uint8Array(await blob.arrayBuffer()))
}

// Case 1: nested folders Outer > Inner
const nested = await decodeFixture([
  { name: '</Outer>', canvas: image as unknown as HTMLCanvasElement, left: 0, top: 0, opacity: 100, blendMode: 'normal', visible: true, sectionMarker: true, additionalInfo: [sectionDivider(3)] },
  { name: '</Inner>', canvas: image as unknown as HTMLCanvasElement, left: 0, top: 0, opacity: 100, blendMode: 'normal', visible: true, sectionMarker: true, additionalInfo: [sectionDivider(3)] },
  { name: 'Inside inner', canvas: image as unknown as HTMLCanvasElement, left: 0, top: 0, opacity: 100, blendMode: 'normal', visible: true },
  { name: 'Inner', canvas: image as unknown as HTMLCanvasElement, left: 0, top: 0, opacity: 100, blendMode: 'normal', visible: true, sectionMarker: true, additionalInfo: [sectionDivider(1)] },
  { name: 'Inside outer', canvas: image as unknown as HTMLCanvasElement, left: 0, top: 0, opacity: 100, blendMode: 'normal', visible: true },
  { name: 'Outer', canvas: image as unknown as HTMLCanvasElement, left: 0, top: 0, opacity: 100, blendMode: 'normal', visible: true, sectionMarker: true, additionalInfo: [sectionDivider(1)] },
])
assert.equal(nested.layers.length, 2, 'group markers must not become drawable layers')
assert.deepEqual(nested.layers.map(l => l.groupPath), [['Outer', 'Inner'], ['Outer']], 'nested group ancestry reconstructed')

const groups = nested.psdNativeGroups
const byName = new Map<string, PsdNativeGroup>(groups.map(g => [g.name, g]))
assert.equal(byName.size, 2, 'two distinct folders')
const outer = byName.get('Outer')!
const inner = byName.get('Inner')!
assert.equal(outer.parent, null, 'top-level group has no parent')
assert.equal(inner.parent, 'Outer', 'nested group links to parent folder')
assert.deepEqual(inner.children, [0], 'inner group children in stacking order')
assert.deepEqual(outer.children, [1], 'outer group direct children in stacking order')
assert.deepEqual(nested.layers.map(l => l.groupPath), [['Outer', 'Inner'], ['Outer']], 'psdGroupPath retained for provenance alongside native groups')

// Case 2: plain layers, no folders
const flat = await decodeFixture([
  { name: 'A', canvas: image as unknown as HTMLCanvasElement, left: 0, top: 0, opacity: 100, blendMode: 'normal', visible: true },
  { name: 'B', canvas: image as unknown as HTMLCanvasElement, left: 0, top: 0, opacity: 100, blendMode: 'normal', visible: true },
])
assert.deepEqual(flat.layers.map(l => l.groupPath), [[], []], 'ordinary layers have no folder')
assert.deepEqual(flat.psdNativeGroups, [], 'no folders means no native groups')

// Case 3: psdNativeGroups unit logic (deep nesting, stacking order, empty)
const deep = psdNativeGroups(1, [['Outer', 'Mid', 'Deep']])
const d = new Map<string, PsdNativeGroup>(deep.map(g => [g.name, g]))
assert.equal(d.size, 3, 'three nested folders')
assert.equal(d.get('Outer')!.parent, null, 'outermost has no parent')
assert.equal(d.get('Mid')!.parent, 'Outer', 'mid links to outer')
assert.equal(d.get('Deep')!.parent, 'Mid', 'deep links to mid')
assert.deepEqual(d.get('Deep')!.children, [0], 'deep contains the layer')

const stacked = psdNativeGroups(3, [['G'], ['G'], ['G']])
assert.deepEqual(stacked[0].children, [0, 1, 2], 'siblings in stacking order')

assert.deepEqual(psdNativeGroups(2, [[], []]), [], 'no folders means no native groups')

// Case 3: two sibling top-level folders map independently.
const siblings = await decodeFixture([
  { name: '</Right>', canvas: image as unknown as HTMLCanvasElement, left: 0, top: 0, opacity: 100, blendMode: 'normal', visible: true, sectionMarker: true, additionalInfo: [sectionDivider(3)] },
  { name: 'R1', canvas: image as unknown as HTMLCanvasElement, left: 0, top: 0, opacity: 100, blendMode: 'normal', visible: true },
  { name: 'Right', canvas: image as unknown as HTMLCanvasElement, left: 0, top: 0, opacity: 100, blendMode: 'normal', visible: true, sectionMarker: true, additionalInfo: [sectionDivider(1)] },
  { name: '</Left>', canvas: image as unknown as HTMLCanvasElement, left: 0, top: 0, opacity: 100, blendMode: 'normal', visible: true, sectionMarker: true, additionalInfo: [sectionDivider(3)] },
  { name: 'L1', canvas: image as unknown as HTMLCanvasElement, left: 0, top: 0, opacity: 100, blendMode: 'normal', visible: true },
  { name: 'Left', canvas: image as unknown as HTMLCanvasElement, left: 0, top: 0, opacity: 100, blendMode: 'normal', visible: true, sectionMarker: true, additionalInfo: [sectionDivider(1)] },
])
const sibGroups = siblings.psdNativeGroups
assert.equal(sibGroups.length, 2, 'two sibling folders map to two native groups')
assert.ok(sibGroups.every(g => g.parent === null), 'sibling folders are both top-level')
const sibByName = new Map(sibGroups.map(g => [g.name, g]))
assert.deepEqual(sibByName.get('Left')!.children, [1], 'left folder child in stacking order')
assert.deepEqual(sibByName.get('Right')!.children, [0], 'right folder child in stacking order')

console.log('validate-psd-group-map: nested folders map to native groups (exit 0)')

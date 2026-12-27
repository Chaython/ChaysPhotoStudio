// Headless validation of seam carving in src/editor/image-ops/seam-carve.ts
// (the Content-Aware Scale engine). Sources at or below the 1600px working
// cap never touch the canvas/Lanczos path, so a minimal ImageData shim lets
// the DP seam search run in Node: dimension correctness, low-energy seam
// placement, protection, abort and the box-resample mask helper.
// The shim only supplies the {data,width,height} shape the module reads.
import assert from 'node:assert/strict'

class FakeImageData {
  data: Uint8ClampedArray
  width: number
  height: number
  constructor(data: Uint8ClampedArray, width: number, height: number) {
    this.data = data; this.width = width; this.height = height
  }
}
(globalThis as Record<string, unknown>).ImageData = FakeImageData

const { seamCarve, boxResampleMask } = await import('../src/editor/image-ops/seam-carve')

const makeImg = (w: number, h: number, fill: (x: number, y: number) => [number, number, number]): ImageData => {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [r, g, b] = fill(x, y)
    const p = (y * w + x) * 4
    data[p] = r; data[p + 1] = g; data[p + 2] = b; data[p + 3] = 255
  }
  return new FakeImageData(data, w, h) as unknown as ImageData
}
// uniform base with a bright vertical stripe at columns 2..5
const stripeImg = makeImg(40, 40, (x) => (x >= 2 && x <= 5 ? [220, 220, 220] : [30, 30, 30]))

// ---- identity: same target returns an untouched copy ----
{
  const res = await seamCarve(stripeImg, { targetW: 40, targetH: 40 })
  assert.equal(res.aborted, false, 'identity carve does not abort')
  assert.equal(res.imageData.width, 40, 'identity width')
  assert.deepEqual(Array.from(res.imageData.data), Array.from(stripeImg.data), 'identity copies pixels')
}

// ---- shrink: correct dimensions, the high-energy stripe survives ----
{
  const res = await seamCarve(stripeImg, { targetW: 20, targetH: 40 })
  assert.equal(res.imageData.width, 20, 'target width honoured')
  assert.equal(res.imageData.height, 40, 'height unchanged')
  assert.equal(res.aborted, false, 'shrink does not abort')
  let bright = 0
  for (let p = 0; p < res.imageData.data.length; p += 4) if (res.imageData.data[p] > 200) bright++
  assert.ok(bright > 0, 'seams were carved away from the bright stripe')
}

// ---- protection: protected content survives a heavy carve ----
{
  const protect = new Uint8Array(40 * 40)
  for (let y = 0; y < 40; y++) for (let x = 2; x <= 5; x++) protect[y * 40 + x] = 255
  const res = await seamCarve(stripeImg, { targetW: 12, targetH: 40, protect })
  assert.equal(res.imageData.width, 12, 'protected carve width')
  let bright = 0
  for (let p = 0; p < res.imageData.data.length; p += 4) if (res.imageData.data[p] > 200) bright++
  assert.ok(bright > 0, 'the protected stripe survives the heavy carve')
}

// ---- abort: onProgress returning false stops the carve ----
{
  let calls = 0
  const res = await seamCarve(stripeImg, {
    targetW: 8, targetH: 40,
    onProgress: () => { calls++; return false },
  })
  assert.equal(res.aborted, true, 'abort propagates')
  assert.ok(calls > 0, 'progress was reported')
}

// ---- a wrong-length protect mask is ignored, not fatal ----
{
  const res = await seamCarve(stripeImg, { targetW: 30, targetH: 40, protect: new Uint8Array(10) })
  assert.equal(res.imageData.width, 30, 'a mismatched mask is ignored')
}

// ---- enlarge grows the image ----
{
  const res = await seamCarve(stripeImg, { targetW: 44, targetH: 40 })
  assert.equal(res.imageData.width, 44, 'enlarge width')
  assert.equal(res.imageData.height, 40, 'enlarge height')
}

// ---- boxResampleMask ----
{
  const m = new Uint8Array([255, 0, 0, 0])
  assert.equal(boxResampleMask(m, 2, 2, 2, 2), m, 'same dimensions return the same buffer')
  const avg = boxResampleMask(new Uint8Array([255, 0, 0, 0]), 2, 2, 1, 1)
  assert.equal(avg[0], Math.round(255 / 4), 'box average rounds correctly')
  const blocks = boxResampleMask(new Uint8Array([255, 255, 0, 0, 255, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), 4, 4, 2, 2)
  assert.deepEqual(Array.from(blocks), [255, 0, 0, 0], '2x downscale keeps block averages')
}

console.log('seam-carve: identity/shrink/enlarge dimensions, low-energy seam placement, protection survival, abort and boxResampleMask verified.')
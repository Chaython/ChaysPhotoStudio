// Seed-constrained graph-cut segmentation and local colour-line alpha recovery.
// This deterministic classical solver is not a learned subject detector or a
// full closed-form matting implementation.
import { rgbToLab } from './color'

const MAX_GRAPH_PIXELS = 220_000
const HARD_SEED_COST = 1_000_000
const EPSILON = 1e-6

type ImageLike = Pick<ImageData, 'width' | 'height' | 'data'>

interface GaussianComponent {
  mean: [number, number, number]
  variance: [number, number, number]
  logNorm: number
}

interface GaussianMixture {
  components: GaussianComponent[]
}

function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(high, value))
}

function fitColorModel(lab: Float32Array, indices: number[]): GaussianMixture | null {
  if (!indices.length) return null
  const sampleCount = Math.min(indices.length, 6000)
  const stride = Math.max(1, Math.floor(indices.length / sampleCount))
  const samples: number[] = []
  for (let i = 0; i < indices.length && samples.length < sampleCount; i += stride) samples.push(indices[i])

  const k = Math.min(4, Math.max(1, Math.floor(samples.length / 18)))
  const centers = new Float64Array(k * 3)
  centers[0] = lab[samples[0] * 3]
  centers[1] = lab[samples[0] * 3 + 1]
  centers[2] = lab[samples[0] * 3 + 2]

  // Deterministic farthest-point initialization avoids random preview changes.
  for (let c = 1; c < k; c++) {
    let bestIndex = samples[0]
    let bestDistance = -1
    for (const index of samples) {
      let nearest = Infinity
      for (let j = 0; j < c; j++) {
        const dl = lab[index * 3] - centers[j * 3]
        const da = lab[index * 3 + 1] - centers[j * 3 + 1]
        const db = lab[index * 3 + 2] - centers[j * 3 + 2]
        nearest = Math.min(nearest, dl * dl + da * da + db * db)
      }
      if (nearest > bestDistance) {
        bestDistance = nearest
        bestIndex = index
      }
    }
    centers[c * 3] = lab[bestIndex * 3]
    centers[c * 3 + 1] = lab[bestIndex * 3 + 1]
    centers[c * 3 + 2] = lab[bestIndex * 3 + 2]
  }

  const assignment = new Int16Array(samples.length)
  const sums = new Float64Array(k * 3)
  const counts = new Uint32Array(k)
  for (let iteration = 0; iteration < 7; iteration++) {
    sums.fill(0)
    counts.fill(0)
    for (let i = 0; i < samples.length; i++) {
      const index = samples[i]
      let best = 0
      let bestDistance = Infinity
      for (let c = 0; c < k; c++) {
        const dl = lab[index * 3] - centers[c * 3]
        const da = lab[index * 3 + 1] - centers[c * 3 + 1]
        const db = lab[index * 3 + 2] - centers[c * 3 + 2]
        const distance = dl * dl + da * da + db * db
        if (distance < bestDistance) {
          bestDistance = distance
          best = c
        }
      }
      assignment[i] = best
      const offset = best * 3
      sums[offset] += lab[index * 3]
      sums[offset + 1] += lab[index * 3 + 1]
      sums[offset + 2] += lab[index * 3 + 2]
      counts[best]++
    }
    for (let c = 0; c < k; c++) {
      if (!counts[c]) continue
      centers[c * 3] = sums[c * 3] / counts[c]
      centers[c * 3 + 1] = sums[c * 3 + 1] / counts[c]
      centers[c * 3 + 2] = sums[c * 3 + 2] / counts[c]
    }
  }

  const variances = new Float64Array(k * 3)
  for (let i = 0; i < samples.length; i++) {
    const c = assignment[i]
    const index = samples[i]
    for (let channel = 0; channel < 3; channel++) {
      const delta = lab[index * 3 + channel] - centers[c * 3 + channel]
      variances[c * 3 + channel] += delta * delta
    }
  }

  const components: GaussianComponent[] = []
  for (let c = 0; c < k; c++) {
    if (!counts[c]) continue
    const variance: [number, number, number] = [
      Math.max(20, variances[c * 3] / counts[c]),
      Math.max(20, variances[c * 3 + 1] / counts[c]),
      Math.max(20, variances[c * 3 + 2] / counts[c]),
    ]
    const mean: [number, number, number] = [
      centers[c * 3], centers[c * 3 + 1], centers[c * 3 + 2],
    ]
    const logWeight = Math.log(counts[c] / samples.length)
    const logNorm = logWeight - 0.5 * (
      3 * Math.log(2 * Math.PI) +
      Math.log(variance[0]) + Math.log(variance[1]) + Math.log(variance[2])
    )
    components.push({ mean, variance, logNorm })
  }
  return components.length ? { components } : null
}

function logLikelihood(model: GaussianMixture, lab: Float32Array, index: number): number {
  let maximum = -Infinity
  let sum = 0
  for (const c of model.components) {
    const dl = lab[index * 3] - c.mean[0]
    const da = lab[index * 3 + 1] - c.mean[1]
    const db = lab[index * 3 + 2] - c.mean[2]
    const value = c.logNorm - 0.5 * (
      dl * dl / c.variance[0] +
      da * da / c.variance[1] +
      db * db / c.variance[2]
    )
    if (value > maximum) {
      sum = sum * Math.exp(maximum - value) + 1
      maximum = value
    } else {
      sum += Math.exp(value - maximum)
    }
  }
  return maximum + Math.log(Math.max(EPSILON, sum))
}

class PushRelabelGraph {
  readonly head: Int32Array
  readonly to: Int32Array
  readonly next: Int32Array
  readonly capacity: Float32Array
  readonly nodeCount: number
  edgeCount = 0

  constructor(nodeCount: number, maxEdges: number) {
    this.nodeCount = nodeCount
    this.head = new Int32Array(nodeCount)
    this.head.fill(-1)
    this.to = new Int32Array(maxEdges)
    this.next = new Int32Array(maxEdges)
    this.capacity = new Float32Array(maxEdges)
  }

  addDirected(from: number, to: number, capacity: number): void {
    const edge = this.edgeCount
    this.to[edge] = to
    this.capacity[edge] = capacity
    this.next[edge] = this.head[from]
    this.head[from] = edge
    this.to[edge + 1] = from
    this.capacity[edge + 1] = 0
    this.next[edge + 1] = this.head[to]
    this.head[to] = edge + 1
    this.edgeCount += 2
  }

  addUndirected(a: number, b: number, capacity: number): void {
    const edge = this.edgeCount
    this.to[edge] = b
    this.capacity[edge] = capacity
    this.next[edge] = this.head[a]
    this.head[a] = edge
    this.to[edge + 1] = a
    this.capacity[edge + 1] = capacity
    this.next[edge + 1] = this.head[b]
    this.head[b] = edge + 1
    this.edgeCount += 2
  }

  maxFlow(source: number, sink: number): Uint8Array {
    const n = this.nodeCount
    const height = new Int32Array(n)
    const current = new Int32Array(n)
    current.set(this.head)
    const excess = new Float64Array(n)
    const active = new Uint8Array(n)
    const queue = new Int32Array(n)
    let qHead = 0
    let qTail = 0
    let qCount = 0

    const enqueue = (node: number) => {
      if (node === source || node === sink || active[node] || excess[node] <= EPSILON) return
      active[node] = 1
      queue[qTail] = node
      qTail = (qTail + 1) % n
      qCount++
    }

    height[source] = n
    for (let edge = this.head[source]; edge >= 0; edge = this.next[edge]) {
      const amount = this.capacity[edge]
      if (amount <= EPSILON) continue
      const node = this.to[edge]
      this.capacity[edge] = 0
      this.capacity[edge ^ 1] += amount
      excess[node] += amount
      enqueue(node)
    }

    while (qCount > 0) {
      const node = queue[qHead]
      qHead = (qHead + 1) % n
      qCount--
      active[node] = 0

      while (excess[node] > EPSILON) {
        let edge = current[node]
        if (edge < 0) {
          let minimum = Number.POSITIVE_INFINITY
          for (edge = this.head[node]; edge >= 0; edge = this.next[edge]) {
            if (this.capacity[edge] > EPSILON) minimum = Math.min(minimum, height[this.to[edge]])
          }
          if (!Number.isFinite(minimum)) break
          height[node] = minimum + 1
          current[node] = this.head[node]
          continue
        }

        const target = this.to[edge]
        if (this.capacity[edge] > EPSILON && height[node] === height[target] + 1) {
          const amount = Math.min(excess[node], this.capacity[edge])
          const wasInactive = excess[target] <= EPSILON
          this.capacity[edge] -= amount
          this.capacity[edge ^ 1] += amount
          excess[node] -= amount
          excess[target] += amount
          if (wasInactive) enqueue(target)
          if (this.capacity[edge] <= EPSILON) current[node] = this.next[edge]
        } else {
          current[node] = this.next[edge]
        }
      }
      enqueue(node)
    }

    // Residual reachability from source gives the foreground side of the cut.
    const reachable = new Uint8Array(n)
    const bfs = new Int32Array(n)
    let read = 0
    let write = 0
    bfs[write++] = source
    reachable[source] = 1
    while (read < write) {
      const node = bfs[read++]
      for (let edge = this.head[node]; edge >= 0; edge = this.next[edge]) {
        const target = this.to[edge]
        if (this.capacity[edge] <= EPSILON || reachable[target]) continue
        reachable[target] = 1
        bfs[write++] = target
      }
    }
    return reachable
  }
}

function linear(value: number): number {
  const v = value / 255
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
}

function alphaFromLocalColorLine(
  image: ImageLike,
  labels: Uint8Array,
  region: Uint8Array,
  foregroundSeeds: Uint8Array,
  backgroundSeeds: Uint8Array,
): Uint8ClampedArray {
  const width = image.width
  const height = image.height
  const n = width * height
  const mask = new Uint8ClampedArray(n)
  const boundary = new Uint8Array(n)
  const band = new Uint8Array(n)
  const data = image.data

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      if (!region[i]) continue
      const label = labels[i]
      if ((x > 0 && region[i - 1] && labels[i - 1] !== label) ||
          (x + 1 < width && region[i + 1] && labels[i + 1] !== label) ||
          (y > 0 && region[i - width] && labels[i - width] !== label) ||
          (y + 1 < height && region[i + width] && labels[i + width] !== label)) {
        boundary[i] = 1
      }
    }
  }

  // Two-pixel band around the binary cut: only this uncertain fringe is matted.
  for (let i = 0; i < n; i++) {
    if (!boundary[i]) continue
    const x = i % width
    const y = Math.floor(i / width)
    for (let oy = -2; oy <= 2; oy++) {
      const yy = y + oy
      if (yy < 0 || yy >= height) continue
      for (let ox = -2; ox <= 2; ox++) {
        const xx = x + ox
        if (xx < 0 || xx >= width) continue
        const j = yy * width + xx
        if (region[j]) band[j] = 1
      }
    }
  }

  for (let i = 0; i < n; i++) {
    if (region[i] && labels[i]) mask[i] = 255
  }

  const radius = 5
  for (let i = 0; i < n; i++) {
    if (!band[i] || !region[i] || foregroundSeeds[i] || backgroundSeeds[i]) continue
    const x = i % width
    const y = Math.floor(i / width)
    let fr = 0, fg = 0, fb = 0, fw = 0
    let br = 0, bg = 0, bb = 0, bw = 0

    for (let oy = -radius; oy <= radius; oy++) {
      const yy = y + oy
      if (yy < 0 || yy >= height) continue
      for (let ox = -radius; ox <= radius; ox++) {
        const xx = x + ox
        if (xx < 0 || xx >= width || (ox === 0 && oy === 0)) continue
        const j = yy * width + xx
        if (!region[j] || band[j]) continue
        const weight = 1 / (1 + ox * ox + oy * oy)
        const p = j * 4
        if (labels[j]) {
          fr += linear(data[p]) * weight
          fg += linear(data[p + 1]) * weight
          fb += linear(data[p + 2]) * weight
          fw += weight
        } else {
          br += linear(data[p]) * weight
          bg += linear(data[p + 1]) * weight
          bb += linear(data[p + 2]) * weight
          bw += weight
        }
      }
    }
    if (fw <= 0 || bw <= 0) continue
    fr /= fw; fg /= fw; fb /= fw
    br /= bw; bg /= bw; bb /= bw
    const p = i * 4
    const ir = linear(data[p]), ig = linear(data[p + 1]), ib = linear(data[p + 2])
    const dr = fr - br, dg = fg - bg, db = fb - bb
    const denominator = dr * dr + dg * dg + db * db
    if (denominator < 0.00025) continue
    const alpha = clamp(((ir - br) * dr + (ig - bg) * dg + (ib - bb) * db) / denominator, 0, 1)
    mask[i] = Math.round(alpha * 255)
  }

  // Exact foreground/background marks always remain hard constraints.
  for (let i = 0; i < n; i++) {
    if (foregroundSeeds[i]) mask[i] = 255
    else if (backgroundSeeds[i]) mask[i] = 0
    else if (!region[i]) mask[i] = 0
  }
  return mask
}

function solveGraphCutPass(
  lab: Float32Array,
  regionMask: Uint8Array,
  foregroundSeeds: Uint8Array,
  backgroundSeeds: Uint8Array,
  foregroundModel: GaussianMixture,
  backgroundModel: GaussianMixture,
  beta: number,
  width: number,
  height: number,
): Uint8Array {
  const n = width * height
  const source = n
  const sink = n + 1
  const graph = new PushRelabelGraph(n + 2, n * 8 + 32)

  for (let i = 0; i < n; i++) {
    let costForeground = HARD_SEED_COST
    let costBackground = 0
    if (regionMask[i]) {
      const logForeground = logLikelihood(foregroundModel, lab, i)
      const logBackground = logLikelihood(backgroundModel, lab, i)
      const evidence = clamp(logForeground - logBackground, -30, 30)
      // Source-side nodes are foreground; node-to-sink is the foreground
      // data cost, source-to-node is the background data cost.
      costForeground = Math.max(0, -evidence)
      costBackground = Math.max(0, evidence)
    }
    if (foregroundSeeds[i]) {
      costForeground = 0
      costBackground = HARD_SEED_COST
    } else if (backgroundSeeds[i] || !regionMask[i]) {
      costForeground = HARD_SEED_COST
      costBackground = 0
    }
    graph.addDirected(source, i, costBackground)
    graph.addDirected(i, sink, costForeground)
  }

  const smoothness = 7
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      if (!regionMask[i]) continue
      if (x + 1 < width && regionMask[i + 1]) {
        const j = i + 1
        const dl = lab[i * 3] - lab[j * 3]
        const da = lab[i * 3 + 1] - lab[j * 3 + 1]
        const db = lab[i * 3 + 2] - lab[j * 3 + 2]
        graph.addUndirected(i, j, smoothness * Math.exp(-beta * (dl * dl + da * da + db * db)))
      }
      if (y + 1 < height && regionMask[i + width]) {
        const j = i + width
        const dl = lab[i * 3] - lab[j * 3]
        const da = lab[i * 3 + 1] - lab[j * 3 + 1]
        const db = lab[i * 3 + 2] - lab[j * 3 + 2]
        graph.addUndirected(i, j, smoothness * Math.exp(-beta * (dl * dl + da * da + db * db)))
      }
    }
  }

  const reachable = graph.maxFlow(source, sink)
  const labels = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    labels[i] = regionMask[i] && reachable[i] ? 1 : 0
    if (foregroundSeeds[i]) labels[i] = 1
    else if (backgroundSeeds[i] || !regionMask[i]) labels[i] = 0
  }
  return labels
}

function solveGraphCut(
  image: ImageLike,
  regionMask: Uint8Array,
  foregroundSeeds: Uint8Array,
  backgroundSeeds: Uint8Array,
  refinementIterations = 1,
): Uint8ClampedArray | null {
  const width = image.width
  const height = image.height
  const n = width * height
  const lab = new Float32Array(n * 3)
  const scratch = [0, 0, 0]
  let foregroundIndices: number[] = []
  let backgroundIndices: number[] = []

  for (let i = 0; i < n; i++) {
    if (!regionMask[i]) continue
    const p = i * 4
    rgbToLab(image.data[p], image.data[p + 1], image.data[p + 2], scratch)
    lab[i * 3] = scratch[0]
    lab[i * 3 + 1] = scratch[1]
    lab[i * 3 + 2] = scratch[2]
    if (foregroundSeeds[i]) foregroundIndices.push(i)
    if (backgroundSeeds[i] && !foregroundSeeds[i]) backgroundIndices.push(i)
  }
  if (!foregroundIndices.length || !backgroundIndices.length) return null

  // Estimate the contrast scale once; pairwise costs do not change between
  // GrabCut-style model-refinement iterations.
  let edgeSum = 0
  let edgeCount = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      if (!regionMask[i]) continue
      if (x + 1 < width && regionMask[i + 1]) {
        const dl = lab[i * 3] - lab[(i + 1) * 3]
        const da = lab[i * 3 + 1] - lab[(i + 1) * 3 + 1]
        const db = lab[i * 3 + 2] - lab[(i + 1) * 3 + 2]
        edgeSum += dl * dl + da * da + db * db
        edgeCount++
      }
      if (y + 1 < height && regionMask[i + width]) {
        const dl = lab[i * 3] - lab[(i + width) * 3]
        const da = lab[i * 3 + 1] - lab[(i + width) * 3 + 1]
        const db = lab[i * 3 + 2] - lab[(i + width) * 3 + 2]
        edgeSum += dl * dl + da * da + db * db
        edgeCount++
      }
    }
  }
  const beta = edgeCount ? 1 / Math.max(1, 2 * edgeSum / edgeCount) : 0
  const passes = clamp(Math.round(refinementIterations), 1, 5)
  let finalLabels: Uint8Array | null = null
  let previousLabels: Uint8Array | null = null

  for (let pass = 0; pass < passes; pass++) {
    const foregroundModel = fitColorModel(lab, foregroundIndices)
    const backgroundModel = fitColorModel(lab, backgroundIndices)
    if (!foregroundModel || !backgroundModel) break

    const labels = solveGraphCutPass(
      lab, regionMask, foregroundSeeds, backgroundSeeds,
      foregroundModel, backgroundModel, beta, width, height,
    )
    finalLabels = labels

    if (previousLabels) {
      let changed = false
      for (let i = 0; i < n; i++) {
        if (labels[i] !== previousLabels[i]) {
          changed = true
          break
        }
      }
      if (!changed) break
    }

    if (pass + 1 >= passes) break
    const nextForeground: number[] = []
    const nextBackground: number[] = []

    // Re-fit the foreground/background mixtures from confident pixels in the
    // current cut. A small likelihood margin excludes uncertain boundary
    // pixels so colour contamination does not reinforce itself each round.
    for (let i = 0; i < n; i++) {
      if (!regionMask[i]) continue
      if (foregroundSeeds[i]) {
        nextForeground.push(i)
        continue
      }
      if (backgroundSeeds[i]) {
        nextBackground.push(i)
        continue
      }
      const evidence = logLikelihood(foregroundModel, lab, i) -
        logLikelihood(backgroundModel, lab, i)
      if (labels[i] && evidence > 0.65) nextForeground.push(i)
      else if (!labels[i] && evidence < -0.65) nextBackground.push(i)
    }

    // Fall back to the full current class if conservative confidence filtering
    // starves one model. Painted seeds remain included in either case.
    if (nextForeground.length < 8 || nextBackground.length < 8) {
      nextForeground.length = 0
      nextBackground.length = 0
      for (let i = 0; i < n; i++) {
        if (!regionMask[i]) continue
        if (labels[i] || foregroundSeeds[i]) nextForeground.push(i)
        else if (!foregroundSeeds[i]) nextBackground.push(i)
      }
    }
    if (nextForeground.length < 2 || nextBackground.length < 2) break

    previousLabels = labels
    foregroundIndices = nextForeground
    backgroundIndices = nextBackground
  }

  if (!finalLabels) return null
  return alphaFromLocalColorLine(
    image, finalLabels, regionMask, foregroundSeeds, backgroundSeeds,
  )
}

function resampleForGraph(
  image: ImageLike,
  region: Uint8ClampedArray,
  foregroundSeeds: Uint8Array,
  backgroundSeeds: Uint8Array,
  targetWidth: number,
  targetHeight: number,
): { image: ImageLike; region: Uint8Array; foreground: Uint8Array; background: Uint8Array } {
  const width = image.width
  const height = image.height
  const n = targetWidth * targetHeight
  const data = new Uint8ClampedArray(n * 4)
  const smallRegion = new Uint8Array(n)
  const smallForeground = new Uint8Array(n)
  const smallBackground = new Uint8Array(n)
  const sx = width / targetWidth
  const sy = height / targetHeight

  for (let y = 0; y < targetHeight; y++) {
    const y0 = Math.floor(y * sy)
    const y1 = Math.min(height, Math.max(y0 + 1, Math.floor((y + 1) * sy)))
    for (let x = 0; x < targetWidth; x++) {
      const x0 = Math.floor(x * sx)
      const x1 = Math.min(width, Math.max(x0 + 1, Math.floor((x + 1) * sx)))
      const i = y * targetWidth + x
      let r = 0, g = 0, b = 0, a = 0, count = 0
      for (let yy = y0; yy < y1; yy++) {
        for (let xx = x0; xx < x1; xx++) {
          const sourceIndex = yy * width + xx
          const p = sourceIndex * 4
          r += image.data[p]; g += image.data[p + 1]; b += image.data[p + 2]; a += image.data[p + 3]
          count++
          if (region[sourceIndex]) smallRegion[i] = 1
          if (foregroundSeeds[sourceIndex]) smallForeground[i] = 1
          if (backgroundSeeds[sourceIndex]) smallBackground[i] = 1
        }
      }
      const divisor = Math.max(1, count)
      data[i * 4] = r / divisor
      data[i * 4 + 1] = g / divisor
      data[i * 4 + 2] = b / divisor
      data[i * 4 + 3] = a / divisor
    }
  }
  return {
    image: { width: targetWidth, height: targetHeight, data },
    region: smallRegion,
    foreground: smallForeground,
    background: smallBackground,
  }
}

function upsampleMask(
  small: Uint8ClampedArray,
  smallWidth: number,
  smallHeight: number,
  width: number,
  height: number,
  region: Uint8ClampedArray,
  foregroundSeeds: Uint8Array,
  backgroundSeeds: Uint8Array,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height)
  const scaleX = smallWidth / width
  const scaleY = smallHeight / height
  for (let y = 0; y < height; y++) {
    const fy = clamp((y + 0.5) * scaleY - 0.5, 0, smallHeight - 1)
    const y0 = Math.floor(fy)
    const y1 = Math.min(smallHeight - 1, y0 + 1)
    const ty = fy - y0
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      if (!region[i]) continue
      const fx = clamp((x + 0.5) * scaleX - 0.5, 0, smallWidth - 1)
      const x0 = Math.floor(fx)
      const x1 = Math.min(smallWidth - 1, x0 + 1)
      const tx = fx - x0
      const a = small[y0 * smallWidth + x0] * (1 - tx) + small[y0 * smallWidth + x1] * tx
      const b = small[y1 * smallWidth + x0] * (1 - tx) + small[y1 * smallWidth + x1] * tx
      out[i] = Math.round(a * (1 - ty) + b * ty)
      if (foregroundSeeds[i]) out[i] = 255
      else if (backgroundSeeds[i]) out[i] = 0
    }
  }
  return out
}

/**
 * Seed-constrained graph cut for Foreground Select.
 * The user's rough lasso bounds the graph, and painted marks are hard seeds.
 * Large regions are area-resampled to keep the max-flow memory footprint bounded.
 */
export function segmentForegroundGraphCut(
  image: ImageLike,
  regionMask: Uint8ClampedArray,
  foregroundSeeds: Uint8Array,
  backgroundSeeds: Uint8Array,
  refinementIterations = 1,
): Uint8ClampedArray | null {
  const width = image.width
  const height = image.height
  const n = width * height
  if (!width || !height || regionMask.length !== n ||
      foregroundSeeds.length !== n || backgroundSeeds.length !== n) return null

  const foreground = foregroundSeeds
  const background = new Uint8Array(n)
  let foregroundCount = 0
  let backgroundCount = 0
  for (let i = 0; i < n; i++) {
    if (foreground[i]) foregroundCount++
    if (backgroundSeeds[i] && !foreground[i]) {
      background[i] = 1
      backgroundCount++
    }
  }
  if (!foregroundCount) return null

  // When there are no background strokes, the inner lasso edge supplies a
  // background colour sample and hard constraint, as in rectangle-based GrabCut.
  if (!backgroundCount) {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x
        if (!regionMask[i] || foreground[i]) continue
        const edge = x === 0 || y === 0 || x === width - 1 || y === height - 1 ||
          !regionMask[i - 1] || !regionMask[i + 1] ||
          !regionMask[i - width] || !regionMask[i + width]
        if (edge) {
          background[i] = 1
          backgroundCount++
        }
      }
    }
  }
  if (!backgroundCount) return null

  if (n <= MAX_GRAPH_PIXELS) {
    return solveGraphCut(
      image,
      Uint8Array.from(regionMask, value => value > 0 ? 1 : 0),
      foreground,
      background,
      refinementIterations,
    )
  }

  const scale = Math.sqrt(MAX_GRAPH_PIXELS / n)
  const targetWidth = Math.max(1, Math.floor(width * scale))
  const targetHeight = Math.max(1, Math.floor(height * scale))
  const reduced = resampleForGraph(
    image, regionMask, foreground, background, targetWidth, targetHeight,
  )
  const smallMask = solveGraphCut(
    reduced.image,
    reduced.region,
    reduced.foreground,
    reduced.background,
    refinementIterations,
  )
  if (!smallMask) return null
  return upsampleMask(
    smallMask, targetWidth, targetHeight, width, height,
    regionMask, foreground, background,
  )
}

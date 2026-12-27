// Headless validation of face extraction in
// src/editor/engine/path-face-extract.ts — parity line 118 follow-through.
import assert from "node:assert/strict"
import { extractFaces } from "../src/editor/engine/path-face-extract"

function area(face: Array<{ x: number; y: number }>): number {
  let sum = 0
  for (let i = 0; i < face.length; i++) {
    const a = face[i], b = face[(i + 1) % face.length]
    sum += a.x * b.y - b.x * a.y
  }
  return sum / 2
}

const squareA = [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }]
const squareB = [{ x: 1, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 2 }, { x: 1, y: 2 }]

// --- two overlapping squares: three bounded faces ---
{
  const faces = extractFaces([squareA, squareB])
  assert.strictEqual(faces.length, 3, "three bounded faces")
  const total = faces.reduce((sum, f) => sum + area(f), 0)
  assert.ok(Math.abs(total - 6) < 1e-9, "face areas sum to the union (6)")
  const overlap = faces.find(f => Math.abs(area(f) - 2) < 1e-9)
  assert.ok(overlap, "one face is the overlap")
  assert.strictEqual(overlap!.length, 4, "overlap is a quad")
}

// --- disjoint squares: one face each ---
{
  const far = [{ x: 5, y: 5 }, { x: 6, y: 5 }, { x: 6, y: 6 }, { x: 5, y: 6 }]
  const faces = extractFaces([squareA, far])
  assert.strictEqual(faces.length, 2, "two separate faces")
  const total = faces.reduce((sum, f) => sum + area(f), 0)
  assert.ok(Math.abs(total - 5) < 1e-9, "areas 4 + 1")
}

// --- single square: one face ---
{
  const faces = extractFaces([squareA])
  assert.strictEqual(faces.length, 1)
  assert.ok(Math.abs(area(faces[0]) - 4) < 1e-9)
}

// --- guards ---
{
  assert.deepStrictEqual(extractFaces([]), [], "no polylines")
  assert.deepStrictEqual(extractFaces([[{ x: 0, y: 0 }, { x: 1, y: 1 }]]), [], "open pair skipped")
}

console.log("face extraction: overlap/divided faces, disjoint, single and guards verified.")

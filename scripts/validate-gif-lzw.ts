// Headless validation of the pure GIF LZW codec in
// src/editor/animation/gif-lzw.ts — parity line 210 follow-through.
import assert from "node:assert/strict"
import { lzwEncodeGif, lzwDecodeGif } from "../src/editor/animation/gif-lzw"

const roundTrip = (indices: number[]): number[] =>
  Array.from(lzwDecodeGif(lzwEncodeGif(Uint8Array.from(indices))))

// --- simple sequences ---
assert.deepStrictEqual(roundTrip([0, 1, 2, 0, 1, 2, 0, 1, 2]), [0, 1, 2, 0, 1, 2, 0, 1, 2])
assert.deepStrictEqual(roundTrip([5]), [5], "single index")
assert.deepStrictEqual(roundTrip([]), [], "empty stream")

// --- repeated pattern compresses and round-trips ---
{
  const pattern: number[] = []
  for (let i = 0; i < 200; i++) pattern.push(i % 2)
  assert.deepStrictEqual(roundTrip(pattern), pattern)
}

// --- long random stream crosses code-width growth and the table reset ---
{
  let seed = 12345
  const indices: number[] = []
  for (let i = 0; i < 6000; i++) {
    seed = (seed * 1103515245 + 12345) % 2147483648
    indices.push(seed % 256)
  }
  assert.deepStrictEqual(roundTrip(indices), indices, "random round trip")
}

// --- encoder emits a clear+EOI tail for empty input ---
{
  const bytes = lzwEncodeGif(new Uint8Array())
  assert.ok(bytes.length > 0, "empty still encodes")
  assert.deepStrictEqual(Array.from(lzwDecodeGif(bytes)), [], "empty decodes empty")
}

console.log("gif lzw: round trips across simple, repeated, growth and reset paths verified.")

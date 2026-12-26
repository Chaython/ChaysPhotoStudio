// Headless Kiwi runtime regression test (formats/kiwi-runtime.ts).
// Synthesizes a binary schema + message and decodes them back.
import assert from 'node:assert/strict'
import { decodeKiwiBinarySchema, decodeKiwiMessage } from '../src/editor/formats/kiwi-runtime'

// ---- fixture encoders (mirror the documented Kiwi wire format) ----
function varUint(n: number | bigint): number[] {
  let v = typeof n === 'bigint' ? n : BigInt(n >>> 0)
  const out: number[] = []
  for (;;) {
    const b = Number(v & BigInt(127))
    v >>= BigInt(7)
    if (v === BigInt(0)) { out.push(b); break }
    out.push(b | 128)
  }
  return out
}
function varInt(n: number): number[] {
  return varUint(((n << 1) ^ (n >> 31)) >>> 0)
}
function varFloat(x: number): number[] {
  const buf = new ArrayBuffer(4)
  const dv = new DataView(buf)
  dv.setFloat32(0, x, true)
  const bits = dv.getUint32(0, true)
  if (bits === 0) return [0]
  const rot = ((bits >>> 23) | (bits << 9)) >>> 0
  return [rot & 255, (rot >>> 8) & 255, (rot >>> 16) & 255, (rot >>> 24) & 255]
}
function strBytes(s: string): number[] {
  const out: number[] = []
  for (const ch of s) {
    const cp = ch.codePointAt(0)!
    if (cp < 0x80) out.push(cp)
    else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 63))
    else if (cp < 0x10000) out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63))
    else out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63))
  }
  out.push(0)
  return out
}

// Schema: ENUM Color (red/green/blue), STRUCT Point (x,y:int label:string tags:string[]),
// MESSAGE Message (id:uint color:Color point:Point flag:bool ratio:float data:byte[] big:uint64 small:int64).
function schemaBytes(): number[] {
  const out: number[] = [...varUint(3)]
  out.push(...strBytes('Color'), 0, ...varUint(3))
  out.push(...strBytes('red'), ...varInt(0), 0, ...varUint(0))
  out.push(...strBytes('green'), ...varInt(0), 0, ...varUint(1))
  out.push(...strBytes('blue'), ...varInt(0), 0, ...varUint(2))
  out.push(...strBytes('Point'), 1, ...varUint(4))
  out.push(...strBytes('x'), ...varInt(-3), 0, ...varUint(0))
  out.push(...strBytes('y'), ...varInt(-3), 0, ...varUint(0))
  out.push(...strBytes('label'), ...varInt(-6), 0, ...varUint(0))
  out.push(...strBytes('tags'), ...varInt(-6), 1, ...varUint(0))
  out.push(...strBytes('Message'), 2, ...varUint(8))
  out.push(...strBytes('id'), ...varInt(-4), 0, ...varUint(1))
  out.push(...strBytes('color'), ...varInt(0), 0, ...varUint(2))
  out.push(...strBytes('point'), ...varInt(1), 0, ...varUint(3))
  out.push(...strBytes('flag'), ...varInt(-1), 0, ...varUint(4))
  out.push(...strBytes('ratio'), ...varInt(-5), 0, ...varUint(5))
  out.push(...strBytes('data'), ...varInt(-2), 1, ...varUint(6))
  out.push(...strBytes('big'), ...varInt(-8), 0, ...varUint(7))
  out.push(...strBytes('small'), ...varInt(-7), 0, ...varUint(8))
  return out
}

const schema = decodeKiwiBinarySchema(new Uint8Array(schemaBytes()))
assert.equal(schema.definitions.length, 3, 'three definitions decode')
assert.deepEqual(schema.definitions.map(d => [d.name, d.kind]), [['Color', 'ENUM'], ['Point', 'STRUCT'], ['Message', 'MESSAGE']], 'names and kinds decode')
const color = schema.definitions[0]
assert.deepEqual(color.fields.map(f => [f.name, f.value, f.type]), [['red', 0, null], ['green', 1, null], ['blue', 2, null]], 'enum fields keep names and values, no type')
const point = schema.definitions[1]
assert.deepEqual(point.fields.map(f => [f.name, f.type, f.isArray]), [['x', 'int', false], ['y', 'int', false], ['label', 'string', false], ['tags', 'string', true]], 'struct field types and array flags decode')
const message = schema.definitions[2]
assert.deepEqual(message.fields.map(f => [f.name, f.type, f.isArray, f.value]), [['id', 'uint', false, 1], ['color', 'Color', false, 2], ['point', 'Point', false, 3], ['flag', 'bool', false, 4], ['ratio', 'float', false, 5], ['data', 'byte', true, 6], ['big', 'uint64', false, 7], ['small', 'int64', false, 8]], 'message field table decodes')
console.log('kiwi schema decode passed')

// Message payload: id=42, color=blue(2), point{x:-5,y:10,label:'hi',tags:['a','b']}, flag=true,
// ratio=1.5, data=[1,2,3], big=2^53-1, small=-5.
const payload: number[] = [
  ...varUint(1), ...varUint(42),
  ...varUint(2), ...varUint(2),
  ...varUint(3),
  ...varInt(-5), ...varUint(20), ...strBytes('hi'), ...varUint(2), ...strBytes('a'), ...strBytes('b'),
  ...varUint(4), 1,
  ...varUint(5), ...varFloat(1.5),
  ...varUint(6), ...varUint(3), 1, 2, 3,
  ...varUint(7), ...varUint(BigInt('9007199254740991')),
  ...varUint(8), ...varUint(9),
  0,
]
const decoded = decodeKiwiMessage(schema, new Uint8Array(payload), 'Message')
assert.equal(decoded.id, 42, 'uint field decodes')
assert.equal(decoded.color, 'blue', 'enum field resolves to its name')
assert.deepEqual(decoded.point, { x: -5, y: 10, label: 'hi', tags: ['a', 'b'] }, 'struct field decodes with int/string/string[] fields')
assert.equal(decoded.flag, true, 'bool field decodes')
assert.equal(decoded.ratio, 1.5, 'float field decodes')
assert.deepEqual([...decoded.data], [1, 2, 3], 'byte-array field decodes raw bytes')
assert.equal(decoded.big, 9007199254740991, 'uint64 within safe range decodes as number')
assert.equal(decoded.small, -5, 'int64 zigzag decodes negative')
console.log('kiwi message decode passed')

// Unknown enum value falls back to the raw number.
const enumPayload: number[] = [...varUint(2), ...varUint(7), 0]
const enumDecoded = decodeKiwiMessage(schema, new Uint8Array(enumPayload), 'Message')
assert.equal(enumDecoded.color, 7, 'unknown enum value stays numeric')
console.log('kiwi enum fallback passed')

// Guards.
assert.throws(() => decodeKiwiBinarySchema(new Uint8Array([255])), /Truncated Kiwi data/, 'truncated schema throws')
assert.throws(() => decodeKiwiBinarySchema(new Uint8Array([1, ...strBytes('X'), 5])), /Invalid Kiwi definition kind/, 'invalid kind byte throws')
assert.throws(() => decodeKiwiMessage(schema, new Uint8Array([99]), 'Message'), /unknown field id 99/, 'unknown message field id throws')
assert.throws(() => decodeKiwiMessage({ definitions: [] }, new Uint8Array([0]), 'Message'), /no root message/, 'schema without a root message throws')
assert.throws(() => decodeKiwiMessage(schema, new Uint8Array([...varUint(3), ...varInt(0), ...varInt(0), ...strBytes(''), ...varUint(10000001)]), 'Message'), /Kiwi array is too large/, 'oversized array count throws')
console.log('kiwi guards passed')

console.log('validate-kiwi-runtime: all checks passed')
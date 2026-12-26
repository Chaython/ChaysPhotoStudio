// Headless validation of the native tool host in
// src/editor/plugins/native-host.ts: with a minimal window stub and no
// chaysPhotoStudio bridge, the info/list calls no-op and the run/inspect
// calls refuse with the Electron-only messages; with a fake bridge on
// window.chaysPhotoStudio.nativeTools every call relays the bridge data,
// and a throwing info() degrades to electron-true-without-tools.
import assert from 'node:assert/strict'
(globalThis as unknown as { window: unknown }).window = {}
import { nativeToolInfo, listNativeGeglOperations, runNativeGmic, runNativeGegl, inspectNativeOperation } from '../src/editor/plugins/native-host'

// Without the bridge, the read-only calls report no native tools.
assert.deepStrictEqual(await nativeToolInfo(), { electron: false, gmic: false, gegl: false }, 'no native tools headlessly')
assert.deepStrictEqual(await listNativeGeglOperations(), [], 'no GEGL operations headlessly')

// The mutating calls refuse with the Electron-only messages.
await assert.rejects(runNativeGmic('img.png', []), /only available in the Electron desktop build/)
await assert.rejects(runNativeGegl('img.png', 'blur', []), /only available in the Electron desktop build/)
await assert.rejects(inspectNativeOperation('gegl', 'blur'), /requires Electron/)

// With a fake bridge on window.chaysPhotoStudio.nativeTools, every call
// routes through it: info/list relay the bridge data, run/inspect relay
// the returned image/operation strings.
const win = globalThis as unknown as { window: { chaysPhotoStudio?: unknown } }
win.window.chaysPhotoStudio = {
  nativeTools: {
    info: async () => ({ electron: true, gmic: true, gegl: true }),
    listOperations: async () => ['blur', 'sharpen'],
    inspectOperation: async (kind: string, operation: string) => kind + ':' + operation,
    runGmic: async (payload: { image: string; args: string[] }) => ({ image: payload.image + '|gmic|' + payload.args.join(',') }),
    runGegl: async (payload: { image: string; operation: string }) => ({ image: payload.image + '|gegl|' + payload.operation }),
  },
}
assert.deepStrictEqual(await nativeToolInfo(), { electron: true, gmic: true, gegl: true }, 'the bridge info is relayed')
assert.deepStrictEqual(await listNativeGeglOperations(), ['blur', 'sharpen'], 'the bridge operation list is relayed')
assert.strictEqual(await inspectNativeOperation('gmic', 'normalize'), 'gmic:normalize', 'the bridge inspection is relayed')
assert.strictEqual(await runNativeGmic('x.png', ['-blur', '3']), 'x.png|gmic|-blur,3', 'the bridge gmic result image is relayed')
assert.strictEqual(await runNativeGegl('x.png', 'blur', []), 'x.png|gegl|blur', 'the bridge gegl result image is relayed')

// A throwing info() degrades to electron-true-without-tools.
win.window.chaysPhotoStudio = { nativeTools: { info: async () => { throw new Error('boom') } } } as never
assert.deepStrictEqual(await nativeToolInfo(), { electron: true, gmic: false, gegl: false }, 'a throwing info degrades to no tools')

console.log('native-host: no-bridge no-ops, Electron-only rejections, fake-bridge relays and throwing-info degradation verified.')
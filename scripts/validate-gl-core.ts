// Headless validation of the GPU-toggle state and the shared quad vertex shader
// in src/editor/engine/gl/gl-core.ts. The module is import-free; with no WebGL
// context the renderer reports unavailable even though the toggle stays enabled.
import assert from 'node:assert/strict'
import { glAvailable, setGlEnabled, isGlEnabled, glInfo, glFatal, compileProgram, uploadBytes, uploadLUT, bindTarget, acquireFBO, releaseFBO, drawQuad, cachedUniformLocation, QUAD_VS } from '../src/editor/engine/gl/gl-core'

// The toggle round-trips through isGlEnabled; localStorage is guarded headlessly.
setGlEnabled(true)
assert.strictEqual(isGlEnabled(), true, 'enabled after turning on')
setGlEnabled(false)
assert.strictEqual(isGlEnabled(), false, 'disabled after turning off')

// No WebGL context exists headlessly, so the renderer is unavailable.
assert.strictEqual(glAvailable(), false, 'no GL context headlessly')

// The shared full-screen vertex shader maps clip-space positions to UVs.
assert.strictEqual(typeof QUAD_VS, 'string', 'QUAD_VS is a string')
assert.ok(QUAD_VS.includes('aPos') && QUAD_VS.includes('gl_Position'), 'declares the position attribute and output')

// Headless GL info: no context -> unsupported shape, and the result is cached.
const info = glInfo()
assert.deepStrictEqual(info, { supported: false, vendor: '', renderer: '', maxTextureSize: 0, software: false, float16Fbo: false }, 'unsupported GL info shape')
assert.strictEqual(glInfo(), info, 'glInfo caches its result')

// glFatal is a no-op without a context and leaves the renderer unavailable.
assert.doesNotThrow(() => glFatal(), 'glFatal is a no-op without a context')
assert.strictEqual(glAvailable(), false, 'still unavailable after glFatal')

// ---- the GL helpers over a fake WebGL2 context ----
function fakeGl(ok: { shader: boolean; link: boolean; fboOk?: boolean }) {
  const calls: string[] = []
  const gl: any = {
    VERTEX_SHADER: 1, FRAGMENT_SHADER: 2, COMPILE_STATUS: 3, LINK_STATUS: 4,
    ARRAY_BUFFER: 5, STATIC_DRAW: 6, TEXTURE_2D: 7, RGBA: 8, UNSIGNED_BYTE: 9,
    LINEAR: 10, CLAMP_TO_EDGE: 11, FRAMEBUFFER: 12, TEXTURE0: 13,
    UNPACK_FLIP_Y_WEBGL: 14, UNPACK_PREMULTIPLY_ALPHA_WEBGL: 15,
    TEXTURE_MIN_FILTER: 16, TEXTURE_MAG_FILTER: 17, TEXTURE_WRAP_S: 18, TEXTURE_WRAP_T: 19,
    drawingBufferWidth: 800, drawingBufferHeight: 600,
    RGBA16F: 20, RGBA8: 21, HALF_FLOAT: 22, NEAREST: 23, COLOR_ATTACHMENT0: 24,
    FRAMEBUFFER_COMPLETE: 25, TRIANGLES: 26, FLOAT: 27,
    createShader: () => { calls.push('createShader'); return { shader: true } },
    shaderSource: () => calls.push('shaderSource'),
    compileShader: () => calls.push('compileShader'),
    getShaderParameter: () => ok.shader,
    getShaderInfoLog: () => '',
    deleteShader: () => calls.push('deleteShader'),
    createProgram: () => { calls.push('createProgram'); return { prog: true } },
    attachShader: () => calls.push('attachShader'),
    linkProgram: () => calls.push('linkProgram'),
    getProgramParameter: () => ok.link,
    getProgramInfoLog: () => '',
    deleteProgram: () => calls.push('deleteProgram'),
    createTexture: () => { calls.push('createTexture'); return { tex: true } },
    createFramebuffer: () => { calls.push('createFramebuffer'); return { fb: true } },
    bindFramebuffer: (...a: unknown[]) => calls.push('bindFramebuffer:' + String(a[1])),
    viewport: (...a: number[]) => calls.push('viewport:' + a.join(',')),
    pixelStorei: () => calls.push('pixelStorei'),
    bindTexture: () => calls.push('bindTexture'),
    texImage2D: () => calls.push('texImage2D'),
    texSubImage2D: () => calls.push('texSubImage2D'),
    texParameteri: () => calls.push('texParameteri'),
    getExtension: () => null,
    framebufferTexture2D: () => calls.push('framebufferTexture2D'),
    checkFramebufferStatus: () => (ok.fboOk ? 25 : 0),
    deleteFramebuffer: () => calls.push('deleteFramebuffer'),
    deleteTexture: () => calls.push('deleteTexture'),
    createBuffer: () => { calls.push('createBuffer'); return { buf: true } },
    bindBuffer: () => calls.push('bindBuffer'),
    bufferData: () => calls.push('bufferData'),
    useProgram: () => calls.push('useProgram'),
    getAttribLocation: () => 0,
    createVertexArray: () => { calls.push('createVertexArray'); return { vao: true } },
    bindVertexArray: () => calls.push('bindVertexArray'),
    enableVertexAttribArray: () => calls.push('enableVertexAttribArray'),
    vertexAttribPointer: () => calls.push('vertexAttribPointer'),
    drawArrays: () => calls.push('drawArrays'),
  }
  return { gl, calls }
}
const count = (calls: string[], name: string) => calls.filter(c => c === name).length

// compileProgram: success caches; a cache hit skips GL; shader/link failure returns null.
{
  const ok = { shader: true, link: true }
  const { gl, calls } = fakeGl(ok)
  const prog = compileProgram(gl, 'cg-1', 'vs', 'fs')
  assert.ok(prog, 'a linked program is returned')
  assert.strictEqual(count(calls, 'createProgram'), 1, 'one program is created')
  assert.strictEqual(compileProgram(gl, 'cg-1', 'vs', 'fs'), prog, 'the cached program is returned')
  assert.strictEqual(count(calls, 'createProgram'), 1, 'a cache hit does not recreate')
  ok.shader = false
  assert.strictEqual(compileProgram(gl, 'cg-fail', 'vs', 'fs'), null, 'a shader failure returns null')
  ok.shader = true
  ok.link = false
  assert.strictEqual(compileProgram(gl, 'cg-linkfail', 'vs', 'fs'), null, 'a link failure returns null')
  assert.ok(count(calls, 'deleteProgram') >= 1, 'the failed program is deleted')
}

// uploadBytes: first upload uses texImage2D + four parameters; a cache hit reuses
// the texture; a same-size re-upload under a new key uses texSubImage2D.
{
  const { gl, calls } = fakeGl({ shader: true, link: true })
  const owner = { name: 'ub-owner' }
  const bytes = new Uint8Array(16)
  const tex = uploadBytes(gl, 2, 2, bytes, 'ub-1', owner)
  assert.ok(tex, 'a texture is created')
  assert.strictEqual(count(calls, 'texImage2D'), 1, 'the first upload uses texImage2D')
  assert.strictEqual(count(calls, 'texParameteri'), 4, 'four tex parameters are set')
  assert.strictEqual(uploadBytes(gl, 2, 2, bytes, 'ub-1', owner), tex, 'a cache hit returns the texture')
  assert.strictEqual(count(calls, 'createTexture'), 1, 'a cache hit creates no texture')
  assert.strictEqual(uploadBytes(gl, 2, 2, bytes, 'ub-2', owner), tex, 'the texture is reused for a new key')
  assert.strictEqual(count(calls, 'texSubImage2D'), 1, 'a same-size re-upload uses texSubImage2D')
}

// uploadLUT: a wrong-size LUT is refused; a 256x1 LUT uploads.
{
  const { gl } = fakeGl({ shader: true, link: true })
  assert.strictEqual(uploadLUT(gl, new Uint8Array(10), 'lut-bad'), null, 'a wrong-size LUT is refused')
  assert.ok(uploadLUT(gl, new Uint8Array(1024), 'lut-1'), 'a 256x1 LUT uploads')
}

// bindTarget: null binds the default framebuffer at the drawing-buffer size;
// an FBO binds its own framebuffer and size.
{
  const { gl, calls } = fakeGl({ shader: true, link: true })
  bindTarget(gl, null)
  assert.ok(calls.includes('bindFramebuffer:null'), 'null binds the default framebuffer')
  assert.ok(calls.includes('viewport:0,0,800,600'), 'null uses the drawing-buffer size')
  const fbo = { fb: { fb: true }, tex: { tex: true }, w: 64, h: 32, precision: 'rgba8' } as never
  bindTarget(gl, fbo)
  assert.ok(calls.includes('viewport:0,0,64,32'), 'an FBO uses its own size')
}

// acquireFBO/releaseFBO pool: create, release, reuse from the pool; an
// incomplete framebuffer status fails and cleans up.
{
  const ok = { shader: true, link: true, fboOk: true }
  const { gl, calls } = fakeGl(ok)
  const fbo = acquireFBO(gl, 64, 32)
  assert.ok(fbo, 'an FBO is acquired')
  assert.strictEqual(fbo!.w, 64, 'FBO width')
  assert.strictEqual(fbo!.h, 32, 'FBO height')
  assert.strictEqual(fbo!.precision, 'rgba8', 'default precision')
  assert.strictEqual(count(calls, 'createFramebuffer'), 1, 'one framebuffer is created')
  releaseFBO(gl, fbo)
  assert.strictEqual(acquireFBO(gl, 64, 32), fbo, 'a released FBO is reused from the pool')
  assert.strictEqual(count(calls, 'createFramebuffer'), 1, 'pool reuse creates no framebuffer')
  releaseFBO(gl, null)
  ok.fboOk = false
  assert.strictEqual(acquireFBO(gl, 128, 128), null, 'an incomplete framebuffer fails')
  assert.ok(count(calls, 'deleteFramebuffer') >= 1, 'the failed framebuffer is deleted')
}

// drawQuad: first call builds the quad buffer + VAO and draws; a cached VAO is
// reused; a program whose aPos location is negative draws nothing.
{
  const { gl, calls } = fakeGl({ shader: true, link: true, fboOk: true })
  const program = { prog: true } as never
  drawQuad(gl, program)
  assert.strictEqual(count(calls, 'drawArrays'), 1, 'the quad is drawn once')
  assert.strictEqual(count(calls, 'createBuffer'), 1, 'the quad buffer is built once')
  drawQuad(gl, program)
  assert.strictEqual(count(calls, 'drawArrays'), 2, 'the quad draws again')
  assert.strictEqual(count(calls, 'createVertexArray'), 1, 'the VAO is cached per program')
  gl.getAttribLocation = () => -1
  drawQuad(gl, { prog: true } as never)
  assert.strictEqual(count(calls, 'drawArrays'), 2, 'a missing aPos attribute draws nothing')
}

// cachedUniformLocation: with no GL context headlessly it resolves to null.
assert.strictEqual(cachedUniformLocation({} as never, 'uColor'), null, 'no GL context yields a null location')

console.log('gl core: GPU toggle, headless renderer, GL info cache, glFatal, quad shader, compileProgram, uploadBytes/uploadLUT, bindTarget, FBO pool, drawQuad and cachedUniformLocation verified.')
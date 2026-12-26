// Headless validation of findImageFrameAtScreen in
// src/editor/tools/frame-tool.ts: it reads window.__zphotoViewport directly,
// so headlessly it throws instead of silently returning null.
import assert from 'node:assert/strict'
import { findImageFrameAtScreen } from '../src/editor/tools/frame-tool'

assert.throws(() => findImageFrameAtScreen(0, 0), /window is not defined/, 'the screen lookup needs a browser window')

console.log('frame-tool: findImageFrameAtScreen throws headlessly because it reads window.__zphotoViewport.')
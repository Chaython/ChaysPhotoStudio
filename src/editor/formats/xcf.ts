// Dedicated GIMP XCF parser.
//
// The XCF layout / RLE interpretation follows the public GIMP XCF format and
// was cross-checked against xcfreader by Andi McLean (MIT, 2026).
// https://github.com/andimclean/xcfreader
//
// This implementation is dependency-free and emits native raster layers.
// It supports 32/64-bit XCF pointers, RGB/gray/indexed layers, 8/16/32-bit
// integer and half/float/double channel precision, NONE/RLE compression, layer
// offsets/visibility/opacity and the classic GIMP blend-mode ids.

import type { ParsedDocument, ParsedDocumentLayer } from './document-parser-types'
import { createCanvas, ctx2d } from '../utils/canvas'

interface Prop { type: number; data: Uint8Array }
interface LayerRec {
  width: number; height: number; type: number; name: string
  props: Map<number, Prop>; hierarchy: number; mask: number
}

const PROP = {
  END: 0, COLORMAP: 1, OPACITY: 6, MODE: 7, VISIBLE: 8, OFFSETS: 15,
  COMPRESSION: 17, RESOLUTION: 19, PARASITES: 21, GROUP_ITEM: 29, FLOAT_OPACITY: 33,
} as const

class R {
  readonly bytes: Uint8Array
  p: number
  constructor(bytes: Uint8Array, p = 0) { this.bytes = bytes; this.p = p }
  need(n: number) { if (this.p < 0 || this.p + n > this.bytes.length) throw new Error('Truncated XCF data') }
  u8() { this.need(1); return this.bytes[this.p++] }
  u32() { this.need(4); const v=new DataView(this.bytes.buffer,this.bytes.byteOffset+this.p,4).getUint32(0,false);this.p+=4;return v }
  i32() { this.need(4); const v=new DataView(this.bytes.buffer,this.bytes.byteOffset+this.p,4).getInt32(0,false);this.p+=4;return v }
  f32be() { this.need(4);const v=new DataView(this.bytes.buffer,this.bytes.byteOffset+this.p,4).getFloat32(0,false);this.p+=4;return v }
  buf(n:number){this.need(n);const v=this.bytes.slice(this.p,this.p+n);this.p+=n;return v}
  ptr64(){const hi=this.u32(),lo=this.u32();const v=hi*0x100000000+lo;if(!Number.isSafeInteger(v))throw new Error('XCF pointer exceeds JavaScript safe integer range');return v}
}

function ascii(bytes: Uint8Array): string {
  let s=''; for(const b of bytes)s+=String.fromCharCode(b); return s
}
function zstr(data: Uint8Array): string {
  const zero=data.indexOf(0);return new TextDecoder('utf-8',{fatal:false}).decode(zero>=0?data.subarray(0,zero):data)
}
function properties(r:R): Map<number,Prop>{
  const out=new Map<number,Prop>()
  for(let i=0;i<100000;i++){
    const type=r.u32(), len=r.u32()
    if(len>512*1024*1024)throw new Error('XCF property is too large')
    const data=r.buf(len)
    out.set(type,{type,data})
    if(type===PROP.END)break
  }
  return out
}
function propU32(props:Map<number,Prop>,type:number,fallback:number):number{
  const p=props.get(type)?.data;if(!p||p.length<4)return fallback
  return new DataView(p.buffer,p.byteOffset,p.byteLength).getUint32(0,false)
}
function propI32Pair(props:Map<number,Prop>,type:number):[number,number]{
  const p=props.get(type)?.data;if(!p||p.length<8)return[0,0]
  const v=new DataView(p.buffer,p.byteOffset,p.byteLength);return[v.getInt32(0,false),v.getInt32(4,false)]
}
function readPtr(r:R,v11:boolean):number{return v11?r.ptr64():r.u32()}
function readPtrList(r:R,v11:boolean,limit=100000):number[]{
  const out:number[]=[]
  for(let i=0;i<limit;i++){const p=readPtr(r,v11);if(!p)break;out.push(p)}
  return out
}

function halfToFloat(h:number):number{
  const s=(h>>15)&1,e=(h>>10)&0x1f,f=h&0x3ff
  if(e===0)return f===0?(s?-0:0):(s?-1:1)*Math.pow(2,-14)*(f/1024)
  if(e===31)return f?NaN:(s?-Infinity:Infinity)
  return(s?-1:1)*Math.pow(2,e-15)*(1+f/1024)
}
function channelValue(bytes:Uint8Array,off:number,bpc:number,float:boolean):number{
  if(off<0||off+bpc>bytes.length)return 0
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  let n=0
  if(bpc===1)n=bytes[off]
  else if(bpc===2)n=float?halfToFloat(v.getUint16(off,false))*255:v.getUint16(off,false)/257
  else if(bpc===4)n=float?v.getFloat32(off,false)*255:v.getUint32(off,false)/16843009
  else if(bpc===8)n=v.getFloat64(off,false)*255
  return Math.max(0,Math.min(255,Math.round(Number.isFinite(n)?n:0)))
}

/** XCF RLE. Each color channel is encoded independently, then interleaved. */
function rleDecode(data:Uint8Array,pixels:number,bpp:number):Uint8Array{
  const out=new Uint8Array(pixels*bpp)
  let ip=0
  for(let channel=0;channel<bpp;channel++){
    let remaining=pixels,op=channel
    while(remaining>0){
      if(ip>=data.length)throw new Error('Truncated XCF RLE tile')
      const length=data[ip++]
      if(length<127){
        const count=length+1
        if(ip>=data.length||count>remaining)throw new Error('Invalid XCF RLE repeat run')
        const byte=data[ip++]
        for(let n=0;n<count;n++){out[op]=byte;op+=bpp}
        remaining-=count
      }else if(length===127){
        if(ip+2>=data.length)throw new Error('Truncated XCF RLE long repeat')
        const count=(data[ip]<<8)|data[ip+1];ip+=2
        if(count<1||count>remaining)throw new Error('Invalid XCF RLE long repeat')
        const byte=data[ip++]
        for(let n=0;n<count;n++){out[op]=byte;op+=bpp}
        remaining-=count
      }else if(length===128){
        if(ip+1>=data.length)throw new Error('Truncated XCF RLE long literal')
        const count=(data[ip]<<8)|data[ip+1];ip+=2
        if(count<1||count>remaining||ip+count>data.length)throw new Error('Invalid XCF RLE long literal')
        for(let n=0;n<count;n++){out[op]=data[ip++];op+=bpp}
        remaining-=count
      }else{
        const count=256-length
        if(count>remaining||ip+count>data.length)throw new Error('Invalid XCF RLE literal')
        for(let n=0;n<count;n++){out[op]=data[ip++];op+=bpp}
        remaining-=count
      }
    }
  }
  return out
}

function precisionInfo(version:number,precision:number|undefined){
  const p=version>=11?(precision??150):150
  const bpc=p>=700?8:p>=600?4:p>=500?2:p>=300?4:p>=200?2:1
  return{bpc,float:p>=500,bits:bpc*8}
}

function blendMode(mode:number):string{
  const map:Record<number,string>={
    0:'normal',3:'multiply',4:'screen',5:'overlay',6:'difference',7:'linear-dodge',
    9:'darken',10:'lighten',11:'hue',12:'saturation',13:'color',14:'luminosity',
    16:'color-dodge',17:'color-burn',18:'hard-light',19:'soft-light',
  }
  return map[mode]??'normal'
}

function paletteFrom(props:Map<number,Prop>):Uint8Array|null{
  const d=props.get(PROP.COLORMAP)?.data
  if(!d||d.length<4)return null
  const v=new DataView(d.buffer,d.byteOffset,d.byteLength),n=v.getUint32(0,false)
  if(n<1||n>256||d.length<4+n*3)return null
  return d.slice(4,4+n*3)
}

function opacityOf(props:Map<number,Prop>):number{
  const fp=props.get(PROP.FLOAT_OPACITY)?.data
  if(fp&&fp.length>=4){
    const n=new DataView(fp.buffer,fp.byteOffset,fp.byteLength).getFloat32(0,false)
    if(Number.isFinite(n))return Math.max(0,Math.min(100,n*100))
  }
  const n=propU32(props,PROP.OPACITY,255)
  return Math.max(0,Math.min(100,n<=1?n*100:n*100/255))
}
function resolutionOf(props:Map<number,Prop>):number|undefined{
  const d=props.get(PROP.RESOLUTION)?.data
  if(!d||d.length<8)return undefined
  const v=new DataView(d.buffer,d.byteOffset,d.byteLength)
  // GIMP historically wrote these floats in native/little-endian order.
  const x=v.getFloat32(0,true),y=v.getFloat32(4,true),n=(x+y)/2
  return Number.isFinite(n)&&n>=1&&n<=12000?n:undefined
}

function layerRecord(bytes:Uint8Array,ptr:number,v11:boolean):LayerRec{
  if(ptr<=0||ptr>=bytes.length)throw new Error('XCF layer pointer is outside the file')
  const r=new R(bytes,ptr)
  const width=r.u32(),height=r.u32(),type=r.u32(),nameLen=r.u32()
  if(width<0||height<0||width*height>268435456||nameLen>1024*1024)throw new Error('Invalid XCF layer dimensions/name')
  const name=zstr(r.buf(nameLen))
  const props=properties(r)
  const hierarchy=readPtr(r,v11),mask=readPtr(r,v11)
  return{width,height,type,name,props,hierarchy,mask}
}

function hierarchy(bytes:Uint8Array,ptr:number,v11:boolean){
  if(ptr<=0||ptr>=bytes.length)throw new Error('Invalid XCF hierarchy pointer')
  const r=new R(bytes,ptr)
  const width=r.u32(),height=r.u32(),bpp=r.u32(),level=readPtr(r,v11)
  return{width,height,bpp,level}
}
function level(bytes:Uint8Array,ptr:number,v11:boolean){
  if(ptr<=0||ptr>=bytes.length)throw new Error('Invalid XCF level pointer')
  const r=new R(bytes,ptr)
  const width=r.u32(),height=r.u32(),tiles=readPtrList(r,v11,1000000)
  return{width,height,tiles}
}

function imageType(type:number):{base:'rgb'|'gray'|'indexed';alpha:boolean}{
  switch(type){
    case 0:return{base:'rgb',alpha:false};case 1:return{base:'rgb',alpha:true}
    case 2:return{base:'gray',alpha:false};case 3:return{base:'gray',alpha:true}
    case 4:return{base:'indexed',alpha:false};case 5:return{base:'indexed',alpha:true}
    default:return{base:'rgb',alpha:true}
  }
}

async function inflateZlib(data:Uint8Array):Promise<Uint8Array>{
  const DS=(globalThis as any).DecompressionStream
  if(typeof DS!=='function')throw new Error('Zlib-compressed XCF needs DecompressionStream')
  const stream=new Blob([data as unknown as BlobPart]).stream().pipeThrough(new DS('deflate'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

async function layerCanvas(
  bytes:Uint8Array,rec:LayerRec,v11:boolean,compression:number,
  bpc:number,isFloat:boolean,palette:Uint8Array|null,
):Promise<HTMLCanvasElement>{
  const h=hierarchy(bytes,rec.hierarchy,v11)
  const lev=level(bytes,h.level,v11)
  const expectedTiles=Math.ceil(rec.width/64)*Math.ceil(rec.height/64)
  if(lev.tiles.length<expectedTiles)throw new Error('XCF layer has too few tiles')
  const rgba=new Uint8ClampedArray(rec.width*rec.height*4)
  const info=imageType(rec.type)
  const channels=Math.max(1,Math.floor(h.bpp/bpc))
  for(let ti=0;ti<expectedTiles;ti++){
    const tx=(ti%Math.ceil(rec.width/64))*64,ty=Math.floor(ti/Math.ceil(rec.width/64))*64
    const tw=Math.min(64,rec.width-tx),th=Math.min(64,rec.height-ty)
    const pixels=tw*th,expected=pixels*h.bpp
    const ptr=lev.tiles[ti]
    if(ptr<=0||ptr>=bytes.length)throw new Error('Invalid XCF tile pointer')
    let tile:Uint8Array
    if(compression===0)tile=bytes.subarray(ptr,Math.min(bytes.length,ptr+expected))
    else if(compression===1)tile=rleDecode(bytes.subarray(ptr),pixels,h.bpp)
    else if(compression===2){
      const next=lev.tiles.slice(ti+1).find(v=>v>ptr)
      const packed=bytes.subarray(ptr,next??bytes.length)
      const raw=await inflateZlib(packed)
      tile=raw.length>=expected?raw.subarray(0,expected):raw
    }else throw new Error(`Unsupported XCF compression ${compression}`)
    if(tile.length<expected)throw new Error('Truncated XCF tile payload')
    const view=new DataView(tile.buffer,tile.byteOffset,tile.byteLength)
    void view
    for(let y=0;y<th;y++)for(let x=0;x<tw;x++){
      const pi=y*tw+x,si=pi*h.bpp,di=((ty+y)*rec.width+(tx+x))*4
      const cv=(c:number)=>channelValue(tile,si+c*bpc,bpc,isFloat)
      if(info.base==='rgb'){
        rgba[di]=cv(0);rgba[di+1]=channels>1?cv(1):rgba[di];rgba[di+2]=channels>2?cv(2):rgba[di]
        rgba[di+3]=info.alpha&&channels>3?cv(3):255
      }else if(info.base==='gray'){
        const g=cv(0);rgba[di]=g;rgba[di+1]=g;rgba[di+2]=g;rgba[di+3]=info.alpha&&channels>1?cv(1):255
      }else{
        const idx=cv(0),po=idx*3
        rgba[di]=palette?.[po]??idx;rgba[di+1]=palette?.[po+1]??idx;rgba[di+2]=palette?.[po+2]??idx
        rgba[di+3]=info.alpha&&channels>1?cv(1):255
      }
    }
  }
  const c=createCanvas(rec.width,rec.height)
  ctx2d(c).putImageData(new ImageData(rgba,rec.width,rec.height),0,0)
  return c
}

export async function parseXcf(bytes:Uint8Array,fileName='GIMP XCF'):Promise<ParsedDocument>{
  if(bytes.length<32||ascii(bytes.subarray(0,9))!=='gimp xcf ')throw new Error('Not a GIMP XCF file')
  const versionText=ascii(bytes.subarray(9,13))
  const version=versionText==='file'?0:Number.parseInt(versionText.replace(/^v/,''),10)
  if(!Number.isFinite(version)||version<0||version>999)throw new Error(`Unsupported XCF version ${versionText}`)
  if(bytes[13]!==0)throw new Error('Invalid XCF header terminator')
  const v11=version>=11
  const r=new R(bytes,14)
  const width=r.u32(),height=r.u32(),baseType=r.u32()
  if(width<1||height<1||width*height>268435456)throw new Error('Invalid XCF dimensions')
  const precision=v11?r.u32():undefined
  const mainProps=properties(r)
  const layerPtrs=readPtrList(r,v11)
  // channel pointers follow the layer list; not needed for layer import.
  const compression=mainProps.get(PROP.COMPRESSION)?.data?.[0]??1
  const palette=paletteFrom(mainProps)
  const pinfo=precisionInfo(version,precision)
  const warnings:string[]=[]
  const layers:ParsedDocumentLayer[]=[]

  // XCF stores the layer list in UI stack order (top first). Chay's internal
  // array is bottom first, so decode then reverse.
  for(const ptr of layerPtrs){
    try{
      const rec=layerRecord(bytes,ptr,v11)
      if(rec.props.has(PROP.GROUP_ITEM)||!rec.hierarchy)continue
      const canvas=await layerCanvas(bytes,rec,v11,compression,pinfo.bpc,pinfo.float,palette)
      const [x,y]=propI32Pair(rec.props,PROP.OFFSETS)
      const mode=propU32(rec.props,PROP.MODE,0)
      if(mode>21)warnings.push(`XCF layer “${rec.name}” uses GIMP blend mode id ${mode}; imported as Normal`)
      layers.push({
        kind:'raster',name:rec.name||'Layer',canvas,left:x,top:y,
        visible:propU32(rec.props,PROP.VISIBLE,1)!==0,
        opacity:opacityOf(rec.props),blendMode:blendMode(mode),
        metadata:{sourceFormat:'xcf',xcfVersion:version,layerType:rec.type,blendModeId:mode},
      })
    }catch(error){
      warnings.push(`XCF layer could not be decoded: ${error instanceof Error?error.message:String(error)}`)
    }
  }
  layers.reverse()
  if(!layers.length)throw new Error('XCF parser found no decodable raster layers')
  const sourceBitDepth=pinfo.bits
  return{
    width,height,name:fileName,layers,warnings,
    sourceBitDepth,
    resolutionPpi:resolutionOf(mainProps),
  }
}

// ---- XCF writer -----------------------------------------------------------
// Minimal writer that round-trips with parseXcf above: version 0 ("file"),
// RGB+alpha layers at 8-bit precision, NONE compression (raw tile bytes),
// one full-canvas hierarchy/level per layer with 64px tiles. Layer input is
// bottom-first (the internal convention); the pointer list is written
// top-first, matching the parser's reverse-on-read.

export interface XcfWriteLayer {
  name: string
  width: number
  height: number
  x: number
  y: number
  /** width*height*4 RGBA bytes, row-major, 0-255. */
  rgba: Uint8ClampedArray
  visible?: boolean
  /** 0-255 (GIMP stores 0-255 opacity). */
  opacity?: number
  /** GIMP blend mode id (0 = normal). */
  blendMode?: number
}

const PROP_W = { END: 0, OPACITY: 6, MODE: 7, VISIBLE: 8, OFFSETS: 15, COMPRESSION: 17 } as const

function propBytes(type: number, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + data.length)
  const v = new DataView(out.buffer)
  v.setUint32(0, type, false)
  v.setUint32(4, data.length, false)
  out.set(data, 8)
  return out
}

function writeLayerBlock(layer: XcfWriteLayer, blockStart: number): Uint8Array {
  const { width: lw, height: lh, name } = layer
  const nameBytes = new TextEncoder().encode(name + '\u0000')
  const chunks: Uint8Array[] = []
  const head = new Uint8Array(16)
  const hv = new DataView(head.buffer)
  hv.setUint32(0, lw, false)
  hv.setUint32(4, lh, false)
  hv.setUint32(8, 1, false) // RGB + alpha
  hv.setUint32(12, nameBytes.length, false)
  chunks.push(head, nameBytes)
  // Properties: offsets, visible, mode, opacity, END.
  const off = new Uint8Array(8)
  const ov = new DataView(off.buffer)
  ov.setInt32(0, layer.x, false)
  ov.setInt32(4, layer.y, false)
  const u32 = (n: number) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n, false); return b }
  const opacity = Math.max(0, Math.min(255, Math.round(layer.opacity ?? 255)))
  chunks.push(
    propBytes(PROP_W.OFFSETS, off),
    propBytes(PROP_W.VISIBLE, u32(layer.visible === false ? 0 : 1)),
    propBytes(PROP_W.MODE, u32(layer.blendMode ?? 0)),
    propBytes(PROP_W.OPACITY, u32(opacity)),
    propBytes(PROP_W.END, new Uint8Array(0)),
  )
  // Record ends with hierarchy + mask pointers. Hierarchy/level/tiles follow
  // immediately after the record; their offsets are block-relative.
  // Record = head(16) + name + props(16+12+12+12+8) + hierarchy/mask ptrs(8).
  const recLen = 16 + nameBytes.length + 60 + 8
  const hierPtr = blockStart + recLen
  const tail = new Uint8Array(4)
  new DataView(tail.buffer).setUint32(0, hierPtr, false)
  chunks.push(tail) // hierarchy ptr
  chunks.push(new Uint8Array(4)) // mask ptr = 0
  // Hierarchy: width, height, bpp, level pointer.
  const hier = new Uint8Array(16)
  const hierV = new DataView(hier.buffer)
  hierV.setUint32(0, lw, false)
  hierV.setUint32(4, lh, false)
  hierV.setUint32(8, 4, false) // bpp = 4 (RGBA, 8-bit)
  hierV.setUint32(12, blockStart + recLen + 16, false)
  chunks.push(hier)
  // Level: width, height, tile pointers, terminator. Tiles are 64px cells in
  // row-major order with partial cells at the right/bottom edge.
  const sizes = levelTileSizes(layer)
  const tileCount = sizes.length
  const levelLen = 12 + 4 * (tileCount + 1)
  const tilesStart = blockStart + recLen + 16 + levelLen
  const level = new Uint8Array(levelLen)
  const lv = new DataView(level.buffer)
  lv.setUint32(0, lw, false)
  lv.setUint32(4, lh, false)
  let cursor = tilesStart
  for (let ti = 0; ti < tileCount; ti++) {
    lv.setUint32(8 + ti * 4, cursor, false)
    cursor += sizes[ti][0] * sizes[ti][1] * 4
  }
  chunks.push(level)
  // Tile payloads.
  const cols = Math.ceil(lw / 64)
  for (let ti = 0; ti < tileCount; ti++) {
    const [tw, th] = sizes[ti]
    const tx = (ti % cols) * 64
    const ty = Math.floor(ti / cols) * 64
    const tile = new Uint8Array(tw * th * 4)
    for (let y = 0; y < th; y++) {
      const src = ((ty + y) * lw + tx) * 4
      tile.set(layer.rgba.subarray(src, src + tw * 4), y * tw * 4)
    }
    chunks.push(tile)
  }
  return concat(chunks)
}

function levelTileSizes(layer: XcfWriteLayer): Array<[number, number]> {
  const cols = Math.ceil(layer.width / 64)
  const out: Array<[number, number]> = []
  for (let ti = 0; ti < cols * Math.ceil(layer.height / 64); ti++) {
    const tx = (ti % cols) * 64
    const ty = Math.floor(ti / cols) * 64
    out.push([Math.min(64, layer.width - tx), Math.min(64, layer.height - ty)])
  }
  return out
}

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((a, p) => a + p.length, 0)
  const out = new Uint8Array(total)
  let o = 0
  for (const p of parts) { out.set(p, o); o += p.length }
  return out
}

export function writeXcf(layers: XcfWriteLayer[], width: number, height: number): Uint8Array {
  if (!layers.length) throw new Error('XCF writer needs at least one layer')
  if (width < 1 || height < 1 || width * height > 268435456) throw new Error('Invalid XCF canvas dimensions')
  for (const l of layers) {
    if (l.width < 1 || l.height < 1) throw new Error(`XCF layer "${l.name}" has invalid dimensions`)
    if (l.rgba.length !== l.width * l.height * 4) throw new Error(`XCF layer "${l.name}" rgba length does not match its dimensions`)
    if (new TextEncoder().encode(l.name).length > 1024 * 1024) throw new Error('XCF layer name is too long')
  }
  const chunks: Uint8Array[] = []
  const header = new Uint8Array(14)
  header.set([0x67, 0x69, 0x6d, 0x70, 0x20, 0x78, 0x63, 0x66, 0x20], 0) // "gimp xcf "
  header.set([0x66, 0x69, 0x6c, 0x65], 9) // "file" -> version 0
  header[13] = 0
  chunks.push(header)
  const dims = new Uint8Array(12)
  const dv = new DataView(dims.buffer)
  dv.setUint32(0, width, false)
  dv.setUint32(4, height, false)
  dv.setUint32(8, 1, false) // RGB + alpha base type
  chunks.push(dims)
  // Main properties: NONE compression, END.
  chunks.push(propBytes(PROP_W.COMPRESSION, new Uint8Array([0])), propBytes(PROP_W.END, new Uint8Array(0)))
  // Layer pointers, top-first (input is bottom-first); terminated by 0.
  const ptrs = new Uint8Array(4 * (layers.length + 1))
  const pv = new DataView(ptrs.buffer)
  for (let i = 0; i < layers.length; i++) {
    // Placeholder offsets patched after the blocks are sized.
    pv.setUint32(4 * i, 0, false)
  }
  chunks.push(ptrs)
  chunks.push(new Uint8Array(4)) // empty channel pointer list
  // Serialize blocks top-first, then patch the pointer list.
  const blocks: Uint8Array[] = []
  let offset = chunks.reduce((a, c) => a + c.length, 0) // file offset after the channel terminator
  for (let i = layers.length - 1; i >= 0; i--) {
    const block = writeLayerBlock(layers[i], offset)
    pv.setUint32(4 * (layers.length - 1 - i), offset, false)
    offset += block.length
    blocks.push(block)
  }
  for (const b of blocks) chunks.push(b)
  return concat(chunks)
}

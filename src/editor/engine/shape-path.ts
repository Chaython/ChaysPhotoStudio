import type { ShapeSpec } from '../types'

/** Trace the vector geometry for a shape layer. The caller controls fill/stroke. */
export function traceShapePath(ctx: CanvasRenderingContext2D, spec: ShapeSpec) {
  const { x, y, w, h, shape } = spec
  ctx.beginPath()
  if (shape === 'path' && spec.pathAnchors?.length) {
    const a = spec.pathAnchors
    ctx.moveTo(a[0].x, a[0].y)
    for (let i = 1; i < a.length; i++) {
      const p0 = a[i - 1], p1 = a[i]
      ctx.bezierCurveTo(
        p0.x + p0.outX, p0.y + p0.outY,
        p1.x + p1.inX, p1.y + p1.inY,
        p1.x, p1.y,
      )
    }
    if (spec.pathClosed && a.length >= 2) {
      const p0 = a[a.length - 1], p1 = a[0]
      ctx.bezierCurveTo(
        p0.x + p0.outX, p0.y + p0.outY,
        p1.x + p1.inX, p1.y + p1.inY,
        p1.x, p1.y,
      )
      ctx.closePath()
    }
    return
  }
  // Microsoft Paint's shape gallery uses the same editable ShapeSpec layer
  // and canvas path pipeline as the standard vector shapes below.
  if (shape === 'curve') {
    ctx.moveTo(x, y + h)
    ctx.bezierCurveTo(x + w * .18, y + h * .05, x + w * .42, y + h * .05, x + w * .5, y + h * .5)
    ctx.bezierCurveTo(x + w * .58, y + h * .95, x + w * .82, y + h * .95, x + w, y)
    return
  }
  const polygon = (points: Array<[number, number]>) => {
    points.forEach(([px, py], i) => {
      const xx = x + px * w, yy = y + py * h
      if (i === 0) ctx.moveTo(xx, yy)
      else ctx.lineTo(xx, yy)
    })
    ctx.closePath()
  }
  const starPoints = (count: number, inner: number) =>
    Array.from({ length: count * 2 }, (_, i) => {
      const a = -Math.PI / 2 + i * Math.PI / count
      const r = i % 2 === 0 ? 1 : inner
      return [0.5 + Math.cos(a) * .5 * r, 0.5 + Math.sin(a) * .5 * r] as [number, number]
    })
  if (shape === 'right-triangle') { polygon([[0,0],[0,1],[1,1]]); return }
  if (shape === 'diamond') { polygon([[.5,0],[1,.5],[.5,1],[0,.5]]); return }
  if (shape === 'pentagon') { polygon(starPoints(5, 1).filter((_,i)=>i%2===0)); return }
  if (shape === 'hexagon') { polygon(Array.from({length:6},(_,i)=>[.5+.5*Math.cos(-Math.PI/2+i*Math.PI/3),.5+.5*Math.sin(-Math.PI/2+i*Math.PI/3)] as [number,number])); return }
  if (shape === 'right-arrow') { polygon([[0,.3],[.62,.3],[.62,0],[1,.5],[.62,1],[.62,.7],[0,.7]]); return }
  if (shape === 'left-arrow') { polygon([[1,.3],[.38,.3],[.38,0],[0,.5],[.38,1],[.38,.7],[1,.7]]); return }
  if (shape === 'up-arrow') { polygon([[.3,1],[.3,.38],[0,.38],[.5,0],[1,.38],[.7,.38],[.7,1]]); return }
  if (shape === 'down-arrow') { polygon([[.3,0],[.7,0],[.7,.62],[1,.62],[.5,1],[0,.62],[.3,.62]]); return }
  if (shape === 'star-4') { polygon(starPoints(4,.22)); return }
  if (shape === 'star-5') { polygon(starPoints(5,.42)); return }
  if (shape === 'star-6') { polygon(starPoints(6,.5)); return }
  if (shape === 'lightning-bolt') { polygon([[.58,0],[.16,.55],[.43,.55],[.31,1],[.84,.37],[.55,.37]]); return }
  if (shape === 'rounded-rect-callout') {
    const r = Math.min(Math.abs(w),Math.abs(h))*.13
    ctx.roundRect(x,y,w,h*.78,r)
    ctx.moveTo(x+w*.25,y+h*.78); ctx.lineTo(x+w*.18,y+h); ctx.lineTo(x+w*.42,y+h*.78)
    return
  }
  if (shape === 'oval-callout') {
    ctx.ellipse(x+w/2,y+h*.42,Math.abs(w/2),Math.abs(h*.42),0,0,Math.PI*2)
    ctx.moveTo(x+w*.28,y+h*.72); ctx.lineTo(x+w*.2,y+h); ctx.lineTo(x+w*.46,y+h*.78)
    return
  }
  if (shape === 'cloud-callout') {
    ctx.moveTo(x+w*.18,y+h*.65)
    ctx.bezierCurveTo(x-w*.02,y+h*.52,x+w*.04,y+h*.28,x+w*.25,y+h*.3)
    ctx.bezierCurveTo(x+w*.28,y+h*.02,x+w*.58,y+h*.02,x+w*.65,y+h*.25)
    ctx.bezierCurveTo(x+w*.95,y+h*.18,x+w*1.02,y+h*.55,x+w*.82,y+h*.66)
    ctx.bezierCurveTo(x+w*.78,y+h*.86,x+w*.55,y+h*.9,x+w*.43,y+h*.74)
    ctx.lineTo(x+w*.32,y+h); ctx.lineTo(x+w*.34,y+h*.72)
    ctx.bezierCurveTo(x+w*.28,y+h*.78,x+w*.22,y+h*.75,x+w*.18,y+h*.65)
    ctx.closePath()
    return
  }
  if (shape === 'ellipse') {
    ctx.ellipse(x + w / 2, y + h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, 0, Math.PI * 2)
    return
  }
  if (shape === 'line') {
    ctx.moveTo(x, y)
    ctx.lineTo(x + w, y + h)
    return
  }
  if (shape === 'rounded-rect') {
    const r = Math.min(Math.max(0, spec.radius), Math.abs(w) / 2, Math.abs(h) / 2)
    ctx.moveTo(x + r, y)
    ctx.arcTo(x + w, y, x + w, y + h, r)
    ctx.arcTo(x + w, y + h, x, y + h, r)
    ctx.arcTo(x, y + h, x, y, r)
    ctx.arcTo(x, y, x + w, y, r)
    ctx.closePath()
    return
  }
  if (shape === 'triangle' || shape === 'polygon' || shape === 'star') {
    const cx = x + w / 2
    const cy = y + h / 2
    const rx = Math.abs(w) / 2
    const ry = Math.abs(h) / 2
    const sides = shape === 'triangle' ? 3 : Math.max(3, Math.min(32, Math.round(spec.sides || 5)))
    const star = shape === 'star'
    const points = star ? sides * 2 : sides
    const inset = Math.max(0.05, Math.min(0.95, (spec.starInset || 45) / 100))
    for (let i = 0; i < points; i++) {
      const outer = !star || i % 2 === 0
      const rr = outer ? 1 : inset
      const a = -Math.PI / 2 + (i * Math.PI * 2) / points
      const px = cx + Math.cos(a) * rx * rr
      const py = cy + Math.sin(a) * ry * rr
      if (i === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
    ctx.closePath()
    return
  }
  ctx.rect(x, y, w, h)
}

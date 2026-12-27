import { strict as assert } from 'node:assert'
import { countByGroup, MAX_COUNT_MARKERS, normalizeCountMarkers } from '../src/editor/count-markers'
import { normalizeArtboards, MAX_ARTBOARDS } from '../src/editor/artboards'
const sample=[
  {id:'a',x:12,y:16,group:'1'},
  {id:'b',x:18,y:21,group:'1'},
  {id:'c',x:22,y:25,group:'2'},
  {id:'c',x:20,y:20,group:'2'},
  {id:'d',x:-5,y:0,group:'1'},
  {id:'e',x:1,y:Number.NaN,group:'1'},
]
const markers=normalizeCountMarkers(sample,100,80)
assert.equal(markers.length,3,'reject malformed, duplicate and out-of-bounds markers')
assert.equal(countByGroup(markers)['1'],2,'first group count')
assert.equal(countByGroup(markers)['2'],1,'second group count')
assert.equal(Object.getPrototypeOf(countByGroup(markers)),null,'group stats are prototype safe')
const items=Array.from({length:MAX_COUNT_MARKERS+40},(_,i)=>({id:'marker-'+i,x:1,y:2,group:'1'}))
assert.equal(normalizeCountMarkers(items,80,80).length,MAX_COUNT_MARKERS,'bounded marker count')
assert.deepEqual(normalizeCountMarkers(null,200,200),[])
assert.equal(normalizeCountMarkers([{id:'unsafe',x:2,y:3,group:'__proto__'}],20,20)[0].group,'1')
assert.equal(normalizeArtboards([{id:'board',name:'Page',x:10,y:10,width:20,height:30}],100,100).length,1)
assert.equal(MAX_ARTBOARDS,64)
// Boundary, rounding and group-fallback edge cases.
assert.equal(normalizeCountMarkers([{id:'edge',x:100,y:50,group:'1'}],100,80).length,0,'x at the width edge is rejected')
assert.equal(normalizeCountMarkers([{id:'round',x:2.6,y:2.4,group:'1'}],100,80)[0].x,3,'x rounds to the nearest pixel')
assert.equal(normalizeCountMarkers([{id:'round',x:2.6,y:2.4,group:'1'}],100,80)[0].y,2,'y rounds to the nearest pixel')
assert.equal(normalizeCountMarkers([{id:'grp',x:1,y:1,group:'a$b'}],20,20)[0].group,'1','an invalid group falls back to 1')
assert.equal(normalizeCountMarkers([{id:'grp',x:1,y:1,group:'x'.repeat(31)}],20,20)[0].group,'1','an over-long group falls back to 1')
assert.equal(normalizeCountMarkers([{id:'x'.repeat(101),x:1,y:1,group:'1'}],20,20).length,0,'an over-long id is rejected')
assert.equal(normalizeCountMarkers([null,'str',42],20,20).length,0,'non-object entries are skipped')
assert.equal(normalizeCountMarkers([{id:'ok',x:1,y:1,group:'1'}],0,80).length,0,'a zero width rejects everything')
assert.equal(normalizeCountMarkers([{id:'ok',x:1,y:1,group:'1'}],20.5,80).length,0,'a non-integer width rejects everything')
assert.equal(Object.keys(countByGroup([])).length,0,'an empty marker list groups to nothing')
assert.equal(normalizeCountMarkers([{id:'a',x:1,y:1,group:'1'},{id:'a',x:2,y:2,group:'1'}],20,20).length,1,'a duplicate id is skipped')
assert.equal(normalizeCountMarkers([{id:'',x:1,y:1,group:'1'}],20,20).length,0,'an empty id is skipped')
const clampMarker=normalizeCountMarkers([{id:'c',x:19.6,y:19.6,group:'1'}],20,20)[0]
assert.equal(clampMarker.x,19,'a rounded x clamps to width-1')
assert.equal(clampMarker.y,19,'a rounded y clamps to height-1')
assert.equal(normalizeCountMarkers([{id:'g',x:1,y:1,group:''}],20,20)[0].group,'1','an empty group defaults to 1')

console.log('Count annotations: numeric validation, group counts, duplication and limits passed')

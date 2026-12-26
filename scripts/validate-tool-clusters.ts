// Headless integrity validation of the MS Paint toolbox clusters in
// src/editor/constants/tool-clusters.ts against the tool registry
// (src/editor/constants/tools.ts). Both modules load headlessly (pure data).
import assert from 'node:assert/strict'
import { TOOL_MAP } from '../src/editor/constants/tools'
import {
  TOOL_CLUSTERS, TOOL_CLUSTER_IDS, TOOL_CLUSTER_MAP, toolClusterPanelId,
  toolClusterIdFromPanelId, isToolClusterPanelId,
} from '../src/editor/constants/tool-clusters'

// The six cluster ids are unique and every cluster is present in the map.
assert.strictEqual(new Set(TOOL_CLUSTER_IDS).size, TOOL_CLUSTER_IDS.length, 'cluster ids are unique')
for (const id of TOOL_CLUSTER_IDS) {
  assert.ok(TOOL_CLUSTER_MAP[id], `cluster ${id} is in TOOL_CLUSTER_MAP`)
}
assert.strictEqual(TOOL_CLUSTERS.length, TOOL_CLUSTER_IDS.length, 'one def per cluster id')

// Each cluster: unique id, non-empty tool list, no duplicate tools, and every
// tool id resolves in the registry.
for (const cluster of TOOL_CLUSTERS) {
  assert.ok(TOOL_CLUSTER_IDS.includes(cluster.id), `cluster id ${cluster.id} is a known cluster`)
  assert.ok(cluster.tools.length > 0, `cluster ${cluster.id} has at least one tool`)
  assert.strictEqual(new Set(cluster.tools).size, cluster.tools.length, `cluster ${cluster.id} has no duplicate tools`)
  for (const tool of cluster.tools) {
    assert.ok(TOOL_MAP[tool], `tool ${tool} in cluster ${cluster.id} exists in TOOL_MAP`)
  }
}

// Panel-id helpers round-trip and classify correctly.
for (const id of TOOL_CLUSTER_IDS) {
  const panelId = toolClusterPanelId(id)
  assert.strictEqual(panelId, `cluster:${id}`, `toolClusterPanelId builds cluster:${id}`)
  assert.strictEqual(toolClusterIdFromPanelId(panelId), id, 'the panel id round-trips back to the cluster')
  assert.strictEqual(isToolClusterPanelId(panelId), true, 'a cluster panel id is recognised')
}
assert.strictEqual(isToolClusterPanelId('color'), false, 'a non-cluster panel id is not a cluster')
assert.strictEqual(toolClusterIdFromPanelId('color'), null, 'a non-cluster panel id resolves to null')

console.log('tool clusters: ids unique, tools resolve in TOOL_MAP, and panel-id helpers round-trip verified.')

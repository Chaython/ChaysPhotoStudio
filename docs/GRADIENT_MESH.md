# Editable vector gradient mesh

Chay's Photo Studio now has an initial editable gradient-mesh model for ordinary vector Shape layers.

## Current workflow

1. Select an unlocked Shape layer that is not a Live Paint object.
2. In the Layers panel, choose **Create Gradient Mesh**. The initial mesh is a 3 × 3 regular grid.
3. Edit each node's color and local position in the Gradient Mesh section. Positions are percentages of the shape's own bounds; values may extend from -50% to 150% so nodes can be pulled beyond the original edge.
4. The mesh is clipped to the original vector shape outline. The shape remains a vector object with editable mesh data in the native project model; the raster canvas is generated only for display/compositing.

## Model and rendering

- Mesh rows and columns count nodes, not cells, and are constrained to 2–12.
- Nodes are stored row-major with normalized local coordinates, a HEX color and 0–100 opacity.
- Each quad is split into two triangles. Color and opacity are interpolated barycentrically across the triangles, then clipped to the owning vector path.
- Moving or resizing the shape retains the normalized mesh node positions.
- Node edits are committed through engine history and invalidate the layer/composite cache.

## Current limitations

This is an initial functional mesh foundation, not full Illustrator parity. It currently uses piecewise linear triangular interpolation rather than Illustrator's curved Coons-patch interpolation. Node editing is numeric in the Layers panel; direct canvas drag handles, tangent/handle editing, row/column insertion/deletion, edge/corner constraints, mesh conversion, gradient-mesh import/export and verified AI/PDF/SVG mesh round trips are not implemented. Mesh fill currently takes precedence over a shape's ordinary solid fill. Stroke remains rendered from the owning shape path.

## Validation status

Automated runtime and build validation is pending for this feature branch. Do not treat the feature as release-ready until typecheck, lint, rendering fixtures, native-project persistence and transform regressions pass.

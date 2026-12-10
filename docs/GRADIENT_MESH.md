# Editable vector gradient mesh

Chay's Photo Studio now has an initial editable gradient-mesh model for ordinary vector Shape layers.

## Current workflow

1. Select an unlocked Shape layer that is not a Live Paint object.
2. In the Layers panel, choose **Create Gradient Mesh**. The initial mesh is a 3 × 3 regular grid.
3. Edit each node's color and local position in the Gradient Mesh section. Positions are percentages of the shape's own bounds; values may extend from -50% to 150% so nodes can be pulled beyond the original edge.
4. Use the **Direct Selection** tool and drag a visible mesh node on the canvas. The preview updates while dragging; release commits one undoable move. Press Escape during a drag to restore the node's starting position.
5. Choose the exact adjacent row pair and column pair in the Layers panel, then use **Insert Row** or **Insert Column** to subdivide that interval. New nodes are initialized by averaging adjacent positions and opacity, with color blended in premultiplied-alpha space so transparent node RGB does not introduce fringes.
6. The mesh is clipped to the original vector shape outline. The shape remains a vector object with editable mesh data in the native project model; the raster canvas is generated only for display/compositing.

## Model and rendering

- Mesh rows and columns count nodes, not cells, and are constrained to 2–12.
- Nodes are stored row-major with normalized local coordinates, a HEX color and 0–100 opacity.
- Mesh cells retain piecewise-linear geometry for robust hit coverage, while their colour and opacity fields use bicubic Catmull–Rom sampling across a 4 × 4 node neighbourhood. Sampling is performed in premultiplied-alpha space to prevent transparent-node RGB fringes, clamps local coordinates to the cell boundary, rejects invalid cell indices and falls back safely if a prepared sample is stale or malformed, then clips to the owning vector path.
- Moving or resizing the shape retains the normalized mesh node positions.
- Mesh pixels are rendered through bounded 512 px tiles, so a large document does not need a second document-sized pixel buffer for the mesh preview.
- Numeric node edits and row/column insertion are committed through engine history and invalidate the layer/composite cache.
- Direct Selection displays the mesh lattice and node handles; node drags update the composite during the gesture and create one history entry on release.
- Row/column insertion can split any selected adjacent interval and initializes new nodes with linear position/opacity midpoint interpolation and premultiplied-alpha color interpolation. The central interval remains the default when no interval has been selected.

## Current limitations

This is an initial functional mesh foundation, not full Illustrator parity. The current renderer smooths colour and opacity with bicubic Catmull–Rom interpolation, but mesh geometry is still piecewise-linear and does not yet use Illustrator's curved Coons-patch surface or editable tangent handles. Direct node dragging and row/column insertion are implemented. Tangent/handle editing, edge/corner constraints, mesh conversion, native gradient-mesh import/export and verified AI/SVG mesh round trips are not implemented. PDF export preserves the rendered mesh appearance by embedding its raster preview because PDF does not provide an equivalent native mesh fill. Row/column insertion can target a selected adjacent interval; row/column deletion is available but currently removes only the central interior row or column. Mesh fill currently takes precedence over a shape's ordinary solid fill. Stroke remains rendered from the owning shape path.

## Validation status

Run `bun run gradient-mesh:validate` for targeted row/column insertion, alpha-correct midpoint initialization, interpolation, alpha handling, cell-edge continuity, out-of-range/non-finite sample coordinates, invalid cell indices, bounds, malformed-topology and byte-for-byte tiled-rendering checks. CI runs this validator alongside typecheck, lint and build-smoke. Native-project persistence and transform regressions still need dedicated coverage before release readiness.

# Clovercroft spec (2026-11-19)

Cozy tactile 3D spatial logic puzzle in Three.js + React + TypeScript. Works 100% offline: all 3D models procedural stylized low-poly Three.js geometry, all SFX synthesized with the Web Audio API. No external asset downloads.

## Core loop
Each level is a square grid (4x4 to 6x6) floating on a rounded, cutaway earth-and-grass island base.
1. Villager clues: on the left HUD, 3 to 6 "postcard clues" pinned to a warm corkboard. Each card: speaker icon, short rule text, live status. Grey = subject not yet placed. Soft amber = placed but rule violated. Mint green + checkmark = satisfied (marimba chime + subtle card pop).
2. Place and sculpt: pick a tile in the bottom TileTray, click a grid cell to place. Right-click or R rotates rotatable buildings (0|1|2|3 = N/E/S/W). Clicking a placed unlocked tile picks it back up.
3. Live feedback: hovering a cell shows a translucent ghost of the selected tile (tinted red when invalid/occupied). Hovering a clue card highlights its subject/target cells on the board with a pulsing gold ring. A gentle Hint button highlights one misplaced or unplaced tile's target cell.
4. Victory lap when all rules pass: HUD fades to a minimal banner; camera glides into a slow cinematic orbit; chimney smoke curls from all cottages; the Golden Retriever spawns at retriever_house, trots along the BFS stone_path / wooden_bridge route visiting every other house (brief tail-wag pause at each), and finishes with happy zoomies at dog_park.

## Visual direction ("Switch game" polish)
- Camera: OrthographicCamera + OrbitControls, enableDamping true, minPolarAngle PI/6, maxPolarAngle PI/2.6, clamped zoom.
- Lighting: warm golden-hour DirectionalLight with PCFSoftShadowMap (2048x2048 shadow map), HemisphereLight sky #cfe8ff / ground #7cb342, biome-matched pastel CSS background gradient.
- Drop-in bounce: elastic overshoot on placement (scale.y squash 0.85 then spring to 1.0) + ring of expanding, fading white dust puff spheres.
- Living world: trees sway on a sine wave; ponds have flat-shaded translucent water + animated foam ring; chimneys emit rising low-poly smoke spheres that scale down and fade out.
- Personal touch: player names their Golden Retriever on the title screen; the name shows on the victory banner and on a tiny sign for retriever_house. Title screen has a tiny wooden signpost in the corner: "Built for <name>" (name comes from a ?for= link; default "Built for you"). Dog naming field sits right below the Play button.

## Tiles
| Category | Types | Tags | Notes |
|---|---|---|---|
| Homes | blue_cottage, red_cottage, yellow_cottage, retriever_house | house, residential (+ dog_house) | Rotatable; clear front door + porch on local +Z |
| Shops and landmarks | bakery, flower_shop, dog_park, fountain | shop, landmark (+ noisy for bakery, park for dog_park) | Often locked pre-placed anchors |
| Nature | oak_tree, pine_tree, pond, flowerbed | tree, water, nature, scenic | Adjacent ponds merge edges visually |
| Infrastructure | stone_path, wooden_bridge | path, walkable | Auto-tiling via 4-neighbor bitmask N=1 E=2 S=4 W=8, connecting to adjacent paths and building front doors |
Each tile is a charming, distinct low-poly Group normalized to a 1x1 cell, pivot at bottom center y = 0.

## Campaign (12 levels)
- World 1, Clover Meadow, levels 1-4, 4x4, spring palette: basic adjacent_to, not_adjacent_to, connected_by_path.
- World 2, Brookside Bend, levels 5-8, 5x5, teal river palette: pre-placed water/rivers, wooden_bridge, facing rotation rules.
- World 3, Maple Heights, levels 9-12, 6x6, warm autumn palette: multi-house networks, distance_within, row_or_col_count, compound_and, finale "Dream Cul-de-Sac".

## Palette and type
- Sky gradient #CFE8FF to #FFF4E0. Grass #7CB342. Honey gold accent #E6A145 (buttons, rings, highlights). Card #FFF8EC with #D4A373 wood trim. Solved #4CAF50. Conflict #F59E0B (soft amber, never harsh red).
- Fonts: Fredoka for headers, Nunito for UI (self-hosted via @fontsource, already imported in src/index.css).
- Title: "Clovercroft: A Cozy Island Puzzle".

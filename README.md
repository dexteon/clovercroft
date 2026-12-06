# Clovercroft

A cozy 3D island puzzle game you play in your browser. **[Play it free](https://clovercroft.cyberautomations.com/)**, on a phone or a computer, with no download and no sign-up.

![A small grassy island with a pond, villager requests and a tray of cottage and tree tiles](public/og-image.jpg)

## How it plays

Each level is a tiny low-poly island and a few villagers. Every villager has one wish: a cottage next to the pond, a tree for shade, a porch that faces the sunset. Pick a tile from the tray, tap a cell to place it, and rotate it to turn the door. A level is solved when every villager card is happy at the same time.

Stuck? **Help** shows where the selected tile can still go, and **Hint** places one tile for you.

The levels run through five worlds: Clover Meadow, Brookside Bend, Maple Heights, Frost Hollow and Saltwind Cove. Later worlds add hills, rivers, roads and sunrise and sunset rules. Progress can be saved with a username and a PIN so you can keep playing on another device.

## Built with

- React, TypeScript and Vite
- three.js, with every mesh built in code (no model files)
- Sounds made in the browser with the Web Audio API
- A small Python save service (standard library and SQLite) behind nginx

## Run it locally

```bash
npm install
npm run dev
```

Optional saves in development: `PORT=8081 python deploy/save-api/server.py` (Vite proxies `/api` to it).

Tests: `npx vitest run`. Production build: `npm run build`.

## Project layout

- `src/engine`: puzzle rules, types and the solver that checks each level's solutions
- `src/levels`: the level data, one file per world
- `src/scene`: the three.js island
- `src/ui`: the React interface
- `deploy`: nginx config, the save API and the container stack
- `docs/SPEC.md`: the game design spec

## License

MIT. See [LICENSE](LICENSE).

<!-- ca-tracked-link -->
[cyberautomations.com](https://cyberautomations.com/?utm_source=github&utm_medium=readme&utm_campaign=clovercroft)

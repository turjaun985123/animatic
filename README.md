# Animatic 3 (alpha)

A 2.5D character engine for AI agents, rebuilt from scratch. Characters are JSON in, SVG out.

```js
import { characterGroup, svgDocument } from "animatic";
const hero = characterGroup({ hairStyle: "ponytail" }, { x: 200, y: 380, size: 70, yaw: 20, face: "happy", pose: "wave" });
const svg = svgDocument(400, 400, hero);
```

- `npm test` runs the tests (no dependencies needed).
- `npm install && npm run sheet` draws `out/sheet.png`.
- Agents use `drawCharacterTool` with `runDrawCharacter`.

## Status
Done: character design, expressions, 2.5D head turn (±28°), poses, agent tool.
Not yet: timeline, walking, lip sync, scenes, camera, video export.

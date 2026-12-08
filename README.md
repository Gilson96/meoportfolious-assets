# meoportfolious-assets

Every image, atlas and layout the MeoPortfolious game loads, served by GitHub Pages
(`https://gilson96.github.io/meoportfolious-assets`, the game's `VITE_ASSETS_URL`).

## How it was built

This project is AI-assisted. I designed the architecture across the three repositories using AI to write part of the code and the art.

## What the game loads

| Path | What it is |
|---|---|
| `World/world.png` + `world_atlas.json` | Everything outside: trees, flowers, fountain, lake, lamps and glow, fences, rocks, bench, info boards, the fisherman, key prompts and speech balloons. The JSON also holds every animation (`anims`, for Phaser's `anims.fromJSON`) and the `ui` scale and prompt keys. **Built.** |
| `World/ground.webp` | The map's ground tiles baked into one image. **Built** from `Map/map.tmj`. |
| `World/layout.json` | Where everything outside goes: `resources` (frame, position, collider), the shops' extras (info board, door, prompt), animation settings and the spawn point. **Edit by hand.** |
| `Interiors/<shop>.png` + `<shop>_atlas.json` | A shop's inside: `room` (walls and floor decor baked in) plus its furniture. Loaded the first time the shop is entered. **Built.** |
| `Interiors/layout.json` | Each interior's spawn, exit, walls, interactions (with their prompt id), furniture (y-sorted with the player) and `background` decor (baked into `room`). **Edit by hand.** |
| `Shop/`, `Pet/`, `Player/` | Shop exteriors, pets and outfits, one image and atlas each. The backend's `textureURL` / `atlasURL` point here. |
| `Games/` | The arcade games, opened in an iframe. |
| `UI/coin.png`, `Preview/` | The credits icon, and pet/outfit preview images. |
| `UI/spinner.png` | The loading spinner: 8 frames in a row, played by the page with CSS. **Built.** |
| `UI/skills/<icon>.svg` | Brand logos for the About and info-board panels (Simple Icons, CC0, in brand colour). The backend's `icon` names pick them; add an SVG here for a new one. |

## Sources (not loaded by the game)

| Path | What it is |
|---|---|
| `Resources/` | The piece library: room pictures, furniture and map decorations. |
| `Source/animations/` | Animation strips (one row of frames) and the fisherman's pieces. |
| `Source/boards/`, `Source/furniture/`, `Source/resources_local.*` | Extra pieces: info boards and badge, redrawn furniture, resized rocks. |
| `Source/prompts.json` | The key prompts: `id → { key, label }`. |
| `Source/speech.json` | The speech balloons: `id → text`. |
| `Source/fonts/` | Pixelify Sans, used to draw the prompts and balloons. |
| `Source/art-work/` | The raw PixelLab art these pieces were made from. |
| `Map/map.tmj`, `Tiles/` | The Tiled map and its tileset. |

## Rebuilding

After changing a piece, an animation, a prompt, a balloon, the map, or an interior's
`background`, rebuild the atlases:

```bash
cd tools && npm install && npm run build
```

Moving resources, colliders or furniture only needs an edit to a `layout.json`. Push, and the
game picks the change up on its next deploy.

Outfit and pet atlases with a walk cycle come from a PixelLab character:

```bash
node tools/build-outfit-atlas.mjs <pixellab character id> <key> [animation] [out dir]
```

## Adding a shop interior

1. Add `<shop>-room` (512×384, an empty room) and its furniture to `Resources/`, or furniture
   to `Source/furniture/`.
2. Add `Interiors/layout.json` → `<shop>`: `spawn`, `exit`, `walls`, `interactions`, `furniture`,
   `background`. The key is the shop's backend `sprite_key`.
3. Run `npm run build` in `tools/`. The game can enter any shop that has an entry here.

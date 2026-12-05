// Builds the game's atlases from the pieces in Resources/ and Source/:
//   World/world.png + world_atlas.json        every frame the outside map uses, animations included
//   Interiors/<shop>.png + <shop>_atlas.json  "room" (the room with its wall and floor decor baked in)
//                                             plus the furniture drawn on top of the player
// Layouts are read from World/layout.json and Interiors/layout.json. Re-run after changing a frame,
// an animation, or an interior's background:  cd tools && npm install && npm run build
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PNG } from 'pngjs'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const at = (...p) => path.join(root, ...p)
const readJson = (...p) => JSON.parse(fs.readFileSync(at(...p), 'utf8'))
const readPng = (...p) => PNG.sync.read(fs.readFileSync(at(...p)))
const PAD = 2

const blank = (width, height) => {
  const png = new PNG({ width, height })
  png.data.fill(0)
  return png
}

const crop = (src, x, y, w, h) => {
  const out = blank(w, h)
  PNG.bitblt(src, out, x, y, w, h, 0, 0)
  return out
}

// alpha-composites src over dst at (dx, dy)
const drawOver = (dst, src, dx, dy) => {
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      const tx = dx + x, ty = dy + y
      if (tx < 0 || ty < 0 || tx >= dst.width || ty >= dst.height) continue
      const s = (y * src.width + x) * 4, d = (ty * dst.width + tx) * 4
      const sa = src.data[s + 3] / 255
      if (sa === 0) continue
      const da = dst.data[d + 3] / 255
      const oa = sa + da * (1 - sa)
      for (let c = 0; c < 3; c++)
        dst.data[d + c] = Math.round((src.data[s + c] * sa + dst.data[d + c] * da * (1 - sa)) / oa)
      dst.data[d + 3] = Math.round(oa * 255)
    }
  }
}

// frames of an existing atlas, as { name: { image, pivot } }
const atlasPieces = (pngPath, jsonPath) => {
  const png = readPng(pngPath)
  const { frames } = readJson(jsonPath)
  return Object.fromEntries(Object.entries(frames).map(([name, { frame: f, pivot }]) =>
    [name, { image: crop(png, f.x, f.y, f.w, f.h), pivot: pivot ?? { x: 0.5, y: 0.5 } }]))
}

// horizontal strip -> name-0, name-1, ...
const stripPieces = (name, file, count, pivot) => {
  const png = readPng('Source/animations', file)
  const w = png.width / count
  return Object.fromEntries(Array.from({ length: count }, (_, i) =>
    [`${name}-${i}`, { image: crop(png, i * w, 0, w, png.height), pivot }]))
}

const glow = (size) => {
  // the lamps' warm halo, drawn additively in game
  const png = blank(size, size)
  const stops = [[0, [255, 214, 120, 1]], [0.4, [255, 170, 60, 0.45]], [1, [255, 140, 40, 0]]]
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const t = Math.min(1, Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / (size / 2))
    const i = t <= 0.4 ? 0 : 1
    const [t0, c0] = stops[i], [t1, c1] = stops[i + 1]
    const k = (t - t0) / (t1 - t0)
    const c = c0.map((v, j) => v + (c1[j] - v) * k)
    png.data.set([c[0], c[1], c[2], c[3] * 255].map(Math.round), (y * size + x) * 4)
  }
  return png
}

// shelf-packs pieces into one texture and writes the Phaser JSON hash atlas next to it
const writeAtlas = (dir, name, pieces, maxWidth = 1024) => {
  const entries = Object.entries(pieces).sort(([, a], [, b]) => b.image.height - a.image.height)
  let x = PAD, y = PAD, shelf = 0, width = 0
  const placed = entries.map(([frameName, piece]) => {
    const { width: w, height: h } = piece.image
    if (x + w + PAD > maxWidth) { x = PAD; y += shelf + PAD; shelf = 0 }
    const spot = { frameName, piece, x, y }
    x += w + PAD
    shelf = Math.max(shelf, h)
    width = Math.max(width, x)
    return spot
  })
  const out = blank(width, y + shelf + PAD)
  const frames = {}
  for (const { frameName, piece, x, y } of placed) {
    const { width: w, height: h } = piece.image
    PNG.bitblt(piece.image, out, 0, 0, w, h, x, y)
    frames[frameName] = { frame: { x, y, w, h }, rotated: false, trimmed: false, spriteSourceSize: { x: 0, y: 0, w, h }, sourceSize: { w, h }, pivot: piece.pivot }
  }
  fs.mkdirSync(at(dir), { recursive: true })
  fs.writeFileSync(at(dir, `${name}.png`), PNG.sync.write(out, { colorType: 6 }))
  fs.writeFileSync(at(dir, `${name}_atlas.json`), JSON.stringify({ frames, meta: { image: `${name}.png`, format: 'RGBA8888', size: { w: out.width, h: out.height }, scale: '1' } }))
  console.log(`${dir}/${name}.png  ${out.width}x${out.height}  ${Object.keys(frames).length} frames`)
}

const library = {
  ...atlasPieces('Resources/resources_packed.png', 'Resources/resources_atlas.json'),
  ...atlasPieces('Source/resources_local.png', 'Source/resources_local_atlas.json'),
}
const image = (dir, file, pivot) => ({ image: readPng('Source', dir, file), pivot })
const BOTTOM = { x: 0.5, y: 1 }
const CENTER = { x: 0.5, y: 0.5 }

// ---- world
const world = readJson('World/layout.json')
const ANIMATION_FILES = { 'lamp-post': 'lamp.png' }
const worldPieces = {
  'info-badge': image('boards', 'info-badge.png', CENTER),
  'lamp-glow': { image: glow(64), pivot: CENTER },
  'fisherman-boat': image('animations', 'fisherman-boat.png', CENTER),
  ...stripPieces('fisherman', 'fisherman.png', 9, CENTER),
}
for (const key of Object.keys(world.shops).filter((key) => world.shops[key].board))
  worldPieces[`board-${key}`] = image('boards', `${key}.png`, BOTTOM)
for (const [name, { frames }] of Object.entries(world.animations))
  Object.assign(worldPieces, stripPieces(name, ANIMATION_FILES[name] ?? `${name}.png`, frames, library[name].pivot))
for (const { frame } of world.resources)
  if (!world.animations[frame]) worldPieces[frame] = library[frame]
writeAtlas('World', 'world', worldPieces, 2048)

// ---- interiors
const furniture = (name) => {
  const file = `${name}.png`
  if (fs.existsSync(at('Source/furniture', file))) return image('furniture', file, BOTTOM)
  return { image: library[name].image, pivot: BOTTOM }
}
for (const [shop, interior] of Object.entries(readJson('Interiors/layout.json'))) {
  const roomName = `${shop.replace('_', '-')}-room`
  const room = blank(library[roomName].image.width, library[roomName].image.height)
  drawOver(room, library[roomName].image, 0, 0)
  for (const { frame, x, y } of interior.background) {
    const piece = furniture(frame).image
    drawOver(room, piece, Math.round(x - piece.width / 2), y - piece.height)
  }
  const pieces = { room: { image: room, pivot: { x: 0, y: 0 } } }
  for (const { frame } of interior.furniture) pieces[frame] = furniture(frame)
  writeAtlas('Interiors', shop, pieces)
}

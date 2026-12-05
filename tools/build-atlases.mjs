// Builds the game's atlases from the pieces in Resources/ and Source/:
//   World/world.png + world_atlas.json        every frame the outside map uses, animations included:
//                                             the fisherman (boat, line, bobber and man baked together,
//                                             rocking on the water)
//                                             the key prompts listed in Source/prompts.json and the
//                                             speech balloons in Source/speech.json
//   World/ground.webp                         the map's ground tiles (Map/map.tmj) baked into one image
//                                             (lossless WebP: ~17 KB where the PNG is 1.5 MB)
//   UI/spinner.png                            the loading spinner: 8 frames in a row, played by the page
//                                             with CSS (it shows before any atlas has loaded)
//   Interiors/<shop>.png + <shop>_atlas.json  "room" (the room with its wall and floor decor baked in)
//                                             plus the furniture drawn on top of the player
// Layouts are read from World/layout.json and Interiors/layout.json. Re-run after changing a frame,
// an animation, or an interior's background:  cd tools && npm install && npm run build
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PNG } from 'pngjs'
import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas'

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

// the lamps' warm halo (drawn additively in game), pulsing: lamp-glow-0..11, one breath per loop
const glowPieces = (count = 12, size = 64) => {
  const canvasSize = Math.ceil(size * 1.2)
  return Object.fromEntries(Array.from({ length: count }, (_, i) => {
    const t = (1 - Math.cos((2 * Math.PI * i) / count)) / 2
    const radius = (size / 2) * (0.95 + 0.2 * t)
    const canvas = createCanvas(canvasSize, canvasSize)
    const ctx = canvas.getContext('2d')
    const c = canvasSize / 2
    const gradient = ctx.createRadialGradient(c, c, 0, c, c, radius)
    gradient.addColorStop(0, 'rgba(255, 214, 120, 1)')
    gradient.addColorStop(0.4, 'rgba(255, 170, 60, 0.45)')
    gradient.addColorStop(1, 'rgba(255, 140, 40, 0)')
    ctx.globalAlpha = 0.15 + 0.2 * t
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, canvasSize, canvasSize)
    return [`lamp-glow-${i}`, { image: fromCanvas(canvas), pivot: CENTER }]
  }))
}

// shelf-packs pieces into one texture and writes the Phaser JSON hash atlas next to it
const writeAtlas = (dir, name, pieces, maxWidth = 1024, extra = {}) => {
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
  fs.writeFileSync(at(dir, `${name}_atlas.json`), JSON.stringify({ ...extra, frames, meta: { image: `${name}.png`, format: 'RGBA8888', size: { w: out.width, h: out.height }, scale: '1' } }))
  console.log(`${dir}/${name}.png  ${out.width}x${out.height}  ${Object.keys(frames).length} frames`)
}

const fromCanvas = (canvas) => {
  const png = blank(canvas.width, canvas.height)
  png.data = Buffer.from(canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data)
  return png
}

// ---- fisherman: an old man fishing from a boat, every animation frame drawn in one piece
// rod tip per frame in the man's 88x88 frame; the bobber bobs a pixel or two over the cycle
const ROD_TIPS = [[15, 26], [15, 27], [15, 26], [12, 27], [12, 29], [12, 30], [12, 30], [13, 30], [15, 28]]
const MAN = { x: -2, y: -18, size: 88 }
const BOBBER = { x: -64, y: 12 }
const fishermanPieces = async () => {
  const boat = await loadImage(at('Source/animations/fisherman-boat.png'))
  const man = await loadImage(at('Source/animations/fisherman.png'))
  const origin = { x: 68, y: 64 }
  const [w, h] = [118, 100]
  return Object.fromEntries(ROD_TIPS.map(([tx, ty], i) => {
    const canvas = createCanvas(w, h)
    const ctx = canvas.getContext('2d')
    const wave = (amount) => Math.round(amount - amount * Math.cos((2 * Math.PI * i) / ROD_TIPS.length))
    // the whole boat rides the water up to 2px down and back over one loop
    ctx.translate(origin.x, origin.y + wave(1))
    ctx.drawImage(boat, -boat.width / 2, -boat.height / 2)
    const bob = wave(0.75)
    const bx = BOBBER.x, by = BOBBER.y + bob
    // thin line from the rod tip to the bobber, with a little slack
    const x1 = MAN.x + tx - MAN.size / 2, y1 = MAN.y + ty - MAN.size / 2
    ctx.strokeStyle = 'rgba(242, 242, 242, 0.9)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(x1, y1)
    ctx.quadraticCurveTo((x1 + bx) / 2 - 2, (y1 + by) / 2 + 8, bx, by - 1)
    ctx.stroke()
    ctx.fillStyle = '#ffffff'
    ctx.beginPath(); ctx.arc(bx, by, 2, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = '#d83a2e'
    ctx.beginPath(); ctx.arc(bx, by - 1, 1.5, 0, Math.PI * 2); ctx.fill()
    ctx.drawImage(man, i * MAN.size, 0, MAN.size, MAN.size, MAN.x - MAN.size / 2, MAN.y - MAN.size / 2, MAN.size, MAN.size)
    return [`fisherman-${i}`, { image: fromCanvas(canvas), pivot: { x: origin.x / w, y: origin.y / h } }]
  }))
}

// ---- key prompts: "[ O ] Read the board" pills whose keycap presses down and up, plus a pop-in
// (prompt-<id>-in-0..1, scaling up and fading in) that chains into that loop. Drawn at PROMPT_RES
// times their size (they hold text) and shown at 1 / PROMPT_RES in game. The pivot is 12px above
// the pill, just under the tail's tip: a prompt is placed right under what it points at.
GlobalFonts.registerFromPath(at('Source/fonts/PixelifySans.woff2'), 'Pixelify Sans')
const PROMPT_RES = 3
const KEYCAP_PRESS = [0, 0.75, 1.5, 0.75]
// the keycap rests up, presses down, holds, comes back: frame indexes played at PROMPT_FRAME_RATE
const PROMPT_SEQUENCE = [0, 0, 1, 2, 2, 3]
const PROMPT_FRAME_RATE = 4.35
const POP_IN = [{ scale: 0.8, alpha: 0.35 }, { scale: 1.08, alpha: 0.85 }]
const POP_IN_FRAME_RATE = 12
const roundRect = (ctx, x, y, w, h, r) => { ctx.beginPath(); ctx.roundRect(x, y, w, h, r) }
const promptPieces = (prompts) => {
  const H = 24, PAD_X = 8, CAP = 16, MARGIN = 4, ABOVE = 12
  const pieces = {}
  for (const [id, { key, label }] of Object.entries(prompts)) {
    const measure = createCanvas(1, 1).getContext('2d')
    measure.font = '600 11px "Pixelify Sans"'
    const width = PAD_X + CAP + 6 + measure.measureText(label).width + PAD_X + 2
    const left = -width / 2
    const [cw, ch] = [Math.ceil((width + 2 * MARGIN) * PROMPT_RES), Math.ceil((H + 6 + 2 * MARGIN) * PROMPT_RES)]
    // the pill's centre in the canvas
    const center = { x: cw / 2, y: (H / 2 + 4 + MARGIN) * PROMPT_RES }
    const pivot = { x: 0.5, y: (center.y - ABOVE * PROMPT_RES) / ch }
    const draw = (name, { press = 0, scale = 1, alpha = 1 }) => {
      const canvas = createCanvas(cw, ch)
      const ctx = canvas.getContext('2d')
      ctx.translate(center.x, center.y)
      ctx.scale(PROMPT_RES * scale, PROMPT_RES * scale)
      ctx.globalAlpha = alpha
      ctx.fillStyle = 'rgba(0, 0, 0, 0.25)'
      roundRect(ctx, left, -H / 2 + 2, width, H, H / 2); ctx.fill()
      ctx.fillStyle = 'rgba(43, 33, 24, 0.94)'
      roundRect(ctx, left, -H / 2, width, H, H / 2); ctx.fill()
      ctx.strokeStyle = '#e8b84a'
      ctx.lineWidth = 1.5
      ctx.stroke()
      // little tail pointing at what the prompt is about
      ctx.beginPath(); ctx.moveTo(-4, -H / 2 + 0.5); ctx.lineTo(4, -H / 2 + 0.5); ctx.lineTo(0, -H / 2 - 4); ctx.closePath(); ctx.fill()
      ctx.beginPath(); ctx.moveTo(-4, -H / 2); ctx.lineTo(0, -H / 2 - 4); ctx.lineTo(4, -H / 2); ctx.stroke()

      const capX = left + PAD_X + CAP / 2 + 1
      ctx.fillStyle = '#9a6b1f'
      roundRect(ctx, capX - CAP / 2, -CAP / 2 + 2 + press, CAP, CAP, 4); ctx.fill()
      ctx.fillStyle = '#f3d98a'
      roundRect(ctx, capX - CAP / 2, -CAP / 2 + press, CAP, CAP - 1, 4); ctx.fill()
      ctx.textBaseline = 'middle'
      ctx.textAlign = 'center'
      ctx.fillStyle = '#3a2a14'
      ctx.font = '700 11px "Pixelify Sans"'
      ctx.fillText(key.toUpperCase(), capX, -1 + press)
      ctx.textAlign = 'left'
      ctx.fillStyle = '#f6efe0'
      ctx.font = '600 11px "Pixelify Sans"'
      ctx.fillText(label, capX + CAP / 2 + 6, 0)
      pieces[name] = { image: fromCanvas(canvas), pivot }
    }
    KEYCAP_PRESS.forEach((press, i) => draw(`prompt-${id}-${i}`, { press }))
    POP_IN.forEach((pop, i) => draw(`prompt-${id}-in-${i}`, pop))
  }
  return pieces
}

// ---- speech balloons: comic-style balloons with their whole text, speech-<id>. Drawn at PROMPT_RES
// like the prompts; the pivot is the tail's tip, so a balloon is placed right over its speaker.
const speechPieces = (speech) => {
  const PAD_X = 16, PAD_Y = 12, TAIL = 10, MAX_WIDTH = 280, LINE = 24, FONT = '16px "Pixelify Sans"'
  const measure = createCanvas(1, 1).getContext('2d')
  measure.font = FONT
  return Object.fromEntries(Object.entries(speech).map(([id, text]) => {
    // greedy word wrap at MAX_WIDTH
    const lines = text.split(' ').reduce((acc, word) => {
      const last = acc[acc.length - 1]
      if (last && measure.measureText(`${last} ${word}`).width <= MAX_WIDTH) acc[acc.length - 1] = `${last} ${word}`
      else acc.push(word)
      return acc
    }, [])
    const width = Math.ceil(Math.max(...lines.map((line) => measure.measureText(line).width))) + PAD_X * 2
    const height = lines.length * LINE + PAD_Y * 2
    const [cw, ch] = [(width + 8) * PROMPT_RES, (height + TAIL + 6) * PROMPT_RES]
    const tip = { x: cw / 2, y: (height + TAIL + 2) * PROMPT_RES }
    const canvas = createCanvas(cw, ch)
    const ctx = canvas.getContext('2d')
    ctx.translate(tip.x, tip.y)
    ctx.scale(PROMPT_RES, PROMPT_RES)
    const top = -height - TAIL
    ctx.fillStyle = 'rgba(0, 0, 0, 0.25)'
    roundRect(ctx, -width / 2 + 3, top + 3, width, height, 8); ctx.fill()
    ctx.fillStyle = '#fff6dc'
    ctx.strokeStyle = '#2b2118'
    ctx.lineWidth = 2
    roundRect(ctx, -width / 2, top, width, height, 8); ctx.fill(); ctx.stroke()
    // tail, with the balloon's fill painted over where it meets the box
    ctx.beginPath(); ctx.moveTo(-TAIL, -TAIL - 1); ctx.lineTo(TAIL, -TAIL - 1); ctx.lineTo(0, 0); ctx.closePath(); ctx.fill()
    ctx.beginPath(); ctx.moveTo(-TAIL, -TAIL); ctx.lineTo(0, 0); ctx.lineTo(TAIL, -TAIL); ctx.stroke()
    ctx.fillRect(-TAIL + 1, -TAIL - 3, TAIL * 2 - 2, 4)
    ctx.fillStyle = '#2b2118'
    ctx.font = FONT
    ctx.textBaseline = 'middle'
    lines.forEach((line, i) => ctx.fillText(line, -width / 2 + PAD_X, top + PAD_Y + LINE * i + LINE / 2))
    return [`speech-${id}`, { image: fromCanvas(canvas), pivot: { x: tip.x / cw, y: tip.y / ch } }]
  }))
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
const prompts = readJson('Source/prompts.json')
const ANIMATION_FILES = { 'lamp-post': 'lamp.png' }
const worldPieces = {
  'info-badge': image('boards', 'info-badge.png', CENTER),
  ...glowPieces(),
  ...(await fishermanPieces()),
  ...promptPieces(prompts),
  ...speechPieces(readJson('Source/speech.json')),
}
for (const key of Object.keys(world.shops).filter((key) => world.shops[key].board))
  worldPieces[`board-${key}`] = image('boards', `${key}.png`, BOTTOM)
// animations not drawn above come from a horizontal strip in Source/animations
for (const [name, { frames }] of Object.entries(world.animations))
  if (!worldPieces[`${name}-0`]) Object.assign(worldPieces, stripPieces(name, ANIMATION_FILES[name] ?? `${name}.png`, frames, library[name].pivot))
for (const { frame } of world.resources)
  if (!world.animations[frame]) worldPieces[frame] = library[frame]
// Every animation, in Phaser's format: the game creates them all with anims.fromJSON().
// A resource that doesn't loop plays, then waits the middle of its rest range before playing again.
const frameList = (name, indexes) => indexes.map((i) => ({ key: 'world', frame: `${name}-${i}` }))
const range = (n) => [...Array(n).keys()]
const anims = [
  ...Object.entries(world.animations).map(([key, { frames, frameRate, loop, rest = [0, 0] }]) => ({
    key, frames: frameList(key, range(frames)), frameRate, repeat: -1, repeatDelay: loop ? 0 : Math.round((rest[0] + rest[1]) / 2),
  })),
  ...Object.keys(prompts).flatMap((id) => [
    { key: `prompt-${id}`, frames: frameList(`prompt-${id}`, PROMPT_SEQUENCE), frameRate: PROMPT_FRAME_RATE, repeat: -1 },
    { key: `prompt-${id}-in`, frames: frameList(`prompt-${id}-in`, range(POP_IN.length)), frameRate: POP_IN_FRAME_RATE, repeat: 0 },
  ]),
]
// the game also reads the scale its prompts and balloons are shown at, and each prompt's key
const ui = {
  scale: 1 / PROMPT_RES,
  promptKeys: Object.fromEntries(Object.entries(prompts).map(([id, { key }]) => [id, key])),
}
writeAtlas('World', 'world', worldPieces, 2048, { anims: { anims }, ui })

// ---- ground: Map/map.tmj's Base layer drawn once, so the game draws one image instead of every tile
{
  const map = readJson('Map/map.tmj')
  const base = map.layers.find((layer) => layer.name === 'Base')
  const tileset = map.tilesets.find((t) => t.name === 'concrete_grass')
  const tiles = readPng('Tiles/concrete_grass.png')
  const raw = Buffer.from(base.data, 'base64')
  const size = map.tilewidth
  const ground = blank(map.width * size, map.height * size)
  for (let i = 0; i < map.width * map.height; i++) {
    const index = (raw.readUInt32LE(i * 4) & 0x1fffffff) - tileset.firstgid
    if (index < 0 || index >= tileset.tilecount) continue
    PNG.bitblt(tiles, ground, (index % tileset.columns) * size, Math.floor(index / tileset.columns) * size, size, size, (i % map.width) * size, Math.floor(i / map.width) * size)
  }
  const canvas = createCanvas(ground.width, ground.height)
  const ctx = canvas.getContext('2d')
  const imageData = ctx.createImageData(ground.width, ground.height)
  imageData.data.set(ground.data)
  ctx.putImageData(imageData, 0, 0)
  fs.writeFileSync(at('World/ground.webp'), await canvas.encode('webp', 100))
  console.log(`World/ground.webp  ${ground.width}x${ground.height}`)
}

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

// ---- loading spinner: 8 gold pixel dots on a ring; each fades out in 4 steps after its turn, so a
// bright head runs clockwise. 8 frames side by side, drawn at 2x (56px shown) for HiDPI screens.
{
  const DOTS = 8, SIZE = 112, DOT = 16, RING = 38, OUTLINE = 4
  const canvas = createCanvas(SIZE * DOTS, SIZE)
  const ctx = canvas.getContext('2d')
  for (let frame = 0; frame < DOTS; frame++) {
    for (let dot = 0; dot < DOTS; dot++) {
      const age = (frame - dot + DOTS) % DOTS
      ctx.globalAlpha = 1 - (0.85 * Math.floor(age / 2)) / 4
      const angle = (2 * Math.PI * dot) / DOTS
      ctx.save()
      ctx.translate(Math.round(frame * SIZE + SIZE / 2 + Math.sin(angle) * RING), Math.round(SIZE / 2 - Math.cos(angle) * RING))
      ctx.fillStyle = '#2b1a10'
      ctx.fillRect(-DOT / 2 - OUTLINE, -DOT / 2 - OUTLINE, DOT + 2 * OUTLINE, DOT + 2 * OUTLINE)
      ctx.fillStyle = '#f6c445'
      ctx.fillRect(-DOT / 2, -DOT / 2, DOT, DOT)
      ctx.restore()
    }
  }
  fs.writeFileSync(at('UI/spinner.png'), await canvas.encode('png'))
  console.log(`UI/spinner.png  ${canvas.width}x${canvas.height}`)
}

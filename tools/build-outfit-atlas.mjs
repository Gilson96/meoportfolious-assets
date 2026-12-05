import fs from 'node:fs'
import zlib from 'node:zlib'


const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = (buf) => {
  let c = 0xffffffff
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

const decode = (file) => {
  const buf = fs.readFileSync(file)
  let pos = 8, w, h, idat = []
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos)
    const type = buf.toString('ascii', pos + 4, pos + 8)
    const data = buf.subarray(pos + 8, pos + 8 + len)
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); if (data[8] !== 8 || data[9] !== 6 || data[12] !== 0) throw new Error('need 8-bit RGBA non-interlaced') }
    if (type === 'IDAT') idat.push(data)
    pos += 12 + len
  }
  const raw = zlib.inflateSync(Buffer.concat(idat))
  const stride = w * 4
  const px = Buffer.alloc(h * stride)
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)]
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x]
      const a = x >= 4 ? px[y * stride + x - 4] : 0
      const b = y > 0 ? px[(y - 1) * stride + x] : 0
      const c = x >= 4 && y > 0 ? px[(y - 1) * stride + x - 4] : 0
      let r
      if (f === 0) r = v
      else if (f === 1) r = v + a
      else if (f === 2) r = v + b
      else if (f === 3) r = v + ((a + b) >> 1)
      else {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c)
        r = v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)
      }
      px[y * stride + x] = r & 0xff
    }
  }
  return { w, h, px }
}


// Builds a player outfit atlas with the walk cycle packed in, the same layout the default
// player atlas uses: `<direction>` (rotation) and `<direction>_frame_000..N` (walk frames).
// Player.tsx's createWalkAnimations() picks the `_frame_` ones up, so no other code is needed.
//
//   node tools/build-outfit-atlas.mjs <pixellab character id> <key> [animation name] [out dir]
//
// e.g. node tools/build-outfit-atlas.mjs 48e240f1-... casual_hoodie_set
// Writes <out dir, default Player>/<key>.png and <key>_atlas.json. Works for pets too
// (e.g. ... golden_retriever walk Pet).
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'

const [id, key, animName = 'walk', outDirArg = 'Player'] = process.argv.slice(2)
if (!id || !key) { console.error('usage: build-outfit-atlas.mjs <character id> <outfit key> [animation name]'); process.exit(1) }

const DIRECTIONS = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east']
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'outfit-'))
const zip = path.join(tmp, 'c.zip')
execFileSync('curl', ['-sfL', '-o', zip, `https://api.pixellab.ai/mcp/characters/${id}/download?states=${id}`])
execFileSync('unzip', ['-o', '-q', zip, '-d', tmp])
const stateDir = fs.readdirSync(tmp).map((n) => path.join(tmp, n)).find((p) => fs.existsSync(path.join(p, 'rotations')))
if (!stateDir) throw new Error('no state folder in the download')

const animDir = path.join(stateDir, 'animations', animName)
if (!fs.existsSync(animDir)) {
  const have = fs.existsSync(path.join(stateDir, 'animations')) ? fs.readdirSync(path.join(stateDir, 'animations')) : []
  throw new Error(`no "${animName}" animation on this character (has: ${have.join(', ') || 'none'})`)
}

const cells = []
for (const dir of DIRECTIONS) {
  const rot = decode(path.join(stateDir, 'rotations', `${dir}.png`))
  cells.push({ name: dir, ...rot })
  const frameDir = path.join(animDir, dir)
  if (!fs.existsSync(frameDir)) throw new Error(`missing ${animName}/${dir}`)
  fs.readdirSync(frameDir).filter((f) => f.endsWith('.png')).sort().forEach((f, i) => {
    cells.push({ name: `${dir}_frame_${String(i).padStart(3, '0')}`, ...decode(path.join(frameDir, f)) })
  })
}

const size = cells[0].w
if (cells.some((c) => c.w !== size || c.h !== size)) throw new Error('frames are not all the same size')
const cols = 8
const rowsN = Math.ceil(cells.length / cols)
const W = cols * size, H = rowsN * size
const sheet = Buffer.alloc(W * H * 4)
const frames = {}
cells.forEach((c, i) => {
  const x = (i % cols) * size, y = Math.floor(i / cols) * size
  for (let r = 0; r < size; r++) c.px.copy(sheet, ((y + r) * W + x) * 4, r * size * 4, (r + 1) * size * 4)
  frames[c.name] = {
    frame: { x, y, w: size, h: size }, rotated: false, trimmed: false,
    spriteSourceSize: { x: 0, y: 0, w: size, h: size }, sourceSize: { w: size, h: size }, pivot: { x: 0.5, y: 0.5 },
  }
})

const raw = Buffer.alloc(H * (W * 4 + 1))
for (let y = 0; y < H; y++) sheet.copy(raw, y * (W * 4 + 1) + 1, y * W * 4, (y + 1) * W * 4)
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}
const ihdr = Buffer.alloc(13)
ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 6

const outDir = path.resolve(outDirArg)
fs.mkdirSync(outDir, { recursive: true })
fs.writeFileSync(path.join(outDir, `${key}.png`), Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
]))
fs.writeFileSync(path.join(outDir, `${key}_atlas.json`), JSON.stringify({
  frames,
  meta: { app: 'scripts/build-outfit-atlas.mjs', image: `${key}.png`, format: 'RGBA8888', size: { w: W, h: H }, scale: '1' },
}, null, 2))
fs.rmSync(tmp, { recursive: true, force: true })
const perDir = cells.filter((c) => c.name.startsWith('east_frame_')).length
console.log(`${key}: ${cells.length} frames (${perDir} walk frames per direction), ${W}x${H}`)

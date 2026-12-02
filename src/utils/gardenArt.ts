// Authored vector geometry. Seeded hashes only: the same tree and score always look alike.
type Point = { x: number; y: number }
export type Limb = {
  id: number
  path: string
  width: number
  tip: Point
  born: number
  growth: number
}
export type Foliage = {
  id: number
  x: number
  y: number
  angle: number
  size: number
  shade: number
  flower: boolean
  fruit: boolean
}
const clamp = (value: number) => Math.max(0, Math.min(1, value))
function hash(seed: string) {
  let value = 2166136261
  for (const char of seed) {
    value ^= char.charCodeAt(0)
    value = Math.imul(value, 16777619)
  }
  return value >>> 0
}
export function treeDrawing(score: number, seed: string) {
  score = Math.max(0, Math.min(100, score))
  const base = hash(seed),
    noise = (n: number) => {
      let v = (base + Math.imul(n + 1, 374761393)) >>> 0
      v = Math.imul(v ^ (v >>> 13), 1274126177)
      return ((v ^ (v >>> 16)) >>> 0) / 4294967295
    }
  const limbs: Limb[] = [],
    leaves: Foliage[] = []
  let serial = 0
  function limb(start: Point, end: Point, width: number, born: number) {
    const id = serial++,
      growth = clamp((score - born + 1) / 18)
    const tip = { x: start.x + (end.x - start.x) * growth, y: start.y + (end.y - start.y) * growth }
    const dx = tip.x - start.x,
      dy = tip.y - start.y
    const path = `M${start.x.toFixed(2)},${start.y.toFixed(2)} C${(start.x + dx * 0.18).toFixed(2)},${(start.y + dy * 0.52).toFixed(2)} ${(start.x + dx * 0.65).toFixed(2)},${(start.y + dy * 0.9).toFixed(2)} ${tip.x.toFixed(2)},${tip.y.toFixed(2)}`
    const result = { id, path, width, tip, born, growth }
    if (score >= born) limbs.push(result)
    return result
  }
  function foliage(branch: Limb, count: number, radius: number) {
    for (let j = 0; j < count; j++) {
      const id = branch.id * 20 + j,
        opening = clamp((score - branch.born - j * 0.6 + 2) / 14)
      if (!opening || !branch.growth) continue
      const angle = noise(id + 200) * Math.PI * 2,
        spread = Math.sqrt(noise(id + 700)) * radius
      leaves.push({
        id,
        x: branch.tip.x + Math.cos(angle) * spread,
        y: branch.tip.y + Math.sin(angle) * spread * 0.7,
        angle: noise(id + 100) * 220 - 110,
        size: (0.65 + noise(id + 500) * 0.55) * opening,
        shade: Math.floor(noise(id + 300) * 4),
        flower: score > 25 && noise(id + 900) < (score - 25) / 220,
        fruit: score > 85 && noise(id + 1400) < 0.035,
      })
    }
  }
  for (let i = 0; i < 12; i++) {
    const row = Math.floor(i / 2),
      side = i % 2 ? -1 : 1
    const start = {
      x: 198 + Math.sin(row) * 4,
      y: 237 - row * 20 + (i % 2 ? 4 : -3) + noise(i + 30) * 5,
    }
    const spread = [86, 108, 103, 85, 62, 35][row] || 35
    const born = [62, 49, 36, 24, 13, 3][row] || 0
    const primary = limb(
      start,
      {
        x: start.x + side * (spread * 0.87 + noise(i) * 26),
        y: start.y - 38 - row * 5 - noise(i + 50) * 22,
      },
      7 - row * 0.75,
      born,
    )
    foliage(primary, 5, 19)
    for (let j = 0; j < 2; j++) {
      const secondary = limb(
        primary.tip,
        {
          x: primary.tip.x + side * (j ? 24 : -18),
          y: primary.tip.y - 24 - noise(i * 2 + j + 80) * 13,
        },
        3.1 - row * 0.2,
        born + 10 + j * 3,
      )
      foliage(secondary, 7, 23)
      for (let k = 0; k < 2; k++) {
        const twig = limb(
          secondary.tip,
          {
            x: secondary.tip.x + (k ? -1 : 1) * (12 + noise(i * 4 + j * 2 + k + 90) * 8),
            y: secondary.tip.y - 13 - noise(i * 4 + j * 2 + k + 110) * 9,
          },
          1.3,
          born + 18 + j * 3 + k * 3,
        )
        foliage(twig, 8, 22)
      }
    }
  }
  // Young trees leaf out around the leader first; inner sprays form a connected crown.
  for (let i = 0; i < 5; i++) {
    const center = limb(
      { x: 194, y: 91 + i * 18 },
      { x: 192 + (i % 2 ? 1 : -1) * (12 + noise(i + 1800) * 18), y: 49 + i * 18 },
      2.1,
      4 + i * 11,
    )
    foliage(center, 11, 19)
  }
  return {
    limbs,
    leaves,
    scaleX: 0.27 + 0.73 * Math.pow(score / 100, 0.6),
    scaleY: 0.22 + 0.78 * Math.pow(score / 100, 0.58),
    trunkWidth: 5 + 11 * Math.pow(score / 100, 0.65),
    trunkPath: (() => {
      const w = (5 + 11 * Math.pow(score / 100, 0.65)) / 2
      return `M${200 - w} 305 C${207 - w * 0.85} 277 ${195 - w * 0.8} 255 ${199 - w * 0.7} 236 C${203 - w * 0.6} 213 ${188 - w * 0.5} 195 ${196 - w * 0.45} 172 C${203 - w * 0.35} 148 ${195 - w * 0.3} 133 ${193 - w * 0.25} 112 C${188 - w * 0.17} 92 191 79 190 63 Q191 60 192 63 C193 79 ${188 + w * 0.17} 92 ${193 + w * 0.25} 112 C${195 + w * 0.3} 133 ${203 + w * 0.35} 148 ${196 + w * 0.45} 172 C${188 + w * 0.5} 195 ${203 + w * 0.6} 213 ${199 + w * 0.7} 236 C${195 + w * 0.8} 255 ${207 + w * 0.85} 277 ${200 + w} 305 Z`
    })(),
  }
}

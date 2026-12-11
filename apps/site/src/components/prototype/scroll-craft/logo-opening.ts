import { signalAt } from './logo-veil'

export const logoOpeningDuration = 4400
const timing = [
  { opening: 0.35, clearance: 0.15, stem: 47, delay: 0.065, turn: 0.43, finish: 0.945 },
  { opening: 0.58, clearance: 0.115, stem: 46, delay: 0.037, turn: 0.39, finish: 0.9 },
  { opening: 0.81, clearance: 0.081, stem: 37.2, delay: 0.008, turn: 0.355, finish: 0.855 },
] as const

function mix(start: number, end: number, amount: number) {
  return start + (end - start) * amount
}

function step(time: number, start: number, end: number) {
  const p = Math.min(1, Math.max(0, (time - start) / (end - start)))
  return p * p * p * (p * (p * 6 - 15) + 10)
}

export function createLogoOpening(paths: SVGPathElement[]) {
  const tracks = timing.map((lane, index) => {
    return { ...lane, total: paths[index]?.getTotalLength() ?? 0 }
  })
  const lengths = tracks.map(() => 0)
  const signals: (number | undefined)[] = []

  return (elapsed: number, width: number, height: number) => {
    const time = Math.min(1, elapsed / logoOpeningDuration)
    const routeTime = Math.max(0, elapsed - logoOpeningDuration) / 1000
    const openingScale = (Math.min(width, height * 2.1) * 0.73) / 18
    const restingScale = Math.min(width * 0.82, height * 0.78) / 64
    const pullback = step(time, 0.036, 0.82)
    const scale = openingScale * (restingScale / openingScale) ** pullback
    const centerX = mix(29, 49.5, step(time, 0.36, 0.86))
    const baseline = mix(height * 0.92, height / 2 + (77 - 47.5) * restingScale, pullback)
    const centerY = 77 - (baseline - height / 2) / scale

    for (const [index, track] of tracks.entries()) {
      const opening = Math.min(track.stem - 2, (height * track.opening) / openingScale)
      const runway = track.stem - opening
      const headroom = Math.max(0, (baseline - height * track.clearance) / scale - opening)
      const rise = step(time, track.delay, 0.46)
      const advance = opening + runway * (1 - Math.exp((-1.4 * headroom * rise) / runway))
      // Keep the leading edge in frame until there is room to see the bend.
      const bendY = (baseline - track.stem * scale) / height
      const bendInView = step(bendY, -0.035, 0.13)
      const stem = mix(advance, track.stem, bendInView * step(time, 0.31, track.turn))
      const curve = bendInView * step(time, track.turn, track.finish)
      lengths[index] = time === 1 ? track.total : stem + (track.total - track.stem) * curve
      signals[index] = signalAt(routeTime, index, track.total)
    }

    return {
      progress: time,
      macro: 1 - pullback,
      scale,
      centerX,
      centerY,
      weight: mix(2.42, 4.65, step(time, 0.22, 0.89)),
      lengths,
      signals,
    }
  }
}

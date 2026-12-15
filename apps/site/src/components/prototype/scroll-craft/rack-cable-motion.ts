import { Vector3 } from 'three'
import { blend, type CablePointer, clamp, ease } from './cable-dynamics'
import { joinStart, photoCenter } from './photographed-lead'

const segments = 76
const fixedStep = 1 / 120

// Positions use page pixels in x and y, with z pointing toward the viewer.
export type LeadEnd = { position: Vector3; tangent: Vector3 }

function bendingShape(t: number) {
  return 16 * t ** 2 * (1 - t) ** 2
}

function cubic(start: Vector3, a: Vector3, b: Vector3, end: Vector3, t: number, target: Vector3) {
  const s = 1 - t
  return target
    .copy(start)
    .multiplyScalar(s ** 3)
    .addScaledVector(a, 3 * s ** 2 * t)
    .addScaledVector(b, 3 * s * t ** 2)
    .addScaledVector(end, t ** 3)
}

export function createLeadMotion() {
  const centerline = Array.from({ length: segments + 1 }, () => new Vector3())
  const rest = Array.from({ length: segments + 1 }, () => new Vector3())
  const controlA = new Vector3()
  const controlB = new Vector3()
  const dx = new Vector3()
  let lateral = 0
  let lateralSpeed = 0
  let twist = 0
  let twistSpeed = 0
  let depth = 0
  let depthSpeed = 0
  let clock = 0

  function reset() {
    lateral = lateralSpeed = twist = twistSpeed = depth = depthSpeed = clock = 0
  }

  return {
    reset,
    kick(weight: number) {
      lateralSpeed += 107 * weight
      twistSpeed += 144 * weight
      depthSpeed += 55 * weight
    },
    update(
      start: LeadEnd,
      end: LeadEnd,
      elapsed: number,
      gutter: number,
      pointer: CablePointer,
      photoScale: number,
    ) {
      dx.copy(end.position).sub(start.position)
      const length = dx.length()
      const directionScale = Math.max(12, Math.min(dx.y * 0.46, length * 0.35))
      const weight = clamp(length / 345, 0.25, 1)
      const bow = Math.min(
        37,
        Math.max(0, gutter - Math.max(start.position.x, end.position.x)),
        length * 0.105,
      )
      const sag = Math.min(32, Math.abs(dx.x) * 0.11) * weight

      controlA
        .copy(start.position)
        .addScaledVector(start.tangent, directionScale * (photoScale ? 0.83 : 1))
      controlB.copy(end.position).addScaledVector(end.tangent, -directionScale * 0.96)

      let nearest = 0
      let nearestDistance = Infinity
      for (let index = 0; index <= segments; index += 1) {
        const point = rest[index]
        if (!point) {
          continue
        }
        const t = index / segments
        const belly = bendingShape(t)
        cubic(start.position, controlA, controlB, end.position, t, point)
        point.x += bow * belly
        point.y += sag * belly

        // Hanging slack bows away from the face before returning to the hardware.
        point.z += Math.min(31, length * 0.07) * belly
        if (photoScale > 0) {
          const row = joinStart + (point.y - start.position.y) / photoScale
          const continuation = 1 - ease(row, 998, 1160)
          const x = start.position.x + (photoCenter(row) - photoCenter(joinStart)) * photoScale
          point.x = blend(point.x, x, continuation)
        }
        const proximity = Math.hypot(point.x - pointer.x, point.y - pointer.y)
        if (proximity < nearestDistance) {
          nearest = index
          nearestDistance = proximity
        }
      }

      const contact = 1 - ease(nearestDistance, 9, 58)
      const along = nearest / segments
      const surface = rest[nearest] ?? start.position
      const push =
        clamp((surface.x - pointer.x) * 0.29 + pointer.dx * 0.23, -8, 8) *
        contact *
        Math.min(1.4, pointer.strength) *
        bendingShape(along)
      clock = Math.min(0.055, clock + elapsed)

      while (clock >= fixedStep) {
        clock -= fixedStep
        lateralSpeed += ((push - lateral) * 142 - lateralSpeed * 21) * fixedStep
        twistSpeed += ((push * (along * 2 - 1) * 0.37 - twist) * 232 - twistSpeed * 29) * fixedStep
        depthSpeed +=
          ((contact * Math.min(pointer.strength, 1) * 3 - depth) * 158 - depthSpeed * 23) *
          fixedStep
        lateral = clamp(lateral + lateralSpeed * fixedStep, -13, 13)
        twist = clamp(twist + twistSpeed * fixedStep, -4, 4)
        depth = clamp(depth + depthSpeed * fixedStep, -8, 8)
      }

      let baseLength = 0
      let flexLength = 0
      for (let index = 0; index <= segments; index += 1) {
        const point = centerline[index]
        const base = rest[index]
        if (!point || !base) {
          continue
        }

        const t = index / segments
        const free = photoScale
          ? ease(base.y, start.position.y + photoScale * 129, start.position.y + photoScale * 220)
          : 1
        const shape = bendingShape(t) * free
        point.copy(base)
        point.x += (lateral + twist * (2 * t - 1)) * shape
        point.z += depth * shape
        if (index > 0) {
          const priorBase = rest[index - 1] ?? base
          const prior = centerline[index - 1] ?? point
          baseLength += base.distanceTo(priorBase)
          flexLength += point.distanceTo(prior)
        }
      }

      // The fixed lead bends with nearly constant arc length.
      const extension = flexLength - baseLength
      if (extension > Math.max(1, baseLength * 0.004)) {
        const scale = Math.max(1, baseLength * 0.004) / extension
        for (const [index, point] of centerline.entries()) {
          point.lerp(rest[index] ?? point, 1 - scale)
        }
      }
      return centerline
    },
  }
}

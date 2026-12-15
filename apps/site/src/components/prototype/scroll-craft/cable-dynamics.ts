export type CablePoint = { x: number; y: number }
export type CablePointer = CablePoint & { dx: number; dy: number; strength: number }

const particleCount = 34
const step = 1 / 90
const relaxation = 12

export function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

export function blend(a: number, b: number, value: number) {
  return a + (b - a) * value
}

export function ease(value: number, start = 0, end = 1) {
  const x = clamp((value - start) / (end - start), 0, 1)
  return x * x * (3 - 2 * x)
}

export function createCable() {
  const points = Array.from({ length: particleCount }, () => ({ x: 0, y: 0, lastX: 0, lastY: 0 }))
  let accumulated = 0
  let length = 0
  let initialized = false

  function seed(start: CablePoint, end: CablePoint, gutter: number) {
    for (const [index, node] of points.entries()) {
      const t = index / (particleCount - 1)
      const span = Math.sin(t * Math.PI) ** 2 * 0.64
      node.x = node.lastX = blend(blend(start.x, end.x, t), gutter, span)
      node.y = node.lastY = blend(start.y, end.y, t) + span * 30
    }
    length = 0
    for (let index = 1; index < particleCount; index += 1) {
      const previous = points[index - 1]
      const node = points[index]
      if (previous && node) {
        length += Math.hypot(previous.x - node.x, previous.y - node.y)
      }
    }
    initialized = true
  }

  return {
    reset() {
      initialized = false
      accumulated = 0
    },
    advance(
      start: CablePoint,
      end: CablePoint,
      elapsed: number,
      gutter: number,
      pointer: CablePointer,
    ) {
      const first = points[0]
      const last = points[particleCount - 1]
      if (!first || !last) {
        return
      }

      const straight = Math.hypot(end.x - start.x, end.y - start.y)
      const hang = Math.min(gutter, Math.max(start.x, end.x) + Math.min(120, straight * 0.22))
      if (!initialized || Math.hypot(last.x - end.x, last.y - end.y) > 400) {
        seed(start, end, hang)
      }
      first.x = start.x
      first.y = start.y
      last.x = end.x
      last.y = end.y

      // Let the line pay out as the next input comes into view. Extra length gives the slack a place to hang.
      const slack = clamp(straight * 0.066, 24, 84)
      length = Math.max(straight, blend(length, straight + slack, 1 - Math.exp(-elapsed * 5.2)))
      accumulated = Math.min(0.06, accumulated + elapsed)
      while (accumulated >= step) {
        accumulated -= step
        const reach = 88
        for (let index = 1; index < particleCount - 1; index += 1) {
          const node = points[index]
          if (!node) {
            continue
          }
          const dx = node.x - pointer.x
          const dy = node.y - pointer.y
          const distance = Math.hypot(dx, dy)
          const strength = pointer.strength * (1 - ease(distance, 8, reach))
          const t = index / (particleCount - 1)
          const guide = Math.sin(t * Math.PI) ** 1.5
          const lateral = (hang - node.x) * (3.3 + guide * 9.5) * guide
          const forceX = lateral + strength * (dx * 43 + pointer.dx * 44)
          const forceY = 670 + strength * (dy * 34 + pointer.dy * 40)
          const vx = (node.x - node.lastX) * 0.966
          const vy = (node.y - node.lastY) * 0.966
          node.lastX = node.x
          node.lastY = node.y
          node.x = clamp(node.x + vx + forceX * step ** 2, 8, gutter + 5)
          node.y += vy + forceY * step ** 2
        }

        for (let pass = 0; pass < relaxation; pass += 1) {
          const rest = length / (particleCount - 1)
          for (let index = 1; index < particleCount; index += 1) {
            const a = points[index - 1]
            const b = points[index]
            if (!a || !b) {
              continue
            }
            const dx = b.x - a.x
            const dy = b.y - a.y
            const distance = Math.hypot(dx, dy) || 1
            const error = (distance - rest) / distance
            const freeA = index > 1
            const freeB = index < particleCount - 1
            const share = freeA && freeB ? 0.5 : 1
            if (freeA) {
              a.x += dx * error * share
              a.y += dy * error * share
            }
            if (freeB) {
              b.x -= dx * error * share
              b.y -= dy * error * share
            }
          }
        }

        for (let index = 1; index < particleCount - 1; index += 1) {
          const node = points[index]
          const previous = points[index - 1]
          const next = points[index + 1]
          if (node && previous && next) {
            node.x = blend(node.x, (previous.x + next.x) * 0.5, 0.23)
            node.y = blend(node.y, (previous.y + next.y) * 0.5, 0.23)
          }
        }
      }
    },
    screenPoints(scroll: number) {
      const curve: CablePoint[] = []
      const start = points[0]
      const end = points.at(-1)
      if (!start || !end) {
        return curve
      }

      curve.push({ x: start.x, y: start.y - scroll })
      // Interpolate the simulated rope so the shaded jacket follows its changing tangent.
      for (let index = 0; index < points.length - 1; index += 1) {
        const a = points[index - 1] ?? start
        const b = points[index] ?? start
        const c = points[index + 1] ?? end
        const d = points[index + 2] ?? end
        for (const t of [0.5, 1]) {
          const t2 = t * t
          const t3 = t2 * t
          const smooth = (p: number, q: number, r: number, s: number) =>
            0.5 *
            (2 * q + (r - p) * t + (2 * p - 5 * q + 4 * r - s) * t2 + (-p + 3 * q - 3 * r + s) * t3)
          curve.push({ x: smooth(a.x, b.x, c.x, d.x), y: smooth(a.y, b.y, c.y, d.y) - scroll })
        }
      }
      return curve
    },
  }
}

export function createLoosePlug() {
  let position: CablePoint | undefined
  let vx = 0
  let vy = 0

  return {
    reset() {
      position = undefined
      vx = vy = 0
    },
    follow(goal: CablePoint, elapsed: number, amount: number, pointer: CablePointer) {
      if (!position || Math.hypot(goal.x - position.x, goal.y - position.y) > 350 || amount >= 1) {
        position = { ...goal }
        vx = vy = 0
        return position
      }

      const dt = Math.min(elapsed, 1 / 45)
      const dx = position.x - pointer.x
      const dy = position.y - pointer.y
      const push = pointer.strength * (1 - ease(Math.hypot(dx, dy), 9, 106)) * (1 - amount)
      const stiffness = blend(62, 218, amount)
      vx += ((goal.x - position.x) * stiffness + (dx * 42 + pointer.dx * 74) * push) * dt
      vy += ((goal.y - position.y) * stiffness + (dy * 34 + pointer.dy * 66) * push) * dt
      const damping = Math.exp(-dt * blend(10, 25, amount))
      vx *= damping
      vy *= damping
      position.x += vx * dt
      position.y += vy * dt
      return { x: blend(position.x, goal.x, amount), y: blend(position.y, goal.y, amount) }
    },
  }
}

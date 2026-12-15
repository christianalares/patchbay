const steps = 54
const quarterTurn = Math.PI / 2
const cornerRadius = 4
const diagonalInset = 1 - Math.SQRT1_2

export const corners = ['left', 'right'] as const
export type PaperTurn = { corner: (typeof corners)[number]; travel: number }

function smooth(value: number) {
  const t = Math.min(1, Math.max(0, value))
  return t * t * (3 - 2 * t)
}

function point(x: number, y: number) {
  return `${Math.round(x * 100) / 100}px ${Math.round(y * 100) / 100}px`
}

// Measure from the resting corner toward the lifted one. The sheet rolls
// over a cylinder perpendicular to that line. Both faces meet at its crest.
function curl(width: number, height: number, turned: number, angle: number, fromLeft: boolean) {
  const length = Math.hypot(width, height)
  const x = Math.sin(angle)
  const y = Math.cos(angle)
  const span = width * y + height * x
  const depth = width * x + height * y
  const crest = depth * (1 - turned)
  const radius = depth * 0.125 * (1 - Math.exp(-turned / 0.32))
  const edge = crest - radius * (quarterTurn - 1)

  // The hand lifts the free part of the sheet at an angle. Its slope
  // relaxes as the paper unfurls. Keep the tangent continuous at the bend.
  const opening = quarterTurn - 0.92 * Math.max(0, 1 - turned / 1.25)
  const slope = Math.sin(opening)
  const bendHeight = radius * (1 - Math.cos(opening))

  function reverseDepth(arc: number) {
    if (arc >= radius * opening) {
      return bendHeight + (arc - radius * opening) * slope
    }

    return radius * (1 - Math.cos(arc / radius))
  }

  // The crest continues past the far corner. Keep the reverse in a
  // sheet-sized layer by measuring from that corner once it lifts.
  const tip = reverseDepth(depth - crest)
  const tail = reverseDepth(Math.max(0, -crest))
  const inkOffset = bendHeight - slope * (crest + radius * opening) - tail
  const originX = (edge - tail + 1) * x + width * y * y
  const originY = (edge - tail + 1) * y - width * x * y

  // Mirror the outline instead of flipping the printed face. This keeps
  // the type on the same pixels even when the sheet has a fractional width.
  function facePoint(px: number, py: number) {
    return point(fromLeft ? width - px : px, py)
  }

  // Position the crease in the same layout pass as its two outlines.
  // An independently composited translation can outrun the clip by a frame.
  const ridge = { left: `${fromLeft ? width - originX : originX}px`, top: `${originY}px` }
  const rotation = `${fromLeft ? 'scaleX(-1) ' : ''}rotate(${Math.PI - angle}rad)`
  const reverseInk = fromLeft ? ' translateX(100%) scaleX(-1)' : ''

  // Keep the vertex at each paper corner fixed in the outline, even
  // as the crest passes it. Sample either side along the curved portion.
  function side(reverse: boolean, right: boolean) {
    const direction = reverse ? 1 : -1
    const start = reverse ? Math.max(0, -crest) : 0
    const end = reverse ? depth - crest : Math.max(0, crest)
    const corner = Math.min(
      end,
      Math.max(start, direction * ((right ? width * x : height * y) - crest)),
    )
    const bend = radius * (reverse ? opening : quarterTurn)
    const limit = Math.max(start, Math.min(bend, end))
    const points = []

    function sample(arc: number) {
      const along = crest + direction * arc
      const px = right ? Math.min(width, along / x) : Math.max(0, (along - height * y) / x)
      const py = right ? Math.max(0, (along - width * x) / y) : Math.min(height, along / y)

      if (reverse) {
        return point((width - px) * y + py * x, reverseDepth(arc) - tail)
      }

      const shift = arc >= bend ? 0 : edge - radius * (1 - Math.cos(arc / radius)) - along
      return facePoint(px + shift * x, py + shift * y)
    }

    for (let i = 0; i < 8; i++) {
      points.push(sample(start + ((Math.min(corner, limit) - start) * i) / 8))
    }

    // Keep the resting corners rounded until the roll reaches them.
    // The points coincide once the corner is part of the curved edge.
    const trim = reverse ? 0 : Math.min(cornerRadius, Math.max(0, corner - limit))
    const inset = trim * diagonalInset
    points.push(sample(corner - trim * (right ? y : x)))
    if (trim > 0) {
      points.push(right ? facePoint(width - inset, inset) : facePoint(inset, height - inset))
    } else {
      points.push(sample(corner))
    }

    for (let i = 0; i <= 8; i++) {
      points.push(sample(corner + trim * (right ? x : y) + (Math.max(0, limit - corner) * i) / 8))
    }

    if (reverse) {
      points.push(sample(end))
    } else {
      points.push(right ? facePoint(cornerRadius, 0) : facePoint(0, cornerRadius))
      points.push(facePoint(cornerRadius * diagonalInset, cornerRadius * diagonalInset))
    }

    return points
  }

  function outline(reverse: boolean) {
    const points = [...side(reverse, true), ...side(reverse, false).reverse()]
    return `polygon(${points.join(',')})`
  }

  return {
    x,
    y,
    depth,
    grip: depth - edge + tip,
    front: {
      clipPath: outline(false),
      // Stop drawing the face once the underside completely covers it.
      visibility: turned < 0.73 ? 'visible' : 'hidden',
    },
    fold: { ...ridge, transform: rotation, clipPath: outline(true) },
    ink: {
      // Reflect the print in the crease so it shows through the back.
      transform: `translate(${width * y}px, ${inkOffset}px) scaleY(${slope}) matrix(${-y},${x},${x},${y},0,0)${reverseInk}`,
      opacity: 0.066 * smooth((turned - 0.38) / 0.46),
    },
    shade: {
      ...ridge,
      transform: `${rotation} scale(${span / width}, ${(tip * 1.65) / height})`,
    },
    light: { transform: `translateY(${-tail}px) scaleY(${(radius * 2.4) / length})` },
  }
}

// Build up finger pressure from rest, then let air resistance take a little
// speed off the free sheet. One unit of travel rolls the full diagonal.
function distance(time: number) {
  const rise = 0.095
  const pull = time - 2 * rise + (time + 2 * rise) * Math.exp(-time / rise)
  const glide = Math.max(0, time - 0.6)
  return 2.36 * (pull - 0.25 * glide ** 3)
}

function flick({ width, height, left, right }: DOMRect, corner: PaperTurn['corner']) {
  const fromLeft = corner === 'left'
  const sign = fromLeft ? 1 : -1
  const direction = Math.atan2(width, height) + 0.11
  const drift = (Math.random() - 0.5) * 0.15
  const spin = 3 + Math.random() * 20
  const travel = distance(1)
  const margin = fromLeft ? window.innerWidth - right : left
  const exit = margin + Math.hypot(width, height) * 0.62

  return Array.from({ length: steps + 1 }, (_, i) => {
    const turned = distance(i / steps)

    // Keep the entire draggable range repeatable. Vary the direction
    // only as the wrist turns, and let the sheet bank once it lifts.
    const aim = direction + 0.11 * smooth(turned / 0.85)
    const angle = aim + drift * smooth((turned - 0.6) / 0.65)
    const { x, y, depth, ...surfaces } = curl(width, height, turned, angle, fromLeft)
    const free = smooth((turned - 0.84) / (travel - 0.84))
    const extra = Math.max(0, exit - 2 * depth * x * (travel - 1))

    return {
      ...surfaces,
      paper: {
        transform: [
          `translateX(${sign * extra * free * free}px)`,
          `rotate(${sign * spin * free}deg)`,
          `rotate3d(${y}, ${sign * x}, 0, ${-16 * free}deg)`,
        ].join(' '),
      },
    }
  })
}

export function turnPaper(
  sheet: HTMLElement,
  { corner, travel }: PaperTurn = { corner: Math.random() < 0.5 ? 'left' : 'right', travel: 0 },
) {
  const paper = sheet.querySelector('.pb-paper')
  const front = sheet.querySelector('.pb-front')
  const shade = sheet.querySelector('.pb-shade')
  const fold = sheet.querySelector<HTMLElement>('.pb-fold')
  const light = sheet.querySelector('.pb-light')
  const ink = sheet.querySelector('.pb-print')?.cloneNode(true)

  if (!paper || !front || !shade || !fold || !light || !(ink instanceof HTMLElement)) {
    return
  }

  sheet.dataset.flying = corner
  const bounds = sheet.getBoundingClientRect()
  const length = Math.hypot(bounds.width, bounds.height)
  fold.style.width = `${length}px`
  fold.style.height = `${length}px`
  ink.style.width = `${bounds.width}px`
  ink.style.height = `${bounds.height}px`
  fold.prepend(ink)

  const frames = flick(bounds, corner)
  // Change the pace without changing the pose picked up by a drag.
  const duration = 990 + Math.random() * 140

  function animate(element: Element, layer: Exclude<keyof (typeof frames)[number], 'grip'>) {
    return element.animate(
      frames.map((frame) => frame[layer]),
      { duration, fill: 'both' },
    )
  }

  const flight = animate(paper, 'paper')
  const animations = [
    flight,
    animate(front, 'front'),
    animate(fold, 'fold'),
    animate(light, 'light'),
    animate(ink, 'ink'),
    animate(shade, 'shade'),
  ]

  const reset = () => {
    flight.onfinish = null

    for (const animation of animations) {
      animation.cancel()
    }

    ink.remove()
    delete sheet.dataset.flying
  }

  // Dragging controls physical distance. Find the matching point in the
  // same motion used after release, so the paper never jumps on handoff.
  function seek(pixels: number) {
    const target = Math.min(length, Math.max(0, pixels))
    let previous = 0

    for (const [i, frame] of frames.entries()) {
      if (i > 0 && frame.grip >= target) {
        const fraction = (target - previous) / (frame.grip - previous)

        for (const animation of animations) {
          animation.currentTime = (duration * (i - 1 + fraction)) / steps
        }

        return
      }

      previous = frame.grip
    }
  }

  if (travel) {
    seek(travel)
  }

  flight.onfinish = reset

  return {
    reset,
    pull(pixels: number) {
      for (const animation of animations) {
        animation.pause()
      }

      seek(pixels)
    },
  }
}

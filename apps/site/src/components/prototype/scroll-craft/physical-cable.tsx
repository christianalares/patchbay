import { useEffect, useRef } from 'react'
import plugImage from './plug.png'

type Point = { x: number; y: number }
type Pose = Point & { angle: number }
type Port = Point & { arrival: number }

const mix = (from: number, to: number, amount: number) => from + (to - from) * amount
const unit = (value: number) => Math.min(1, Math.max(0, value))
const smooth = (value: number) => {
  const t = unit(value)
  return t * t * (3 - 2 * t)
}

function plugPose(
  scroll: number,
  ports: Port[],
  width: number,
  height: number,
  start: number,
): { pose: Pose; seated: number } | undefined {
  const index = ports.findIndex((port) => scroll < port.arrival)
  const target = ports[index === -1 ? ports.length - 1 : index]
  if (!target) {
    return
  }

  if (index === -1) {
    return { pose: { ...target, angle: 0 }, seated: ports.length - 1 }
  }

  const previous = ports[index - 1]
  const depart = previous ? previous.arrival + height * 0.24 : start
  if (previous && scroll <= depart) {
    return { pose: { ...previous, angle: 0 }, seated: index - 1 }
  }

  const progress = unit((scroll - depart) / Math.max(1, target.arrival - depart))
  const widthRoom = width < 650 ? 43 : 82
  const side = Math.min(width - 41, Math.max(target.x, previous?.x ?? 0) + widthRoom)
  const pull = smooth(progress / 0.21)
  const travel = smooth((progress - 0.12) / 0.71)
  const seat = smooth((progress - 0.68) / 0.32)
  const unlatched = 1 - seat
  const drop = width < 650 ? 52 : 73
  const from = previous ?? { x: side, y: start + height * 1.12 }
  const away = previous ? pull : 1
  const curve = previous ? smooth((progress - 0.08) / 0.23) : 1
  const outboundX = mix(from.x, side, curve)
  const inboundX = mix(target.x, side, unlatched)
  const x = mix(outboundX, inboundX, travel)
  const y = mix(from.y + drop * away, target.y + drop * unlatched, travel)
  return { pose: { x, y, angle: 0.29 * mix(curve, unlatched, travel) }, seated: -1 }
}

function cubic(points: Point[], start: Point, a: Point, b: Point, end: Point, count: number) {
  for (let index = 1; index <= count; index += 1) {
    const t = index / count
    const u = 1 - t
    points.push({
      x: u ** 3 * start.x + 3 * u ** 2 * t * a.x + 3 * u * t ** 2 * b.x + t ** 3 * end.x,
      y: u ** 3 * start.y + 3 * u ** 2 * t * a.y + 3 * u * t ** 2 * b.y + t ** 3 * end.y,
    })
  }
}

function cableCurve(source: Point, boot: Point, angle: number, width: number, height: number) {
  const points = [source]
  const guide = width - Math.max(12, Math.min(34, width * 0.018))
  const headroom = Math.max(50, boot.y - source.y)
  const turn = { x: guide, y: source.y + Math.min(headroom * 0.57, height * 0.58) }
  const slack = Math.min(68, width * 0.1)
  const bendRadius = Math.min(slack, Math.max(18, (guide - boot.x) * 0.46))
  const hang = { x: guide - bendRadius, y: boot.y + slack }
  const bend = { x: guide, y: hang.y - bendRadius }
  const run = Math.max(1, turn.y - source.y)
  cubic(
    points,
    source,
    { x: source.x + run * 0.17, y: source.y + run * 0.62 },
    { x: guide, y: turn.y - run * 0.44 },
    turn,
    42,
  )
  const span = Math.max(1, bend.y - turn.y)
  cubic(
    points,
    turn,
    { x: guide + Math.min(10, width * 0.014), y: turn.y + span * 0.35 },
    { x: guide, y: bend.y - span * 0.22 },
    bend,
    42,
  )
  const handle = bendRadius * 0.552
  cubic(
    points,
    bend,
    { x: bend.x, y: bend.y + handle },
    { x: hang.x + handle, y: hang.y },
    hang,
    18,
  )
  const end = { x: boot.x - Math.sin(angle) * 28, y: boot.y + Math.cos(angle) * 28 }
  const sweep = Math.max(12, (hang.x - boot.x) * 0.44)
  cubic(points, hang, { x: hang.x - sweep, y: hang.y }, end, boot, 30)
  return points
}

// A continuously shaded cross-section gives the jacket a rounded profile at every bend.
export function paintCable(
  brush: CanvasRenderingContext2D,
  points: Point[],
  originRadius: number,
  tipRadius: number,
  viewport: Point,
  seam?: Point,
) {
  const sections = points.map((point, index) => {
    const prior = points[index - 1] ?? point
    const next = points[index + 1] ?? point
    const dx = next.x - prior.x
    const dy = next.y - prior.y
    const length = Math.hypot(dx, dy) || 1
    const originY = seam?.y ?? points[0]?.y ?? point.y
    const radius = mix(originRadius, tipRadius, smooth((point.y - originY) / (seam ? 360 : 220)))
    return { ...point, dx: (dy / length) * radius, dy: (-dx / length) * radius }
  })

  brush.save()
  brush.beginPath()
  for (const point of sections) {
    brush.lineTo(point.x + 3, point.y + 6)
  }
  brush.lineCap = 'round'
  brush.lineJoin = 'round'
  brush.lineWidth = Math.max(originRadius, tipRadius) * 2.2
  brush.strokeStyle = '#050506a0'
  brush.shadowColor = '#000'
  brush.shadowBlur = 12
  brush.stroke()
  brush.restore()

  const bands = 40
  for (let band = 0; band < bands; band += 1) {
    const inner = (band / bands) * 2 - 1
    const outer = Math.min(1, ((band + 1.25) / bands) * 2 - 1)
    const middle = (inner + outer) / 2
    const dome = Math.sqrt(Math.max(0, 1 - middle ** 2))
    const bounce = Math.exp(-(((middle + 0.46) / 0.36) ** 2))
    const tone = Math.round(9 + dome * 16 + bounce * 22)
    const upperLight = Math.round((dome * 4 + bounce * 10) * 0.8)
    const light = brush.createLinearGradient(0, 0, viewport.x * 0.88, viewport.y)
    light.addColorStop(
      0,
      `rgb(${tone + upperLight + 2}, ${tone + upperLight + 2}, ${tone + upperLight + 3})`,
    )
    light.addColorStop(0.66, `rgb(${tone + 1}, ${tone + 1}, ${tone + 2})`)
    light.addColorStop(
      1,
      `rgb(${Math.round(tone * 0.83)}, ${Math.round(tone * 0.83)}, ${Math.round(tone * 0.83)})`,
    )
    brush.fillStyle = light
    brush.beginPath()
    for (const point of sections) {
      brush.lineTo(point.x + point.dx * inner, point.y + point.dy * inner)
    }
    for (let index = sections.length - 1; index >= 0; index -= 1) {
      const point = sections[index]
      if (point) {
        brush.lineTo(point.x + point.dx * outer, point.y + point.dy * outer)
      }
    }
    brush.closePath()
    brush.fill()
  }

  if (seam && seam.y > -64 && seam.y < viewport.y) {
    brush.save()
    brush.globalCompositeOperation = 'destination-in'
    const fade = brush.createLinearGradient(0, seam.y, 0, seam.y + Math.max(13, originRadius * 3.3))
    fade.addColorStop(0, '#0000')
    fade.addColorStop(1, '#000')
    brush.fillStyle = fade
    brush.fillRect(0, 0, viewport.x, viewport.y)
    brush.restore()
  }
}

export function PhysicalCable() {
  const layerRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const plugRef = useRef<HTMLImageElement>(null)

  useEffect(() => {
    const layer = layerRef.current
    const canvas = canvasRef.current
    const plug = plugRef.current
    const page = layer?.closest('.patch-landing')
    const track = page?.querySelector<HTMLElement>('.patch-scroll-track')
    const source = page?.querySelector<HTMLElement>('[data-cable-source]')
    const ports = Array.from(page?.querySelectorAll<HTMLElement>('[data-cable-input]') ?? [])
    const brush = canvas?.getContext('2d')
    if (!layer || !canvas || !plug || !page || !track || !source || !ports.length || !brush) {
      return
    }

    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    let frame = 0
    let viewport = { x: 0, y: 0 }
    let scroll = window.scrollY
    let timestamp = 0

    function draw(now: number) {
      frame = 0
      if (!layer || !canvas || !plug || !track || !source || !brush) {
        return
      }

      const reveal = Number(track.dataset.revealProgress ?? 1)
      const opacity = motion.matches ? 0 : smooth((reveal - 0.91) / 0.09)
      layer.style.opacity = String(opacity)
      if (opacity === 0) {
        for (const port of ports) {
          port.removeAttribute('data-seated')
        }
        scroll = window.scrollY
        timestamp = 0
        return
      }

      const w = document.documentElement.clientWidth
      const h = window.innerHeight
      if (w !== viewport.x || h !== viewport.y) {
        viewport = { x: w, y: h }
        const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.7)
        canvas.width = Math.ceil(w * pixelRatio)
        canvas.height = Math.ceil(h * pixelRatio)
        brush.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0)
      }

      const actual = window.scrollY
      const delta = timestamp ? Math.min((now - timestamp) / 1000, 0.05) : 1 / 60
      timestamp = now
      scroll += (actual - scroll) * (1 - Math.exp(-delta * 13))
      if (Math.abs(actual - scroll) > 0.45) {
        schedule()
      } else {
        scroll = actual
      }

      const points = ports.map((port) => {
        const rect = port.getBoundingClientRect()
        const y = rect.top + rect.height * 0.47 + actual
        return { x: rect.left + rect.width * 0.5, y, arrival: y - h * (w < 650 ? 0.84 : 0.64) }
      })

      const endOfHero = track.getBoundingClientRect().bottom + actual - h
      const result = plugPose(scroll, points, w, h, endOfHero)
      if (!result) {
        return
      }
      const { pose, seated } = result
      layer.toggleAttribute('data-cable-latched', seated >= 0)
      for (const [index, port] of ports.entries()) {
        port.toggleAttribute('data-seated', seated === index)
      }

      const origin = source.getBoundingClientRect()
      const photoWidth = source.parentElement?.clientWidth ?? 0
      const plugWidth = w < 650 ? 70 : 97
      const plugHeight = (plugWidth * 520) / 320
      const plugTop = pose.y - actual - plugHeight * 0.215
      const tip = { x: pose.x, y: pose.y - actual }
      const base = {
        x: tip.x - Math.sin(pose.angle) * plugHeight * 0.718,
        y: tip.y + Math.cos(pose.angle) * plugHeight * 0.718,
      }
      plug.style.width = `${plugWidth}px`
      plug.style.transform = `translate3d(${tip.x - plugWidth / 2}px, ${plugTop}px, 0) rotate(${pose.angle}rad)`

      brush.clearRect(0, 0, w, h)
      if (origin.top < h + 24 && base.y > -140) {
        const seam = { x: origin.left, y: origin.top }
        const curve = cableCurve(seam, base, pose.angle, w, h)
        paintCable(brush, curve, photoWidth * 0.0145, plugWidth * 0.097, viewport, seam)
      }
    }

    function schedule() {
      if (!frame) {
        frame = window.requestAnimationFrame(draw)
      }
    }

    const resize = new ResizeObserver(schedule)
    const reveal = new MutationObserver(schedule)
    resize.observe(page)
    reveal.observe(track, { attributes: true, attributeFilter: ['data-reveal-progress'] })
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    motion.addEventListener('change', schedule)
    schedule()

    return () => {
      window.cancelAnimationFrame(frame)
      resize.disconnect()
      reveal.disconnect()
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      motion.removeEventListener('change', schedule)
    }
  }, [])

  return (
    <div className="patch-bench-cable-layer" ref={layerRef} aria-hidden="true">
      <canvas ref={canvasRef} />
      <img src={plugImage} width="320" height="520" alt="" ref={plugRef} />
    </div>
  )
}

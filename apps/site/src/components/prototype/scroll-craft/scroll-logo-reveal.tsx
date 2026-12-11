import { type ReactNode, useEffect, useRef } from 'react'
import { revealStripes } from '../hero-art'
import chatgpt from './client-marks/chatgpt.png'
import claude from './client-marks/claude.svg'
import grok from './client-marks/grok.png'
import pi from './client-marks/pi.jpg'
import { createLogoOpening, logoOpeningDuration } from './logo-opening'
import { createLogoVeil } from './logo-veil'
import './scroll-logo-reveal.css'

const packetSpeed = 0.109
// Product site icons from chatgpt.com, claude.com, and grok.com, plus Pi's App Store icon.
const clientMarks = [
  { name: 'ChatGPT', icon: chatgpt },
  { name: 'Claude', icon: claude },
  { name: 'Grok Bot', icon: grok },
  { name: 'Pi', icon: pi },
]
const labelRuns = [
  { lane: 0, start: 72, end: 84 },
  { lane: 1, start: 59, end: 70 },
] as const

function shuffledClients() {
  const remaining = [...clientMarks]
  return clientMarks.map(() => remaining.splice(Math.floor(Math.random() * remaining.length), 1)[0])
}

function labeledSignal(seconds: number) {
  const cycle = Math.floor(seconds / 3.7)
  const run = labelRuns[cycle % labelRuns.length] ?? labelRuns[0]
  const arrival = (run.start + 4) / 85
  const phase = (seconds % 3.7) - 0.14
  const reading = (phase - arrival) / 1.05
  const head =
    reading < 0
      ? phase * 85 - 4
      : reading < 1
        ? run.start + (run.end - run.start) * reading
        : run.end + (phase - arrival - 1.05) * 92
  return { lane: run.lane, cycle, reading, head }
}

function ease(value: number, start: number, end: number) {
  const fraction = Math.min(1, Math.max(0, (value - start) / (end - start)))
  return fraction * fraction * (3 - 2 * fraction)
}

export function ScrollLogoReveal({
  children,
  dockLogo = false,
}: {
  children: ReactNode
  dockLogo?: boolean
}) {
  const trackRef = useRef<HTMLDivElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const signalRef = useRef<HTMLImageElement>(null)

  useEffect(() => {
    const track = trackRef.current
    const frame = frameRef.current
    const content = contentRef.current
    const canvas = canvasRef.current
    const mark = signalRef.current
    if (!track || !frame || !content || !canvas || !mark) {
      return
    }

    const paths = Array.from(frame.querySelectorAll<SVGPathElement>('[data-intro-stroke]'))
    const device = dockLogo ? frame.querySelector<HTMLImageElement>('[data-dock-logo]') : null
    const opening = createLogoOpening(paths)
    const clients = shuffledClients()
    const totals = paths.map((path) => path.getTotalLength())
    const pulseStarts = totals.map(() => -Infinity)
    const pulses: (number | undefined)[] = []
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const shortViewport = window.matchMedia('(max-height: 360px)')
    const pointer: [number, number, number] = [0, 0, 0]
    let pointerX = 0
    let pointerY = 0
    let veil: ReturnType<typeof createLogoVeil> = null
    let animation = 0
    let width = 0
    let height = 0
    let distance = 0
    let last = 0
    let start = performance.now()
    let hovering = false
    let activeRail: number | undefined
    let progress = -1
    let velocity = 0
    let visible = true

    function draw(now: number) {
      animation = 0
      if (!track || !content || !veil || !mark || !canvas || distance <= 0) {
        return
      }

      const target = Math.min(1, Math.max(0, -track.getBoundingClientRect().top / distance))
      const delta = last ? Math.min((now - last) / 1000, 0.06) : 1 / 60
      last = now

      if (progress < 0) {
        progress = target
      } else {
        // The reveal settles toward native scroll while the page stays responsive.
        const difference = progress - target
        const damping = 14
        const slope = velocity + damping * difference
        const decay = Math.exp(-damping * delta)
        progress = Math.min(1, Math.max(0, target + (difference + slope * delta) * decay))
        velocity = (velocity - damping * slope * delta) * decay
        if (Math.abs(progress - target) < 0.001 && Math.abs(velocity) < 0.008) {
          progress = target
          velocity = 0
        }
      }

      const revealed = progress >= 0.997
      const position = progress.toFixed(3)
      if (track.dataset.revealProgress !== position) {
        track.dataset.revealProgress = position
      }
      if (track.hasAttribute('data-revealed') !== revealed) {
        track.toggleAttribute('data-revealed', revealed)
      }
      const covered = progress < 0.82
      if (content.inert !== covered) {
        content.inert = covered
      }

      if (!visible || (revealed && target >= 0.997)) {
        last = 0
        pointer[2] = 0
        hovering = false
        activeRail = undefined
        return
      }

      const follow = 1 - Math.exp(-delta * 11)
      pointer[0] += (pointerX - pointer[0]) * follow
      pointer[1] += (pointerY - pointer[1]) * follow
      pointer[2] += (Number(hovering) - pointer[2]) * follow
      const elapsed = Math.max(0, now - start)
      const scene = opening(elapsed, width, height)
      const intro = scene.progress.toFixed(3)
      if (track.dataset.introProgress !== intro) {
        track.dataset.introProgress = intro
      }
      for (const [lane, total] of totals.entries()) {
        const head = (now - (pulseStarts[lane] ?? -Infinity)) * packetSpeed - 3
        const drawn = scene.lengths[lane] ?? 0
        pulses[lane] = head > total + 12 ? undefined : drawn < total ? Math.min(head, drawn) : head
      }
      const tag = labeledSignal(Math.max(0, elapsed - logoOpeningDuration) / 1000)
      const showPacket = scene.progress === 1 && progress < 0.12
      if (showPacket) {
        scene.signals[tag.lane] = tag.head < (totals[tag.lane] ?? 0) + 10 ? tag.head : undefined
      }
      const plate = device?.getBoundingClientRect()
      let seat: Parameters<typeof veil.draw>[0]['seat']
      if (plate && frame) {
        const bounds = frame.getBoundingClientRect()
        const landed = ease(progress, 0.055, 0.745)
        const size = scene.scale * (1 + ease(progress, 0, 0.28) * 0.045)
        scene.scale = size * (1 - 0.18 * landed)
        scene.macro *= 1 - landed
        for (const [lane, total] of totals.entries()) {
          scene.lengths[lane] = (scene.lengths[lane] ?? 0) * (1 - landed) + total * landed
        }
        seat = {
          photo: [
            plate.left - bounds.left,
            plate.top - bounds.top,
            plate.width / 1561,
            plate.height / 1008,
          ],
          progress: landed,
        }
        track.style.setProperty('--patch-dock-field', String(1 - ease(progress, 0.48, 0.88)))
        track.style.setProperty('--patch-dock-device', String(ease(progress, 0.64, 0.91)))
        track.style.setProperty('--patch-dock-copy', String(ease(progress, 0.58, 0.94)))
        canvas.style.opacity = String(1 - ease(progress, 0.72, 0.94))
      }
      veil.draw({
        ...scene,
        pointer,
        ...(device ? {} : { reveal: progress }),
        ...(seat ? { seat } : {}),
        pulses,
      })

      const positionOnRail =
        showPacket && tag.reading > 0 && tag.reading < 1
          ? veil.packetPosition(tag.lane, tag.head - 3.25)
          : undefined
      const client = clients[tag.cycle % clients.length]
      if (positionOnRail && client) {
        if (mark.getAttribute('src') !== client.icon) {
          mark.src = client.icon
          mark.alt = client.name
        }
        mark.hidden = false
        mark.style.translate = `${positionOnRail.x}px ${positionOnRail.y}px`
        mark.style.opacity = String(Math.min(1, tag.reading * 6, (1 - tag.reading) * 5))
      } else {
        mark.hidden = true
      }
      schedule()
    }

    function schedule() {
      if (!animation && visible && veil && track?.hasAttribute('data-scroll-reveal')) {
        animation = window.requestAnimationFrame(draw)
      }
    }

    function measure() {
      if (!track || !frame || !veil || !track.hasAttribute('data-scroll-reveal')) {
        return
      }

      width = frame.clientWidth
      height = frame.clientHeight
      distance = track.offsetHeight - frame.offsetHeight
      veil.resize(width, height)
      schedule()
    }

    function disable() {
      window.cancelAnimationFrame(animation)
      animation = 0
      last = 0
      progress = -1
      velocity = 0
      hovering = false
      activeRail = undefined
      pulseStarts.fill(-Infinity)
      if (mark) {
        mark.hidden = true
      }
      track?.removeAttribute('data-scroll-reveal')
      track?.removeAttribute('data-revealed')
      track?.removeAttribute('data-reveal-progress')
      track?.removeAttribute('data-intro-progress')
      track?.removeAttribute('style')
      canvas?.style.removeProperty('opacity')
      track?.setAttribute('data-static', '')
      if (content) {
        content.inert = false
      }
    }

    function configure() {
      if (motion.matches || shortViewport.matches) {
        disable()
        return
      }

      if (!veil && canvas) {
        veil = createLogoVeil(canvas, paths)
      }

      if (!veil) {
        disable()
        return
      }

      track?.removeAttribute('data-static')
      track?.setAttribute('data-scroll-reveal', '')
      start = performance.now()
      measure()
      window.cancelAnimationFrame(animation)
      draw(start)
    }

    function pointerMove(event: PointerEvent) {
      if (!frame || !veil || event.pointerType === 'touch' || motion.matches || progress >= 0.997) {
        return
      }

      const bounds = frame.getBoundingClientRect()
      const x = event.clientX - bounds.left
      const y = event.clientY - bounds.top
      const fromX = hovering ? pointerX : x
      const fromY = hovering ? pointerY : y
      const steps = Math.max(1, Math.min(35, Math.ceil(Math.hypot(x - fromX, y - fromY) / 12)))
      const now = performance.now()
      for (let step = 1; step <= steps; step++) {
        const fraction = step / steps
        const lane =
          progress < 0.12
            ? veil.hitTest(fromX + (x - fromX) * fraction, fromY + (y - fromY) * fraction)
            : undefined
        if (lane !== undefined && lane !== activeRail) {
          const previous = pulseStarts[lane] ?? -Infinity
          if ((now - previous) * packetSpeed > (totals[lane] ?? 0) + 10) {
            pulseStarts[lane] = now
          }
        }
        activeRail = lane
      }

      pointerX = x
      pointerY = y
      if (pointer[2] === 0) {
        pointer[0] = pointerX
        pointer[1] = pointerY
      }
      hovering = true
    }

    function pointerLeave() {
      hovering = false
      activeRail = undefined
    }

    function loseContext(event: Event) {
      event.preventDefault()
      veil?.destroy()
      veil = null
      disable()
    }

    const resize = new ResizeObserver(measure)
    const intersection = new IntersectionObserver(([entry]) => {
      visible = Boolean(entry?.isIntersecting)
      if (visible) {
        schedule()
      } else {
        window.cancelAnimationFrame(animation)
        animation = 0
        last = 0
      }
    })

    configure()
    resize.observe(frame)
    intersection.observe(track)
    window.addEventListener('scroll', schedule, { passive: true })
    motion.addEventListener('change', configure)
    shortViewport.addEventListener('change', configure)
    frame.addEventListener('pointermove', pointerMove)
    frame.addEventListener('pointerleave', pointerLeave)
    canvas.addEventListener('webglcontextlost', loseContext)
    canvas.addEventListener('webglcontextrestored', configure)

    return () => {
      disable()
      veil?.destroy()
      resize.disconnect()
      intersection.disconnect()
      window.removeEventListener('scroll', schedule)
      motion.removeEventListener('change', configure)
      shortViewport.removeEventListener('change', configure)
      frame.removeEventListener('pointermove', pointerMove)
      frame.removeEventListener('pointerleave', pointerLeave)
      canvas.removeEventListener('webglcontextlost', loseContext)
      canvas.removeEventListener('webglcontextrestored', configure)
    }
  }, [dockLogo])

  return (
    <div className="patch-scroll-track" data-dock-opening={dockLogo || undefined} ref={trackRef}>
      <span className="patch-scroll-destination" id="patch-intro-end" />
      <div className="patch-scroll-frame" ref={frameRef}>
        <a className="patch-scroll-hint" href="#patch-intro-end">
          {dockLogo ? 'Skip intro' : 'Scroll to explore'} <span aria-hidden="true">↓</span>
        </a>
        <div className="patch-scroll-content" ref={contentRef}>
          {children}
        </div>
        <div className="patch-scroll-cover" aria-hidden="true">
          <div className="patch-scroll-poster">
            <i />
            <i />
            <i />
          </div>
          <svg className="patch-scroll-paths" aria-hidden="true" viewBox="11.5 9.5 76 76">
            {revealStripes.map(({ path, name }) => (
              <path key={name} data-intro-stroke d={path} />
            ))}
          </svg>
          <canvas
            className="patch-scroll-canvas"
            aria-hidden="true"
            tabIndex={-1}
            ref={canvasRef}
          />
          <img className="patch-signal-mark" alt="" ref={signalRef} hidden />
        </div>
      </div>
    </div>
  )
}

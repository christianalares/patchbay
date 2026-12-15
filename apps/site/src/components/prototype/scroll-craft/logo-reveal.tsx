import { useEffect, useRef } from 'react'
import { revealStripes } from '../hero-art'
import { createLogoOpening, logoOpeningDuration } from './logo-opening'
import { createLogoVeil } from './logo-veil'
import './logo-reveal.css'

export function LogoReveal() {
  const stageRef = useRef<HTMLElement>(null)
  const veilRef = useRef<HTMLCanvasElement>(null)
  const replayRef = useRef<() => void>(undefined)

  useEffect(() => {
    const stage = stageRef.current
    const svg = stage?.querySelector('svg')
    const camera = svg?.querySelector('[data-camera]')
    const canvas = veilRef.current
    if (!stage || !svg || !camera || !canvas) {
      return
    }

    const paths = Array.from(svg.querySelectorAll<SVGPathElement>('[data-stroke]'))
    const opening = createLogoOpening(paths)
    const dashGap = Math.max(0, ...paths.map((path) => path.getTotalLength())) + 10
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)')
    let veil: ReturnType<typeof createLogoVeil> = null
    let frame = 0
    let progress = 0
    let visible = true
    let start = 0
    let last = 0
    let width = 0
    let height = 0
    const pointer: [number, number, number] = [0, 0, 0]
    let pointerX = 0
    let pointerY = 0
    let hovering = false

    function measure(nextWidth: number, nextHeight: number) {
      width = nextWidth
      height = nextHeight
      svg?.setAttribute('viewBox', `0 0 ${width} ${height}`)
      veil?.resize(width, height)
    }

    function draw(elapsed: number) {
      if (!stage || !camera || width === 0 || height === 0) {
        return
      }

      const scene = opening(elapsed, width, height)
      const { progress: time, macro, scale, centerX, centerY, weight, lengths } = scene
      const material = preference.matches ? null : veil

      if (material) {
        material.draw({ ...scene, pointer })
      } else {
        for (const [index, path] of paths.entries()) {
          path.setAttribute(
            'stroke-dasharray',
            time === 1 ? 'none' : `${lengths[index] ?? 0} ${dashGap}`,
          )
        }
        camera.setAttribute(
          'transform',
          `translate(${width / 2} ${height / 2}) scale(${scale}) translate(${-centerX} ${-centerY})`,
        )
        camera.setAttribute('stroke-width', String(weight))
      }

      if (time !== progress || !stage.dataset.phase) {
        stage.style.setProperty('--logo-grid-zoom', String(1 + 1.8 * macro))
        stage.style.setProperty('--logo-grid-drift', `${-height * 0.07 * (1 - macro)}px`)
        stage.dataset.phase = time === 1 ? 'settled' : 'drawing'
        stage.dataset.revealProgress = time.toFixed(3)
      }
      progress = time
    }

    function tick(now: number) {
      frame = 0
      const delta = last ? Math.min((now - last) / 1000, 0.05) : 0
      last = now
      const follow = 1 - Math.exp(-delta * 11)
      pointer[0] += (pointerX - pointer[0]) * follow
      pointer[1] += (pointerY - pointer[1]) * follow
      pointer[2] += (Number(hovering) - pointer[2]) * follow

      const elapsed = Math.max(0, now - start)
      draw(elapsed)
      queueFrame()
    }

    function queueFrame() {
      if (!frame && visible && !preference.matches && (veil || progress < 1)) {
        frame = window.requestAnimationFrame(tick)
      }
    }

    function setupVeil() {
      if (!canvas || !stage || preference.matches || veil) {
        return
      }

      veil = createLogoVeil(canvas, paths)
      veil?.resize(width, height)
    }

    function play() {
      window.cancelAnimationFrame(frame)
      frame = 0
      last = 0
      start = performance.now()
      pointer[2] = 0
      hovering = false
      setupVeil()
      draw(preference.matches ? logoOpeningDuration : 0)
      stage?.toggleAttribute('data-veil', Boolean(veil && !preference.matches))
      queueFrame()
    }

    function pointerMove(event: PointerEvent) {
      if (!stage || !veil || preference.matches || event.pointerType === 'touch') {
        return
      }

      const bounds = stage.getBoundingClientRect()
      pointerX = event.clientX - bounds.left
      pointerY = event.clientY - bounds.top
      if (pointer[2] === 0) {
        pointer[0] = pointerX
        pointer[1] = pointerY
      }
      hovering = true
    }

    function pointerLeave() {
      hovering = false
    }

    function loseContext(event: Event) {
      event.preventDefault()
      veil?.destroy()
      veil = null
      stage?.removeAttribute('data-veil')
      draw(preference.matches ? logoOpeningDuration : Math.max(0, performance.now() - start))
    }

    function restoreContext() {
      setupVeil()
      draw(preference.matches ? logoOpeningDuration : Math.max(0, performance.now() - start))
      stage?.toggleAttribute('data-veil', Boolean(veil && !preference.matches))
      queueFrame()
    }

    const bounds = stage.getBoundingClientRect()
    measure(bounds.width, bounds.height)
    const resize = new ResizeObserver(([entry]) => {
      if (entry) {
        measure(entry.contentRect.width, entry.contentRect.height)
        draw(preference.matches ? logoOpeningDuration : Math.max(0, performance.now() - start))
      }
    })
    const intersection = new IntersectionObserver(([entry]) => {
      visible = Boolean(entry?.isIntersecting)
      if (visible) {
        queueFrame()
      } else {
        window.cancelAnimationFrame(frame)
        frame = 0
        last = 0
        pointer[2] = 0
        hovering = false
      }
    })

    resize.observe(stage)
    intersection.observe(stage)
    preference.addEventListener('change', play)
    stage.addEventListener('pointermove', pointerMove)
    stage.addEventListener('pointerleave', pointerLeave)
    canvas.addEventListener('webglcontextlost', loseContext)
    canvas.addEventListener('webglcontextrestored', restoreContext)
    replayRef.current = play
    play()

    return () => {
      window.cancelAnimationFrame(frame)
      resize.disconnect()
      intersection.disconnect()
      veil?.destroy()
      preference.removeEventListener('change', play)
      stage.removeEventListener('pointermove', pointerMove)
      stage.removeEventListener('pointerleave', pointerLeave)
      canvas.removeEventListener('webglcontextlost', loseContext)
      canvas.removeEventListener('webglcontextrestored', restoreContext)
      replayRef.current = undefined
    }
  }, [])

  return (
    <section className="patch-logo-reveal" ref={stageRef} aria-label="Patchbay logo reveal">
      <div className="patch-logo-grid" aria-hidden="true" />
      <div className="patch-logo-opening" aria-hidden="true">
        <i />
        <i />
        <i />
      </div>
      <svg className="patch-logo-camera" aria-hidden="true" viewBox="11.5 9.5 76 76" fill="none">
        <g data-camera strokeWidth="4.65" strokeLinecap="round" strokeLinejoin="round">
          {revealStripes.map(({ path, name }, index) => (
            <path key={name} d={path} data-stroke={index} className="patch-logo-stroke" />
          ))}
        </g>
      </svg>
      <canvas className="patch-logo-veil" aria-hidden="true" tabIndex={-1} ref={veilRef} />
      <div className="patch-logo-grain" aria-hidden="true" />
      <button type="button" className="patch-logo-replay" onClick={() => replayRef.current?.()}>
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none">
          <path d="M4 10a6 6 0 1 1 2 4.5M4 5v5h5" />
        </svg>
        Replay intro
      </button>
    </section>
  )
}

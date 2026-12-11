import { type ReactNode, useEffect, useRef } from 'react'
import { type Group, type Material, Mesh, OrthographicCamera, type Texture, Vector3 } from 'three'
import { revealStripes } from '../hero-art'
import {
  blend,
  type CablePoint,
  type CablePointer,
  clamp,
  createCable,
  createLoosePlug,
  ease,
} from './cable-dynamics'
import chatgpt from './client-marks/chatgpt.png'
import claude from './client-marks/claude.svg'
import grok from './client-marks/grok.png'
import pi from './client-marks/pi.jpg'
import {
  buildConnectors,
  buildHardware,
  createStudio,
  disposeScene,
  makeSignalTexture,
  plugLength,
  socketMouth,
} from './live-hardware-model'
import { createLogoOpening } from './logo-opening'
import { paintCable } from './physical-cable'
import { createRackCabling } from './rack-cabling'

const brands = [
  { image: chatgpt, ink: 'dark' },
  { image: claude, ink: 'alpha' },
  { image: grok, ink: 'light' },
  { image: pi, ink: 'color' },
] as const

const inputPitch = -1.02
const outputPitch = 1.17
const vectors = {
  plugTip: new Vector3(0, 0, -0.035),
  plugBack: new Vector3(0, 0, plugLength - 0.045),
}

function recordMaterials(group: Group) {
  const materials = new Map<Material, { opacity: number; transparent: boolean; depth: boolean }>()
  group.traverse((part) => {
    if (part instanceof Mesh) {
      for (const material of Array.isArray(part.material) ? part.material : [part.material]) {
        materials.set(material, {
          opacity: material.opacity,
          transparent: material.transparent,
          depth: material.depthWrite,
        })
      }
    }
  })
  return materials
}

export function LiveHardwareIntro({
  children,
  studio = false,
}: {
  children?: ReactNode
  studio?: boolean
}) {
  const trackRef = useRef<HTMLDivElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const webglRef = useRef<HTMLCanvasElement>(null)
  const ropeRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = webglRef.current
    const rope = ropeRef.current
    const page = canvas?.closest<HTMLElement>('.patch-landing')
    const track = studio
      ? page?.querySelector<HTMLDivElement>('[data-studio-hero]')
      : trackRef.current
    const frame = studio ? track : frameRef.current
    const content =
      contentRef.current ?? track?.querySelector<HTMLDivElement>('.patch-scroll-content')
    const photo = track?.querySelector<HTMLImageElement>('[data-dock-logo]')
    const railPaths = Array.from(track?.querySelectorAll<SVGPathElement>('[data-live-rail]') ?? [])
    const inputs = Array.from(page?.querySelectorAll<HTMLElement>('[data-live-input]') ?? [])
    const outputs = Array.from(page?.querySelectorAll<HTMLElement>('[data-live-output]') ?? [])
    const brush = rope?.getContext('2d')
    const motion = window.matchMedia('(prefers-reduced-motion: reduce), (max-height: 360px)')
    if (
      !track ||
      !frame ||
      !content ||
      !canvas ||
      !rope ||
      !photo ||
      !page ||
      !brush ||
      !inputs.length ||
      (!studio && !railPaths.length)
    ) {
      return
    }

    const setup = { track, frame, content, canvas, rope, photo, page, brush }
    let dispose: (() => void) | undefined
    const configure = () => {
      dispose?.()
      dispose = undefined
      if (motion.matches) {
        return
      }
      let renderContext: ReturnType<typeof createStudio>
      try {
        renderContext = createStudio(canvas, studio)
      } catch {
        return
      }
      dispose = startHardware(setup, renderContext, railPaths, inputs, outputs, studio)
    }

    motion.addEventListener('change', configure)
    configure()
    return () => {
      motion.removeEventListener('change', configure)
      dispose?.()
    }
  }, [studio])

  const canvases = (
    <>
      <canvas className="patch-live-rope" aria-hidden="true" tabIndex={-1} ref={ropeRef} />
      <canvas className="patch-live-render" aria-hidden="true" tabIndex={-1} ref={webglRef} />
    </>
  )

  if (studio) {
    return canvases
  }

  return (
    <div className="patch-scroll-track patch-live-track" ref={trackRef}>
      <span className="patch-scroll-destination" id="patch-intro-end" />
      <div className="patch-scroll-frame" ref={frameRef}>
        <a className="patch-scroll-hint" href="#patch-intro-end">
          Skip intro <span aria-hidden="true">↓</span>
        </a>
        <div className="patch-scroll-content" ref={contentRef}>
          {children}
        </div>
        <div className="patch-live-backdrop" aria-hidden="true" />
      </div>
      <svg className="patch-scroll-paths" aria-hidden="true">
        {revealStripes.map(({ path, name }) => (
          <path key={name} data-live-rail d={path} />
        ))}
      </svg>
      {canvases}
    </div>
  )
}

type HardwareElements = {
  track: HTMLDivElement
  frame: HTMLDivElement
  content: HTMLDivElement
  canvas: HTMLCanvasElement
  rope: HTMLCanvasElement
  photo: HTMLImageElement
  page: HTMLElement
  brush: CanvasRenderingContext2D
}

function startHardware(
  { track, frame, content, canvas, rope, photo, page, brush }: HardwareElements,
  { renderer, environment, scene }: ReturnType<typeof createStudio>,
  railPaths: SVGPathElement[],
  inputs: HTMLElement[],
  outputs: HTMLElement[],
  studio: boolean,
) {
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 2600)
  camera.position.z = 1260
  const hardware = studio ? null : buildHardware(railPaths)
  if (hardware) {
    scene.add(hardware.model)
  }
  const lighting = hardware ? recordMaterials(hardware.chassis) : undefined
  const rack = studio
    ? createRackCabling(scene, inputs, photo, {
        warm: page.dataset.panelLight === 'warm',
        satin: page.dataset.panelGlass === 'satin',
      })
    : undefined
  const sections = studio ? null : buildConnectors()
  const fittings = sections
    ? inputs.map((element) => {
        const input = sections.socket()
        const plug = sections.plug()
        input.rotation.x = inputPitch
        scene.add(input, plug)
        return {
          element,
          input,
          plug,
          rope: createCable(),
          loose: createLoosePlug(),
          arrival: 0,
        }
      })
    : []
  const origins = sections
    ? outputs.map((element) => {
        const mount = sections.socket()
        const lead = sections.plug()
        mount.rotation.x = outputPitch
        lead.position.z = -0.035
        mount.add(lead)
        scene.add(mount)
        return { element, mount, lead }
      })
    : []

  const opening = createLogoOpening(railPaths)
  const textureAssets: (Texture | null)[] = []
  const assetImages = (hardware ? brands : []).map(({ image, ink }, index) => {
    const mark = new Image()
    mark.onload = () => {
      textureAssets[index] = makeSignalTexture(mark, ink)
      schedule()
    }
    mark.src = image
    return mark
  })

  const pointer: CablePointer = { x: -300, y: -300, dx: 0, dy: 0, strength: 0 }
  const screenPointer = { x: -300, y: -300 }
  const cursorSignal = hardware?.rails.map(() => -Infinity) ?? []
  const world = new Vector3()
  let pressed = false
  let pointerInside = false
  let hoveredRail = -1
  let width = 0
  let height = 0
  let scroll = window.scrollY
  let progress = -1
  let last = 0
  let request = 0
  let settleUntil = 0
  let canvasOffset = NaN
  let start = performance.now()
  let stopped = false

  if (hardware) {
    track.setAttribute('data-scroll-reveal', '')
  }
  page.setAttribute('data-live-ready', '')

  function measure() {
    width = document.documentElement.clientWidth
    height = window.innerHeight
    const scale = Math.min(window.devicePixelRatio || 1, 1.6)
    renderer.setPixelRatio(scale)
    renderer.setSize(width, height, false)
    if (studio) {
      canvas.style.height = `${height}px`
    }
    rope.width = Math.ceil(width * scale)
    rope.height = Math.ceil(height * scale)
    brush.setTransform(scale, 0, 0, scale, 0, 0)
    camera.left = -width / 2
    camera.right = width / 2
    camera.top = height / 2
    camera.bottom = -height / 2
    camera.updateProjectionMatrix()
    for (const item of fittings) {
      item.rope.reset()
      item.loose.reset()
    }
    rack?.reset()
    wake()
  }

  function project(vector: Vector3): CablePoint {
    return { x: vector.x + width / 2, y: height / 2 - vector.y }
  }

  function onPointer(event: PointerEvent) {
    if (event.pointerType === 'touch') {
      return
    }
    const dx = event.clientX - screenPointer.x
    const dy = event.clientY - screenPointer.y
    pointer.dx = screenPointer.x < 0 ? 0 : Math.max(-28, Math.min(28, dx))
    pointer.dy = screenPointer.y < 0 ? 0 : Math.max(-28, Math.min(28, dy))
    screenPointer.x = event.clientX
    screenPointer.y = event.clientY
    pointerInside = true
    wake()
  }

  function positioned(rect: DOMRect, relativeY: number) {
    return { x: rect.left + rect.width * 0.5, y: rect.top + rect.height * relativeY }
  }

  function placeFitting(group: Group, position: CablePoint, size: number) {
    group.position.set(position.x - width / 2, height / 2 - position.y, 7)
    group.scale.setScalar(size)
    group.updateMatrixWorld(true)
  }

  function updateBoard(now: number, position: number) {
    if (!hardware || !lighting) {
      return
    }

    const intro = opening(Math.max(0, now - start), width, height)
    const settle = ease(position, 0.045, 0.94)
    const photoBox = photo.getBoundingClientRect()
    const fixedScale = (photoBox.width * (width < 650 ? 0.94 : 0.89)) / 113
    const fullScale = intro.scale * (fixedScale / Math.max(0.001, intro.scale)) ** settle
    const centerX = photoBox.left + photoBox.width * 0.5 - width / 2
    const centerY = height / 2 - photoBox.top - photoBox.height * 0.41
    const frameTop = frame.getBoundingClientRect().top
    const shiftX = (49.5 - intro.centerX) * fullScale
    const shiftY = (intro.centerY - 47.5) * fullScale
    hardware.model.scale.setScalar(fullScale)
    hardware.model.position.set(
      blend(shiftX, centerX, settle),
      blend(shiftY + frameTop, centerY, settle),
      0,
    )
    hardware.model.rotation.set(
      -0.69 * settle + intro.macro * 0.028,
      -0.075 * settle,
      0.012 * settle,
    )

    const plate = ease(position, 0.55, 0.92)
    hardware.chassis.visible = plate > 0 && photoBox.bottom > -180
    hardware.chassis.position.z = -3.2 * (1 - plate)
    hardware.model.visible = photoBox.bottom > -150 || position < 0.995
    for (const [material, base] of lighting) {
      material.opacity = base.opacity * plate
      material.transparent = base.transparent || plate < 0.998
      material.depthWrite = base.depth && plate > 0.95
    }
    hardware.model.updateMatrixWorld(true)

    let nearest = -1
    let nearestDistance = Math.max(11, fullScale * 2.45)
    const seconds = (now - start) / 1000
    for (const item of hardware.rails) {
      const shown = blend(intro.lengths[item.rail] ?? 0, item.total, ease(position, 0.08, 0.66))
      item.drawLength(shown)
      const beat = seconds * (23 + item.rail * 1.3) - item.rail * 38 - 12
      const loop = item.total + 42
      const signal = beat > 0 ? (beat % loop) - 8 : -90
      item.packet.value = signal
      item.cursorPacket.value = (now - (cursorSignal[item.rail] ?? -Infinity)) * 0.094 - 3
      if (item.cursorPacket.value > item.total + 14) {
        item.cursorPacket.value = -90
      }

      const logoAt = signal - 3.5
      const texture = textureAssets[(Math.floor(beat / loop) + item.rail * 3) % brands.length]
      item.tag.visible = Boolean(texture && logoAt > 4 && logoAt < shown - 4)
      if (item.tag.visible && texture) {
        if (item.tag.material.map !== texture) {
          item.tag.material.map = texture
          item.tag.material.needsUpdate = true
        }
        item.tag.position.copy(item.at(logoAt))
        item.tag.position.z = 1.62
        item.tag.material.opacity = ease(logoAt, 4, 14) * (1 - ease(logoAt, shown - 14, shown - 4))
      }

      if (hardware.model.visible && pointerInside) {
        for (let distance = 4; distance < shown; distance += 5) {
          const pixel = project(hardware.model.localToWorld(item.at(distance)))
          const proximity = Math.hypot(pixel.x - screenPointer.x, pixel.y - screenPointer.y)
          if (proximity < nearestDistance) {
            nearestDistance = proximity
            nearest = item.rail
          }
        }
      }
    }

    if (
      nearest >= 0 &&
      nearest !== hoveredRail &&
      now - (cursorSignal[nearest] ?? -Infinity) > 1600
    ) {
      cursorSignal[nearest] = now
    }
    hoveredRail = nearest
    const pct = intro.progress.toFixed(3)
    if (track.dataset.introProgress !== pct) {
      track.dataset.introProgress = pct
    }
  }

  function updateChain(elapsed: number, now: number, actual: number) {
    if (!hardware) {
      return false
    }

    const visible = progress > 0.915
    const small = width < 650
    const panelScale = small ? 34 : 51
    const gutter = width - (small ? 12 : 29)
    const startPoint = project(hardware.anchor.getWorldPosition(world))
    const cableStart = { x: startPoint.x, y: startPoint.y + actual }
    const heightTarget = height * (small ? 0.28 : 0.33)
    const heroEnd = track.getBoundingClientRect().bottom + actual - frame.offsetHeight
    let lastY = -Infinity

    brush.clearRect(0, 0, width, height)
    for (const [index, fit] of fittings.entries()) {
      const rect = fit.element.getBoundingClientRect()
      const socketAt = positioned(rect, 0.59)
      placeFitting(fit.input, socketAt, panelScale)
      const seatWorld = fit.input.localToWorld(world.copy(vectors.plugTip))
      const seatX = seatWorld.x + width / 2
      const seatY = height / 2 - seatWorld.y + actual
      const seatZ = seatWorld.z
      fit.arrival = seatY - heightTarget
      lastY = Math.max(lastY, seatY)
      fit.input.visible = visible && socketAt.y > -100 && socketAt.y < height + 100

      const previous = fittings[index - 1]
      const ready = visible && (!previous || scroll >= previous.arrival)
      const connected = ready && scroll >= fit.arrival
      fit.element.toggleAttribute('data-seated', connected)
      if (!ready) {
        fit.plug.visible = false
        fit.rope.reset()
        fit.loose.reset()
        continue
      }

      const source = origins[index - 1]
      let anchor = cableStart
      if (source) {
        const point = positioned(source.element.getBoundingClientRect(), 0.4)
        placeFitting(source.mount, point, panelScale * 0.9)
        source.mount.visible = point.y > -135 && point.y < height + 105
        const base = project(source.lead.localToWorld(world.copy(vectors.plugBack)))
        anchor = { x: base.x, y: base.y + actual }
      }

      const depart = previous?.arrival ?? heroEnd
      const phase = ease(scroll, depart, Math.max(depart + 20, fit.arrival))
      const approach = ease(phase, 0.53, 0.89)
      const insertion = ease(phase, 0.85, 1)
      const sway = Math.sin(now / 580 + index * 1.7) * (small ? 9 : 15) * (1 - approach)
      const reachX = blend(
        anchor.x + (small ? 7 : 12),
        gutter - 16,
        0.055 + ease(phase, 0.03, 0.64) * 0.39,
      )
      const reachY = anchor.y + panelScale * 4.15
      const clearance = panelScale * (socketMouth + 0.82)
      const air = Math.sin(-inputPitch) * clearance
      const goalX = blend(reachX + sway, seatX, approach)
      const goalY = blend(reachY, seatY - air, ease(phase, 0.035, 0.89)) + air * insertion
      const tip = fit.loose.follow({ x: goalX, y: goalY }, elapsed, insertion, pointer)
      if (connected) {
        placeFitting(fit.plug, { x: seatX, y: seatY - actual }, panelScale)
        fit.plug.position.z = seatZ
        fit.plug.quaternion.copy(fit.input.quaternion)
      } else {
        placeFitting(fit.plug, { x: tip.x, y: tip.y - actual }, panelScale)
        fit.plug.position.z =
          seatZ + blend(7, Math.cos(inputPitch) * clearance * (1 - insertion), approach)
        fit.plug.rotation.set(
          blend(-1.36, inputPitch, approach),
          0.04 * (1 - approach),
          0.24 * (1 - approach) + sway * 0.011,
        )
      }
      fit.plug.updateMatrixWorld(true)
      fit.plug.visible =
        fit.plug.position.y < height / 2 + 150 && fit.plug.position.y > -height / 2 - 150

      const base = project(fit.plug.localToWorld(world.copy(vectors.plugBack)))
      const boot = { x: base.x, y: base.y + actual }
      const top = Math.min(anchor.y, boot.y) - 105
      const bottom = Math.max(anchor.y, boot.y) + 145
      if (bottom < actual || top > actual + height) {
        fit.rope.reset()
        continue
      }

      const radius = panelScale * (small ? 0.139 : 0.151)
      brush.globalAlpha = index === 0 ? ease(progress, 0.915, 0.985) : 1
      fit.rope.advance(anchor, boot, elapsed, gutter, pointer)
      const sourceRadius = index === 0 ? 0.19 * 4.1 * hardware.model.scale.x : radius
      paintCable(brush, fit.rope.screenPoints(actual), sourceRadius, radius, {
        x: width,
        y: height,
      })
    }

    for (const [index, origin] of origins.entries()) {
      if (!visible || scroll < (fittings[index]?.arrival ?? Infinity)) {
        const point = positioned(origin.element.getBoundingClientRect(), 0.4)
        placeFitting(origin.mount, point, panelScale * 0.9)
        origin.mount.visible = visible && point.y > -135 && point.y < height + 105
        origin.lead.visible = false
      } else {
        origin.lead.visible = true
      }
    }

    brush.globalAlpha = 1
    return actual < lastY + height * 0.8
  }

  function draw(now: number) {
    request = 0
    if (stopped || !width || !height) {
      return
    }

    const elapsed = last ? Math.min((now - last) / 1000, 0.05) : 1 / 60
    last = now
    const actual = window.scrollY
    const offset = studio ? -page.getBoundingClientRect().top : 0
    const damping = 1 - Math.exp(-elapsed * 10)
    scroll = Math.abs(scroll - actual) < 0.5 ? actual : blend(scroll, actual, damping)
    pointer.x = screenPointer.x
    pointer.y = screenPointer.y + actual
    pointer.strength = blend(pointer.strength, pointerInside ? (pressed ? 1.8 : 1) : 0, damping)
    pointer.dx *= Math.exp(-elapsed * 11)
    pointer.dy *= Math.exp(-elapsed * 11)

    if (hardware) {
      const trail = track.offsetHeight - frame.offsetHeight
      const target = trail > 0 ? clamp(-track.getBoundingClientRect().top / trail, 0, 1) : 1
      progress = progress < 0 ? target : blend(progress, target, damping)
      if (Math.abs(progress - target) < 0.003) {
        progress = target
      }

      const revealed = progress >= 0.998
      track.toggleAttribute('data-revealed', revealed)
      content.inert = progress < 0.86
      const scrollPosition = progress.toFixed(3)
      if (track.dataset.revealProgress !== scrollPosition) {
        track.dataset.revealProgress = scrollPosition
      }
      track.style.setProperty('--patch-live-field', String(1 - ease(progress, 0.47, 0.95)))
      track.style.setProperty('--patch-live-copy', String(ease(progress, 0.59, 0.94)))
      updateBoard(now, progress)
    }
    const inChain = rack
      ? rack.draw({
          width,
          height,
          elapsed,
          now,
          actual,
          scroll,
          pointer,
        })
      : updateChain(elapsed, now, actual)
    if (studio && offset !== canvasOffset) {
      // Between renders, native scrolling carries the last frame and its mounts with the page.
      canvas.style.translate = `0 ${offset}px`
      canvasOffset = offset
    }
    renderer.render(scene, camera)

    if (
      !document.hidden &&
      (hardware?.model.visible ||
        (inChain && (!studio || now < settleUntil)) ||
        Math.abs(actual - scroll) > 0.5)
    ) {
      schedule()
    } else {
      last = 0
    }
  }

  function schedule() {
    if (!request && !stopped && !document.hidden) {
      request = window.requestAnimationFrame(draw)
    }
  }

  function wake() {
    if (studio) {
      settleUntil = performance.now() + 1200
    }
    schedule()
  }

  const leave = () => {
    pointerInside = false
    pressed = false
    wake()
  }
  const press = (event: PointerEvent) => {
    if (event.pointerType !== 'touch') {
      pressed = true
      wake()
    }
  }
  const release = () => {
    pressed = false
    wake()
  }
  const loseContext = () => cleanup()
  const size = new ResizeObserver(measure)
  size.observe(frame)
  const layout = studio ? new ResizeObserver(wake) : undefined
  if (layout) {
    layout.observe(page)
    for (const box of page.querySelectorAll('[data-tool-box]')) {
      layout.observe(box)
    }
  }
  window.addEventListener('resize', measure)
  window.addEventListener('scroll', wake, { passive: true })
  window.addEventListener('pointermove', onPointer, { passive: true })
  window.addEventListener('pointerdown', press, { passive: true })
  window.addEventListener('pointerup', release, { passive: true })
  window.addEventListener('pointercancel', release, { passive: true })
  window.addEventListener('blur', leave)
  document.documentElement.addEventListener('pointerleave', leave)
  document.addEventListener('visibilitychange', wake)
  canvas.addEventListener('webglcontextlost', loseContext)
  start = performance.now()
  measure()

  function cleanup() {
    if (stopped) {
      return
    }
    stopped = true
    window.cancelAnimationFrame(request)
    size.disconnect()
    layout?.disconnect()
    window.removeEventListener('resize', measure)
    window.removeEventListener('scroll', wake)
    window.removeEventListener('pointermove', onPointer)
    window.removeEventListener('pointerdown', press)
    window.removeEventListener('pointerup', release)
    window.removeEventListener('pointercancel', release)
    window.removeEventListener('blur', leave)
    document.documentElement.removeEventListener('pointerleave', leave)
    document.removeEventListener('visibilitychange', wake)
    canvas.removeEventListener('webglcontextlost', loseContext)
    if (hardware) {
      track.removeAttribute('data-scroll-reveal')
      track.removeAttribute('data-revealed')
      track.removeAttribute('data-reveal-progress')
      track.removeAttribute('data-intro-progress')
      track.style.removeProperty('--patch-live-field')
      track.style.removeProperty('--patch-live-copy')
      content.inert = false
    }
    page.removeAttribute('data-live-ready')
    if (studio) {
      canvas.style.removeProperty('height')
      canvas.style.removeProperty('translate')
    }
    for (const element of inputs) {
      element.removeAttribute('data-seated')
    }
    for (const image of assetImages) {
      image.onload = null
    }
    for (const fit of hardware?.rails ?? []) {
      fit.tag.material.map = null
    }
    for (const texture of textureAssets) {
      texture?.dispose()
    }
    rack?.dispose()
    disposeScene(scene)
    environment.dispose()
    renderer.dispose()
  }

  return cleanup
}

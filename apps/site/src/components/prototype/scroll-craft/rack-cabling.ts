import { type Scene, Vector3 } from 'three'
import { type CablePointer, clamp, ease } from './cable-dynamics'
import { createFrostedPanelLight, type PanelFinish } from './frosted-panel-light'
import { buildConnectors, plugLength } from './live-hardware-model'
import { joinStart, photoCenter, photoHeight, photoWidth } from './photographed-lead'
import { makeRackOccluder, makeWire } from './rack-cable-model'
import { createLeadMotion, type LeadEnd } from './rack-cable-motion'

const pitch = 0.27
const inletDepth = -12
const bore = new Vector3(0, 0, -0.035)
const collar = new Vector3(0, 0, 0.69)
const strainRelief = new Vector3(0, 0, plugLength - 0.07)

type View = {
  width: number
  height: number
  actual: number
  scroll: number
  elapsed: number
  now: number
  pointer: CablePointer
}

export function createRackCabling(
  scene: Scene,
  inputs: HTMLElement[],
  photo: HTMLImageElement,
  glass: PanelFinish,
) {
  const hardware = buildConnectors(true)
  const frost = createFrostedPanelLight(glass)
  const panels = inputs.flatMap((input, index) => {
    const box = input.closest<HTMLElement>('[data-tool-box]')
    const deck = box?.querySelector<HTMLElement>('[data-panel-top]')
    const backlight = box?.querySelector<HTMLElement>('[data-tool-backlight]')
    if (!box || !deck || !backlight) {
      return []
    }

    const output = box.querySelector<HTMLElement>('[data-live-output]')
    const socket = hardware.socket()
    const plug = hardware.plug()
    const gland = output ? hardware.exit() : undefined
    const occluder = makeRackOccluder()
    const wire = makeWire(index === 0 ? photo : undefined)
    socket.rotation.x = pitch - Math.PI / 2
    if (gland) {
      gland.rotation.x = pitch + Math.PI / 2
      scene.add(gland)
    }
    scene.add(occluder, socket, plug, wire.mesh)

    return {
      input,
      output,
      box,
      deck,
      socket,
      plug,
      gland,
      occluder,
      wire,
      lead: createLeadMotion(),
      light: frost?.mount(backlight),
      energized: false,
      arrival: 0,
      arrivalTime: -Infinity,
    }
  })

  const source: LeadEnd = { position: new Vector3(), tangent: new Vector3() }
  const endpoint: LeadEnd = {
    position: new Vector3(),
    tangent: new Vector3(0, Math.cos(pitch), -Math.sin(pitch)),
  }
  const seat = new Vector3()
  let started = false

  const fromWorld = (point: Vector3, view: View) =>
    point.set(point.x + view.width / 2, view.height / 2 - point.y + view.actual, point.z)

  return {
    reset() {
      for (const panel of panels) {
        panel.lead.reset()
      }
    },
    dispose() {
      for (const panel of panels) {
        panel.light?.dispose()
        panel.wire.dispose()
        panel.input.removeAttribute('data-energized')
        panel.box.removeAttribute('data-energized')
      }
      frost?.dispose()
    },
    draw(view: View) {
      const { width, height, actual, scroll, elapsed, pointer, now } = view
      const stacked = width <= 800
      const scale = width < 650 ? 25 : 34
      const plate = photo.getBoundingClientRect()
      const photoScale = plate.width / photoWidth
      let visible = false

      for (const [index, panel] of panels.entries()) {
        const { box, deck, input, output, socket, plug, gland, occluder, wire, lead, light } = panel
        const rect = box.getBoundingClientRect()
        const inRange = rect.bottom > -140 && rect.top < height + 155
        const localTop = height / 2 - rect.top
        const inlet = input.getBoundingClientRect()
        const inletX = inlet.left + inlet.width / 2 - rect.left

        occluder.position.set(
          rect.left + rect.width * 0.5 - width / 2,
          localTop - rect.height * 0.5,
          13,
        )
        occluder.scale.set(Math.max(1, rect.width - 2), rect.height, 1)
        occluder.visible = inRange

        socket.position.set(
          rect.left + inletX - width / 2,
          localTop + deck.getBoundingClientRect().height * 0.47,
          inletDepth,
        )
        socket.scale.setScalar(scale * 0.94)
        socket.updateMatrixWorld(true)
        socket.visible = inRange
        fromWorld(socket.localToWorld(seat.copy(bore)), view)
        panel.arrival = seat.y - height * (stacked ? 0.36 : 0.42)

        if (gland && output) {
          const outlet = output.getBoundingClientRect()
          gland.position.set(
            outlet.left + outlet.width * 0.5 - width / 2,
            height / 2 - rect.bottom + 5.2,
            inletDepth - 5,
          )
          gland.scale.setScalar(scale)
          gland.updateMatrixWorld(true)
          gland.visible = inRange
        }

        const powered =
          scroll >= panel.arrival || (panel.energized && scroll > panel.arrival - height * 0.029)
        if (powered !== panel.energized) {
          if (powered && started && inRange) {
            lead.kick(stacked ? 0.58 : 0.78)
            panel.arrivalTime = now
          } else {
            panel.arrivalTime = -Infinity
          }
          panel.energized = powered
          input.toggleAttribute('data-energized', powered)
          box.toggleAttribute('data-energized', powered)
        }

        if (inRange) {
          const age = now - panel.arrivalTime
          const dip = 0.105 * ease(age, 62, 92) * (1 - ease(age, 96, 154))
          const power = powered ? (0.65 + 0.35 * ease(age, 0, 49)) * (1 - dip) : 0
          const strike = powered ? 1 - ease(age, 0, 135) : 0
          light?.draw(inletX / rect.width, power, strike)
          visible = true
        }

        plug.position.set(seat.x - width / 2, height / 2 + actual - seat.y, seat.z)
        plug.scale.copy(socket.scale)
        plug.quaternion.copy(socket.quaternion)
        plug.updateMatrixWorld(true)
        plug.visible = inRange
        fromWorld(plug.localToWorld(endpoint.position.copy(strainRelief)), view)

        const previous = panels[index - 1]
        const fromPhoto = !previous?.gland
        if (previous?.gland) {
          fromWorld(previous.gland.localToWorld(source.position.copy(collar)), view)
          source.tangent.copy(endpoint.tangent)
        } else {
          source.position.set(
            plate.left + photoCenter(joinStart) * photoScale,
            plate.top + (joinStart / photoHeight) * plate.height + actual,
            -7,
          )
          source.tangent.set(0.09, 1, -0.045).normalize()
        }

        if (endpoint.position.y < actual - 160 || source.position.y > actual + height + 150) {
          wire.mesh.visible = false
          lead.reset()
          continue
        }

        const depart = previous
          ? Math.max(previous.arrival + height * 0.15, source.position.y - height * 0.76)
          : Math.max(0, source.position.y - height * 0.8)
        const phase = clamp((scroll - depart) / Math.max(40, panel.arrival - depart), 0, 1)
        const gain = ease(phase, 0, 0.058) * (1 - ease(phase, 0.965, 1))
        const points = lead.update(
          source,
          endpoint,
          elapsed,
          width - (stacked ? 11 : 29),
          pointer,
          fromPhoto ? photoScale : 0,
        )
        const sleeve = scale * 0.185
        wire.update(
          points,
          actual,
          width,
          height,
          sleeve,
          fromPhoto ? photoScale * 21 : sleeve,
          1,
          phase,
          gain,
          fromPhoto ? plate : undefined,
        )
        visible = true
      }
      started = true
      return visible
    },
  }
}

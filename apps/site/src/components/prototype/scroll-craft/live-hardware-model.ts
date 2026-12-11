import {
  ACESFilmicToneMapping,
  AmbientLight,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  Color,
  DirectionalLight,
  DoubleSide,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  PMREMGenerator,
  RepeatWrapping,
  Scene,
  Shape,
  SRGBColorSpace,
  TubeGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three'

const noseAxis = new Vector3(0, 0, 1)
export const plugLength = 2.92
export const socketMouth = 0.39

export function createStudio(canvas: HTMLCanvasElement, cool = false) {
  const renderer = new WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    powerPreference: 'high-performance',
  })
  renderer.setClearColor(0, 0)
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.02
  renderer.outputColorSpace = SRGBColorSpace

  const lights = new Scene()
  lights.background = new Color(0.095, 0.094, 0.093)
  function softbox(x: number, y: number, z: number, width: number, height: number, color: Color) {
    const panel = new Mesh(
      new PlaneGeometry(width, height),
      new MeshBasicMaterial({ color, side: DoubleSide }),
    )
    if (cool) {
      const neutral = color.g
      panel.material.color.setRGB(neutral * 0.97, neutral, neutral * 1.04)
    }
    panel.position.set(x, y, z)
    panel.lookAt(0, 0, 0)
    lights.add(panel)
  }

  softbox(-7, 9, 8, 3.4, 8, new Color(1.7, 1.67, 1.63))
  softbox(8, -4, 8, 1.2, 8.5, new Color(4.0, 3.94, 3.86))
  softbox(0, -9, 2, 8, 3.8, new Color(2.55, 2.41, 2.25))
  softbox(6, 10, 4, 6, 1.5, new Color(2.2, 2.04, 1.84))
  softbox(-10, -5, -2, 7, 4, new Color(0.48, 0.48, 0.49))

  const generator = new PMREMGenerator(renderer)
  const environment = generator.fromScene(lights, 0.026, 0.1, 50, { size: 128 })
  generator.dispose()
  disposeScene(lights)

  const scene = new Scene()
  scene.environment = environment.texture
  scene.environmentIntensity = 1
  const key = new DirectionalLight(cool ? 0xf0f6ff : 0xfff7eb, 1.15)
  key.position.set(-8, 7, 6)
  scene.add(key, new AmbientLight(cool ? 0xf2f6ff : 0xfaf8f5, 0.3))

  return { renderer, environment, scene }
}

export function disposeScene(scene: Scene) {
  const geometries = new Set<BufferGeometry>()
  const materials = new Set<MeshStandardMaterial | MeshBasicMaterial>()
  scene.traverse((object) => {
    if (object instanceof Mesh) {
      geometries.add(object.geometry)
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        materials.add(material)
      }
    }
  })
  for (const geometry of geometries) {
    geometry.dispose()
  }
  for (const material of materials) {
    material.map?.dispose()
    material.dispose()
  }
}

function roundedRect(w: number, h: number, r: number) {
  const x = w / 2
  const y = h / 2
  const shape = new Shape()
  shape.moveTo(-x + r, -y)
  shape.lineTo(x - r, -y)
  shape.quadraticCurveTo(x, -y, x, -y + r)
  shape.lineTo(x, y - r)
  shape.quadraticCurveTo(x, y, x - r, y)
  shape.lineTo(-x + r, y)
  shape.quadraticCurveTo(-x, y, -x, y - r)
  shape.lineTo(-x, -y + r)
  shape.quadraticCurveTo(-x, -y, -x + r, -y)
  return shape
}

function relief(w: number, h: number, depth: number, corner: number, bevel: number) {
  return new ExtrudeGeometry(roundedRect(w, h, corner), {
    depth,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 3,
    curveSegments: 14,
  })
}

function lathe(profile: ReadonlyArray<readonly [number, number]>, material: MeshStandardMaterial) {
  const geometry = new LatheGeometry(
    profile.map(([r, z]) => new Vector2(r, z)),
    36,
  )
  geometry.rotateX(Math.PI / 2)
  return new Mesh(geometry, material)
}

export function buildConnectors(rack = false) {
  const shell = new MeshPhysicalMaterial({
    color: rack ? 0x34363a : 0x353330,
    metalness: rack ? 0.72 : 0.84,
    roughness: rack ? 0.32 : 0.27,
    anisotropy: rack ? 0.21 : 0.54,
  })
  const edge = new MeshStandardMaterial({
    color: rack ? 0x777a81 : 0x77736a,
    metalness: 0.95,
    roughness: rack ? 0.29 : 0.24,
  })
  const rubber = new MeshStandardMaterial({ color: 0x171719, metalness: 0.04, roughness: 0.51 })
  const recess = new MeshStandardMaterial({ color: 0x080809, roughness: 0.7 })
  const gold = new MeshStandardMaterial({ color: 0xcda361, metalness: 0.86, roughness: 0.23 })
  const pins = [Math.PI / 2, (Math.PI * 7) / 6, (Math.PI * 11) / 6]

  function socket() {
    const part = new Group()
    const plate = new Mesh(relief(1.76, 1.44, rack ? 0.09 : 0.19, 0.15, 0.035), shell)
    plate.position.z = rack ? -0.11 : -0.26
    part.add(plate)
    part.add(
      lathe(
        [
          [0.47, 0.01],
          [0.47, 0.32],
          [0.51, 0.39],
          [0.55, 0.39],
          [0.64, 0.32],
          [0.69, 0.2],
          [0.67, 0.04],
          [0.58, -0.07],
          [0.47, -0.07],
          [0.47, 0.01],
        ],
        shell,
      ),
    )
    part.add(
      lathe(
        [
          [0.5, 0.365],
          [0.516, 0.392],
          [0.55, 0.394],
          [0.579, 0.372],
        ],
        edge,
      ),
    )
    part.add(
      lathe(
        [
          [0, -0.002],
          [0.474, -0.002],
          [0.474, -0.049],
          [0, -0.049],
        ],
        recess,
      ),
    )
    for (const angle of pins) {
      const hole = lathe(
        [
          [0.038, 0.006],
          [0.065, 0.009],
          [0.074, -0.006],
          [0.045, -0.012],
        ],
        edge,
      )
      hole.position.set(Math.cos(angle) * 0.25, Math.sin(angle) * 0.25, 0)
      part.add(hole)
    }
    for (const x of [-0.69, 0.69]) {
      for (const y of [-0.52, 0.52]) {
        const screw = lathe(
          [
            [0, 0.065],
            [0.09, 0.065],
            [0.112, 0.04],
            [0.115, 0.001],
          ],
          edge,
        )
        const slot = new Mesh(new BoxGeometry(0.132, 0.024, 0.011), recess)
        screw.position.set(x, y, -0.062)
        slot.position.set(x, y, 0.011)
        slot.rotation.z = x + y
        part.add(screw, slot)
      }
    }
    return part
  }

  function exit() {
    const part = new Group()
    part.add(
      lathe(
        [
          [0, -0.04],
          [0.48, -0.04],
          [0.51, 0.02],
          [0.51, 0.1],
          [0.44, 0.17],
          [0.33, 0.19],
          [0, 0.19],
        ],
        shell,
      ),
    )
    part.add(
      lathe(
        [
          [0, 0.1],
          [0.33, 0.1],
          [0.36, 0.21],
          [0.33, 0.36],
          [0.29, 0.49],
          [0.24, 0.63],
          [0.208, 0.72],
          [0, 0.72],
        ],
        rubber,
      ),
    )
    return part
  }

  function plug() {
    const part = new Group()
    part.add(
      lathe(
        [
          [0.365, 0.05],
          [0.414, 0.045],
          [0.444, 0.097],
          [0.449, 0.61],
          [0.502, 0.66],
          [0.547, 0.78],
          [0.547, 1.81],
          [0.52, 1.92],
          [0.474, 1.96],
          [0.38, 1.74],
          [0.365, 0.05],
        ],
        shell,
      ),
    )
    part.add(
      lathe(
        [
          [0.367, 0.044],
          [0.413, 0.04],
          [0.439, 0.067],
          [0.445, 0.113],
        ],
        edge,
      ),
    )
    part.add(
      lathe(
        [
          [0.53, 0.752],
          [0.553, 0.783],
          [0.555, 0.846],
          [0.547, 0.88],
        ],
        edge,
      ),
    )
    part.add(
      lathe(
        [
          [0.545, 1.77],
          [0.553, 1.81],
          [0.546, 1.868],
          [0.53, 1.909],
        ],
        edge,
      ),
    )
    part.add(
      lathe(
        [
          [0, 1.84],
          [0.48, 1.84],
          [0.49, 1.99],
          [0.42, 2.22],
          [0.31, 2.47],
          [0.218, 2.78],
          [0.19, plugLength],
          [0, plugLength],
        ],
        rubber,
      ),
    )
    for (let ring = 0; ring < 4; ring += 1) {
      const z = 2.21 + ring * 0.17
      const r = 0.435 - ring * 0.066
      part.add(
        lathe(
          [
            [r - 0.04, z - 0.063],
            [r + 0.01, z - 0.025],
            [r + 0.015, z + 0.036],
            [r - 0.07, z + 0.052],
          ],
          rubber,
        ),
      )
    }
    const latch = new Mesh(relief(0.23, 0.39, 0.06, 0.07, 0.025), edge)
    latch.position.set(0, 0.51, 1.23)
    latch.rotation.x = Math.PI / 2
    part.add(latch)
    for (const angle of pins) {
      const pin = lathe(
        [
          [0, 0.065],
          [0.016, 0.047],
          [0.033, 0.076],
          [0.035, 0.36],
          [0, 0.36],
        ],
        gold,
      )
      pin.position.set(Math.cos(angle) * 0.225, Math.sin(angle) * 0.225, 0)
      part.add(pin)
    }
    return part
  }

  return { socket, plug, exit, rubber }
}

function boardTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 96
  const brush = canvas.getContext('2d')
  if (brush) {
    brush.fillStyle = '#171719'
    brush.fillRect(0, 0, 96, 96)
    for (let y = -24; y < 120; y += 12) {
      for (let x = -24; x < 120; x += 12) {
        const odd = (Math.floor(y / 12) + Math.floor(x / 12)) % 2 === 0
        brush.fillStyle = odd ? '#202022' : '#1a1a1c'
        brush.fillRect(x, y, 12, 12)
        for (let line = 0; line < 6; line += 1) {
          brush.fillStyle = line % 2 === 0 ? '#ffffff09' : '#0000001c'
          if (odd) {
            brush.fillRect(x, y + line * 2, 12, 1)
          } else {
            brush.fillRect(x + line * 2, y, 1, 12)
          }
        }
      }
    }
  }
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.center.set(0.5, 0.5)
  texture.rotation = Math.PI * 0.25
  texture.repeat.set(0.14, 0.14)
  texture.anisotropy = 4
  return texture
}

function makeWordmark() {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 96
  const brush = canvas.getContext('2d')
  if (brush) {
    brush.font = 'italic 600 69px Arial, sans-serif'
    brush.fillStyle = '#b7b2aa'
    brush.fillText('Patchbay', 6, 69)
  }
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  const ink = new Mesh(
    new PlaneGeometry(31, 5.81),
    new MeshBasicMaterial({ map: texture, transparent: true, opacity: 0.76, depthWrite: false }),
  )
  ink.position.set(-37, 29.5, 0.23)
  return ink
}

function contactShadow(paths: SVGPathElement[]) {
  const canvas = document.createElement('canvas')
  canvas.width = 768
  canvas.height = 496
  const brush = canvas.getContext('2d')
  if (brush) {
    const scale = canvas.width / 111
    brush.translate(canvas.width / 2 - 49.5 * scale, canvas.height / 2 - 47.5 * scale)
    brush.scale(scale, scale)
    brush.lineCap = 'round'
    brush.lineJoin = 'round'
    brush.strokeStyle = '#000'
    brush.shadowColor = '#000d'
    brush.shadowBlur = 13
    brush.shadowOffsetX = 4
    brush.shadowOffsetY = 7
    brush.lineWidth = 4.65
    for (const path of paths) {
      brush.stroke(new Path2D(path.getAttribute('d') ?? ''))
    }
  }
  const texture = new CanvasTexture(canvas)
  const shadow = new Mesh(
    new PlaneGeometry(111, (111 * canvas.height) / canvas.width),
    new MeshBasicMaterial({ map: texture, transparent: true, opacity: 0.7, depthWrite: false }),
  )
  shadow.position.z = 0.205
  return shadow
}

const profile = [
  [-0.9, 0.18],
  [-0.975, 0.31],
  [-1, 0.49],
  [-1, 1.15],
  [-0.975, 1.35],
  [-0.93, 1.49],
  [-0.865, 1.57],
  [-0.71, 1.6],
  [0.71, 1.6],
  [0.865, 1.57],
  [0.93, 1.49],
  [0.975, 1.35],
  [1, 1.15],
  [1, 0.49],
  [0.975, 0.31],
  [0.9, 0.18],
] as const

function railCenter(path: SVGPathElement, s: number) {
  const p = path.getPointAtLength(s)
  return new Vector3(p.x - 49.5, 47.5 - p.y, 0)
}

function contourNormal(index: number) {
  const first = profile[Math.max(0, index - 1)] ?? profile[0]
  const last = profile[Math.min(profile.length - 1, index + 1)] ?? first
  const side = first[1] - last[1]
  const depth = (last[0] - first[0]) * 2.36
  const length = Math.hypot(side, depth) || 1
  return { side: side / length, depth: depth / length }
}

function railCap(along: number) {
  const positions: number[] = []
  const normals: number[] = []
  const distances: number[] = []
  const sides: number[] = []
  const uv: number[] = []
  const triangles: number[] = []
  for (let row = 0; row <= 18; row += 1) {
    const theta = (row / 18) * Math.PI * 0.5
    for (const [index, [side, z]] of profile.entries()) {
      positions.push(Math.sin(theta) * 2.36, Math.cos(theta) * side * 2.36, z)
      const normal = contourNormal(index)
      normals.push(
        Math.abs(normal.side) * Math.sin(theta),
        normal.side * Math.cos(theta),
        normal.depth,
      )
      distances.push(along)
      sides.push(side)
      uv.push((along + Math.sin(theta) * 2.36) * 0.031, (side + 1) * 0.5)
      const current = row * profile.length + index
      if (row && index) {
        triangles.push(
          current - profile.length - 1,
          current,
          current - profile.length,
          current - profile.length - 1,
          current - 1,
          current,
        )
      }
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  geometry.setAttribute('railAlong', new Float32BufferAttribute(distances, 1))
  geometry.setAttribute('railAcross', new Float32BufferAttribute(sides, 1))
  geometry.setIndex(triangles)
  return geometry
}

function tangentAngle(path: SVGPathElement, position: number, total: number) {
  const tangent = railCenter(path, Math.min(total, position + 0.3)).sub(
    railCenter(path, Math.max(0, position - 0.3)),
  )
  return Math.atan2(tangent.y, tangent.x)
}

function buildRail(path: SVGPathElement, rail: number) {
  const total = path.getTotalLength()
  const rows = Math.ceil(total * 1.6)
  const positions: number[] = []
  const normals: number[] = []
  const along: number[] = []
  const sides: number[] = []
  const uv: number[] = []
  const triangles: number[] = []

  for (let row = 0; row <= rows; row += 1) {
    const s = (row / rows) * total
    const location = railCenter(path, s)
    const tangent = railCenter(path, Math.min(total, s + 0.2))
      .sub(railCenter(path, Math.max(0, s - 0.2)))
      .normalize()
    for (const [index, [side, z]] of profile.entries()) {
      positions.push(location.x - tangent.y * side * 2.36, location.y + tangent.x * side * 2.36, z)
      const normal = contourNormal(index)
      normals.push(-tangent.y * normal.side, tangent.x * normal.side, normal.depth)
      along.push(s)
      sides.push(side)
      uv.push(s * 0.031, (side + 1) * 0.5)
      const point = row * profile.length + index
      if (row && index) {
        triangles.push(
          point - profile.length - 1,
          point,
          point - profile.length,
          point - profile.length - 1,
          point - 1,
          point,
        )
      }
    }
  }

  const mesh = new BufferGeometry()
  mesh.setAttribute('position', new Float32BufferAttribute(positions, 3))
  mesh.setAttribute('normal', new Float32BufferAttribute(normals, 3))
  mesh.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  mesh.setAttribute('railAlong', new Float32BufferAttribute(along, 1))
  mesh.setAttribute('railAcross', new Float32BufferAttribute(sides, 1))
  mesh.setIndex(triangles)

  const material = new MeshPhysicalMaterial({
    color: 0x514f4d,
    metalness: 1,
    roughness: 0.28,
    anisotropy: 0.14,
  })
  const packet = { value: -80 }
  const cursorPacket = { value: -80 }
  material.onBeforeCompile = (shader) => {
    shader.uniforms.packet = packet
    shader.uniforms.cursorPacket = cursorPacket
    shader.vertexShader =
      `attribute float railAlong; attribute float railAcross; varying vec2 vRail;\n${shader.vertexShader}`.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvRail = vec2(railAlong, railAcross);',
      )
    shader.fragmentShader =
      `uniform float packet; uniform float cursorPacket; varying vec2 vRail;\n${shader.fragmentShader}`
        .replace(
          '#include <roughnessmap_fragment>',
          '#include <roughnessmap_fragment>\nroughnessFactor += (fract(sin(floor(vRail.y * 530.0) * 12.273) * 427.312) - .5) * .045;',
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
      float d = vRail.x-packet;
      float warm = exp(-d*d*.083) + .26*exp(-(d+12.0)*(d+12.0)*.17);
      float mouseD = vRail.x-cursorPacket;
      float pulse = exp(-mouseD*mouseD*.071);
      float band = .23 + .77 * exp(-(vRail.y+.08)*(vRail.y+.08)*6.0);
      totalEmissiveRadiance += vec3(1.,.68,.37) * (warm*.60 + pulse*.78) * band;`,
        )
  }
  const start = new Mesh(railCap(0), material)
  const end = new Mesh(railCap(total), material)
  const startAt = railCenter(path, 0)
  start.position.copy(startAt)
  start.rotation.z = tangentAngle(path, 0, total) + Math.PI
  const body = new Mesh(mesh, material)
  const group = new Group()
  group.add(body, start, end)

  const tag = new Mesh(
    new PlaneGeometry(3.2, 3.2),
    new MeshBasicMaterial({
      transparent: true,
      depthWrite: false,
      opacity: 0,
      color: 0xfff3e4,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
  )
  group.add(tag)

  return {
    group,
    tag,
    total,
    packet,
    cursorPacket,
    rail,
    at(s: number) {
      return railCenter(path, s)
    },
    drawLength(length: number) {
      const count = Math.min(rows, Math.round((length / total) * rows))
      const position = (count / rows) * total
      end.position.copy(railCenter(path, position))
      end.rotation.z = tangentAngle(path, position, total)
      mesh.setDrawRange(0, count * (profile.length - 1) * 6)
    },
  }
}

export function buildHardware(paths: SVGPathElement[]) {
  const model = new Group()
  const chassis = new Group()
  const sides = new MeshStandardMaterial({ color: 0x464342, metalness: 0.95, roughness: 0.34 })
  const edge = new MeshStandardMaterial({ color: 0xa39e96, metalness: 1, roughness: 0.25 })
  const carbon = new MeshPhysicalMaterial({
    map: boardTexture(),
    color: 0xc8c2b9,
    roughness: 0.47,
    metalness: 0.24,
    clearcoat: 0.28,
    clearcoatRoughness: 0.38,
  })
  const enclosure = new Mesh(relief(111, 71, 9.4, 8.6, 0.72), sides)
  enclosure.position.z = -10.6
  const chamfer = new Mesh(relief(111.15, 71.15, 0.26, 8.7, 0.33), edge)
  chamfer.position.z = -0.96
  const lid = new Mesh(relief(110.9, 70.9, 0.25, 8.65, 0.21), carbon)
  lid.position.z = -0.27
  chassis.add(enclosure, chamfer, lid, contactShadow(paths), makeWordmark())
  const connectors = buildConnectors()
  const anchor = new Group()
  for (const [index, x] of [-29.5, -20.5, -11.5].entries()) {
    const outlet = connectors.socket()
    outlet.position.set(x, -35.55, -5.95)
    outlet.rotation.x = Math.PI / 2
    outlet.scale.setScalar(4.1)
    const plug = connectors.plug()
    plug.position.z = -0.04
    outlet.add(plug)
    chassis.add(outlet)
    if (index === 1) {
      anchor.position.copy(noseAxis).multiplyScalar(plugLength - 0.1)
      outlet.add(anchor)
    } else {
      const direction = index === 0 ? -1 : 1
      const points = [
        new Vector3(0, 0, plugLength - 0.05),
        new Vector3(direction * 0.24, -0.22, 4.1),
        new Vector3(direction * 1.1, -0.66, 5.7),
        new Vector3(direction * 2.85, -1.02, 6.9),
      ]
      const tube = new Mesh(
        new TubeGeometry(new CatmullRomCurve3(points), 28, 0.17, 10),
        connectors.rubber,
      )
      outlet.add(tube)
    }
  }

  const rails = paths.map(buildRail)
  model.add(chassis, ...rails.map((rail) => rail.group))
  return { model, chassis, rails, anchor, connectors }
}

export function makeSignalTexture(
  image: HTMLImageElement,
  ink: 'dark' | 'light' | 'color' | 'alpha',
) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 96
  const brush = canvas.getContext('2d')
  if (!brush) {
    return null
  }

  const size = 76
  brush.drawImage(image, 10, 10, size, size)
  const pixels = brush.getImageData(0, 0, 96, 96)
  for (let i = 0; i < pixels.data.length; i += 4) {
    const r = pixels.data[i] ?? 0
    const g = pixels.data[i + 1] ?? 0
    const b = pixels.data[i + 2] ?? 0
    const alpha = pixels.data[i + 3] ?? 0
    const luma = (r + g + b) / 3
    const mask =
      ink === 'dark'
        ? (190 - luma) / 125
        : ink === 'light'
          ? (luma - 65) / 125
          : ink === 'color'
            ? (g - b - 15) / 55
            : 1
    pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = 255
    pixels.data[i + 3] = alpha * Math.min(1, Math.max(0, mask))
  }
  brush.putImageData(pixels, 0, 0)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  return texture
}

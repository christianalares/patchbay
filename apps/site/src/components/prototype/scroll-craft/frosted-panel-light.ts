import {
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  WebGLRenderer,
} from 'three'

const vertexShader = `
  varying vec2 uvOnGlass;
  void main() {
    uvOnGlass = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`

const fragmentShader = `
  precision highp float;
  varying vec2 uvOnGlass;
  uniform vec2 size;
  uniform float power;
  uniform float strike;
  uniform float inlet;
  uniform float reedDepth;
  uniform vec3 lampTint;
  uniform vec3 glintTint;

  float grain(vec2 cell) {
    return fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453) - .5;
  }

  float spill(vec2 point, vec2 source, vec2 spread) {
    vec2 gap = (point - source) / spread;
    return exp(-dot(gap, gap));
  }

  void main() {
    vec2 uv = vec2(uvOnGlass.x, 1.0 - uvOnGlass.y);
    vec2 p = uv * size;
    vec2 edge = min(p, size - p);

    // Each vertical flute bends the view of the lamp and catches a narrow reflection.
    float pitch = clamp(size.x / 47.0, 7.5, 15.0);
    float flute = fract((p.x + .26 * sin(uv.y * 3.14159)) / pitch) - .5;
    float slope = flute * 1.86;
    float thickness = sqrt(1.0 - slope * slope);
    vec2 samplePoint = p + reedDepth * vec2(slope * (17.0 + uv.y * 19.0), (1.0 - thickness) * 5.0);
    vec2 source = vec2(inlet * size.x, -.04 * size.y);
    float lamp = spill(samplePoint, source, size * vec2(.58, .69));
    float bounce = spill(samplePoint, vec2(size.x * .22, size.y * .83), size * vec2(.75, .6));
    float hot = spill(samplePoint, source, size * vec2(.39, .45));
    float exposure = power * (.22 + lamp * .48 + bounce * .28) + strike * hot * .12;
    float seam = smoothstep(.34, .5, abs(flute));
    float refraction = 1.0 - reedDepth * ((1.0 - thickness) * .15 + seam * .17);
    float reflectionAngle = clamp((inlet - uv.x) * .52 + uv.y * .24 - .22, -.57, .54);
    float ridge = (slope - reflectionAngle) / .16;
    float highlight = reedDepth * exp(-ridge * ridge) * (.009 + exposure * (.043 + lamp * .066));

    float inside = smoothstep(0.5, 6.0, min(edge.x, edge.y));
    float groundEdge = exp(-abs(min(edge.x, edge.y) - 5.2) / 2.6);
    float edgeLight = groundEdge * (.016 + (lamp * .07 + bounce * .031) * power);
    float frost = grain(floor(p * 1.25)) * .016;

    vec3 graphite = vec3(.034, .038, .045) * (1.0 - reedDepth * .19 * (1.0 - thickness));
    vec3 glass = graphite + lampTint * exposure * refraction;
    glass += glintTint * (highlight + edgeLight + frost * (.23 + exposure));
    glass *= .49 + inside * .51;
    gl_FragColor = vec4(glass, 1.0);
  }
`

export type PanelFinish = { warm: boolean; satin: boolean }

export function createFrostedPanelLight({ warm, satin }: PanelFinish) {
  let renderer: WebGLRenderer
  try {
    renderer = new WebGLRenderer({ antialias: false, powerPreference: 'low-power' })
  } catch {
    return
  }

  const size = new Vector2()
  const uniforms = {
    size: { value: size },
    power: { value: 0 },
    strike: { value: 0 },
    inlet: { value: 0 },
    reedDepth: { value: satin ? 0 : 0.34 },
    lampTint: { value: warm ? [0.46, 0.4, 0.32] : [0.31, 0.4, 0.54] },
    glintTint: { value: warm ? [0.97, 0.88, 0.72] : [0.74, 0.84, 0.97] },
  }
  const material = new ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  })
  const geometry = new PlaneGeometry(2, 2)
  const pane = new Mesh(geometry, material)
  pane.frustumCulled = false
  const scene = new Scene()
  scene.add(pane)
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 4)
  camera.position.z = 1
  renderer.compile(scene, camera)
  let ratio = 0

  return {
    mount(backlight: HTMLElement) {
      const canvas = document.createElement('canvas')
      const brush = canvas.getContext('2d', { alpha: false })
      if (!brush) {
        return
      }

      let lastInlet = -1
      let lastPower = -1
      let lastStrike = -1
      return {
        draw(inlet: number, power: number, strike: number) {
          const width = backlight.clientWidth
          const height = backlight.clientHeight
          if (!width || !height) {
            return
          }

          const nextRatio = Math.min(window.devicePixelRatio || 1, 1.2)
          const pixelWidth = Math.floor(width * nextRatio)
          const pixelHeight = Math.floor(height * nextRatio)
          const resized = canvas.width !== pixelWidth || canvas.height !== pixelHeight
          if (!resized && inlet === lastInlet && power === lastPower && strike === lastStrike) {
            return
          }

          if (ratio !== nextRatio || size.x !== width || size.y !== height) {
            ratio = nextRatio
            size.set(width, height)
            renderer.setPixelRatio(ratio)
            renderer.setSize(width, height, false)
          }
          if (resized) {
            canvas.width = pixelWidth
            canvas.height = pixelHeight
          }

          uniforms.inlet.value = inlet
          uniforms.power.value = power
          uniforms.strike.value = strike
          renderer.render(scene, camera)
          // Each pane keeps its last frame while the shared renderer lights another box.
          brush.drawImage(renderer.domElement, 0, 0)
          if (canvas.parentElement !== backlight) {
            backlight.append(canvas)
          }
          lastInlet = inlet
          lastPower = power
          lastStrike = strike
        },
        dispose() {
          canvas.remove()
        },
      }
    },
    dispose() {
      geometry.dispose()
      material.dispose()
      renderer.dispose()
    },
  }
}

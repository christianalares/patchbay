const vertexComponents = 6

const studioLight = `
vec2 lightPosition(vec2 viewport, vec3 pointer) {
  return mix(viewport * vec2(.23, .19), pointer.xy, pointer.z * .82);
}

float profile(float x) {
  return exp(-x * x);
}
`

export function signalAt(time: number, lane: number, length: number) {
  const active = time - 0.08 - lane * 0.16
  const head = (active % (3.4 + lane * 0.29)) * 82 - 9
  return active > 0 && head < length + 20 ? head : undefined
}

const vertexSource = `
precision highp float;

attribute vec4 aPath;
attribute vec2 aRibbon;

uniform vec2 uViewport;
uniform vec3 uCamera;
uniform vec2 uShape;
uniform vec3 uPointer;
uniform vec3 uRail;
uniform float uMode;
uniform vec4 uSeat;
uniform float uSeatProgress;

varying vec3 vTrack;
varying vec2 vNormal;

${studioLight}

void main() {
  if (uMode > 1.5) {
    gl_Position = vec4(aPath.xy, 0.0, 1.0);
    return;
  }

  float s = aRibbon.x;
  float side = aRibbon.y;
  float macro = uShape.x;
  float width = uShape.y;
  float radius = width * .50;
  float distanceToEnd = min(s, uRail.x - s);
  float cap = clamp(1.0 + distanceToEnd / radius, 0.0, 1.0);
  float roundness = sqrt(cap * (2.0 - cap));

  float spread = uMode > .5 ? 1.18 : 1.0;
  vec2 world = aPath.xy + aPath.zw * side * radius * roundness * spread;
  float depth = width * .23 * sqrt(max(0.0, 1.0 - side * side)) * roundness;
  vec2 camera = world - uCamera.xy;
  float yaw = -.28 * macro;
  float pitchedZ = depth + camera.x * yaw + camera.y * .04 * macro;
  float perspective = 1.0 / max(.7, 1.0 - pitchedZ * uCamera.z / uViewport.y * .43);
  vec2 screen = vec2(camera.x + depth * yaw, camera.y - depth * .12 * macro)
    * uCamera.z * perspective + uViewport * .5;

  if (uSeatProgress > 0.0) {
    // Project the mark onto the top plane of the photographed chassis.
    float t = (77.0 - world.y) / 59.0;
    float w = 1.0 + .081 * t;
    float x = 467.0 + (world.x - 20.0) * 11.5 + 70.625 * t;
    x -= max(0.0, world.x - 57.0) * 1.67;
    vec2 photo = vec2(x, 558.0 - 470.439 * t) / w;
    screen = mix(screen, uSeat.xy + photo * uSeat.zw, uSeatProgress);
  }

  if (uMode > .5) {
    vec2 ray = (screen - lightPosition(uViewport, uPointer)) / min(uViewport.x, uViewport.y);
    screen += ray * min(46.0, uCamera.z * 2.26);
  }

  vTrack = vec3(side, distanceToEnd / radius, s);
  vNormal = aPath.zw;
  gl_Position = vec4(screen / uViewport * vec2(2.0, -2.0) + vec2(-1.0, 1.0), 0.0, 1.0);
}
`

const fragmentSource = `
precision highp float;

uniform vec2 uViewport;
uniform vec3 uPointer;
uniform sampler2D uAperture;
uniform float uReveal;
uniform vec3 uRail;
uniform float uResolution;
uniform float uMode;

varying vec3 vTrack;
varying vec2 vNormal;

${studioLight}

void main() {
  vec2 pixel = gl_FragCoord.xy / uResolution;
  pixel.y = uViewport.y - pixel.y;
  float shortSide = min(uViewport.x, uViewport.y);
  vec2 lamp = lightPosition(uViewport, uPointer);
  vec2 uv = pixel / uViewport;
  float opening = uReveal > 0.0 ? texture2D(uAperture, uv).a : 0.0;
  float cover = (1.0 - opening) * (1.0 - smoothstep(.89, .996, uReveal));

  if (uMode > 1.5) {
    vec2 beam = (pixel - lamp) / shortSide;
    float ambient = exp(-dot(beam, beam) * 1.13);
    vec3 plate = vec3(.022, .023, .026) + vec3(.071, .074, .080) * ambient;
    if (uReveal > 0.0 && cover > 0.01) {
      vec2 rimStep = vec2(3.0) / uViewport;
      float inside = max(
        max(texture2D(uAperture, uv + vec2(rimStep.x, 0.0)).a,
            texture2D(uAperture, uv - vec2(rimStep.x, 0.0)).a),
        max(texture2D(uAperture, uv + vec2(0.0, rimStep.y)).a,
            texture2D(uAperture, uv - vec2(0.0, rimStep.y)).a)
      );
      plate += vec3(.26, .27, .29) * max(0.0, inside - opening) * (1.0 - uReveal * .7);
    }

    gl_FragColor = vec4(plate * cover, cover);
    return;
  }

  float side = vTrack.x;
  float cap = smoothstep(-1.0, -.38, vTrack.y);
  if (uMode > .5) {
    float shade = (1.0 - smoothstep(.24, 1.0, abs(side))) * cap * cover * .58;
    gl_FragColor = vec4(vec3(.006, .007, .009) * shade, shade);
    return;
  }

  // A soft key light and a narrow strip light reflected by the face and bevel.
  float face = 1.0 - smoothstep(.90, 1.0, abs(side));
  float bevel = smoothstep(.56, .99, abs(side));
  float slope = side * .17 + sign(side) * bevel * .94;
  vec3 normal = normalize(vec3(vNormal * slope, 1.0 - bevel * .40));
  vec2 lightDelta = (lamp - pixel) / shortSide;
  vec3 lightDir = normalize(vec3(lightDelta, .84));
  float diffuse = max(0.0, dot(normal, lightDir));
  float falloff = 1.0 / (1.0 + dot(lightDelta, lightDelta) * 1.46);

  vec3 reflected = reflect(vec3(0.0, 0.0, -1.0), normal);
  vec2 reflectedPlane = reflected.xy / max(.26, reflected.z);
  vec2 fromStrip = reflectedPlane - lightDelta * 1.24;
  float crossStrip = dot(fromStrip, vec2(.87, -.49));
  float alongStrip = dot(fromStrip, vec2(.49, .87));
  float strip = profile(crossStrip / .121) * profile(alongStrip / 1.03);
  float specular = profile(crossStrip / .043) * profile(alongStrip / .72);
  float rim = profile((abs(side) - .82) / .075) * (.21 + .79 * diffuse);
  float facingKey = max(0.0, dot(vNormal * sign(side), vec2(-.73, -.68)));
  float edgeLight = profile((abs(side) - .885) / .062) * (.16 + .84 * facingKey);
  vec3 carbon = vec3(.018, .019, .023) + vec3(.086, .091, .102) * diffuse * falloff;
  carbon *= 1.0 - bevel * .35;
  carbon += vec3(.141, .155, .182) * strip * (.74 + falloff * .26);
  carbon += vec3(.37, .393, .431) * specular * (.66 + bevel * .34);
  carbon += vec3(.24, .26, .29) * rim * (.37 + strip * .63);
  carbon += vec3(.49, .52, .57) * rim * specular * .70;
  carbon += vec3(.37, .39, .43) * edgeLight;

  // Ambient traffic and a separate warm packet for a cursor crossing.
  float s = vTrack.z;
  float along = s - uRail.y;
  float pulse = profile(along / mix(4.4, 1.53, smoothstep(-.8, .8, along)));
  float echo = profile((along + 9.0) / 2.3) * .32;
  float centerLine = side + .085;
  float channel = profile(centerLine / .127);
  float line = profile(centerLine / .044);
  float signal = max(pulse, echo);
  float triggered = s - uRail.z;
  float packet = profile(triggered / mix(3.12, 1.1, smoothstep(-.75, .65, triggered)));
  carbon += vec3(.039, .048, .058) * channel;
  carbon += vec3(.47, .54, .63) * signal * channel + vec3(.67, .74, .82) * signal * line;
  vec3 pointerTint = vec3(.73, .42, .16);
  vec3 pointerHead = vec3(1.0, .86, .65);
  carbon += pointerTint * packet * channel;
  carbon = mix(carbon, pointerHead, packet * line);
  float coverage = face * cap * cover;
  gl_FragColor = vec4(min(vec3(1.0), carbon) * coverage, coverage);
}
`

function compile(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type)
  if (!shader) {
    return null
  }

  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader)
    return null
  }

  return shader
}

function buildRibbon(path: SVGPathElement) {
  const total = path.getTotalLength()
  const cap = 4
  const totalWithCaps = total + 2 * cap
  const segments = Math.ceil(totalWithCaps / 0.46)
  const columns = 14
  const vertices = new Float32Array((segments + 1) * (columns + 1) * vertexComponents)
  const indices = new Uint16Array(segments * columns * 6)
  const hitSegments = Math.ceil(total / 1.1)
  const centerline = Array.from({ length: hitSegments + 1 }, (_, index) => {
    const s = (index / hitSegments) * total
    const { x, y } = path.getPointAtLength(s)
    return { x, y, s }
  })
  let vertex = 0
  let index = 0

  for (let row = 0; row <= segments; row++) {
    const distance = (row / segments) * totalWithCaps - cap
    const length = Math.max(0, Math.min(total, distance))
    const center = path.getPointAtLength(length)
    const before = path.getPointAtLength(Math.max(0, length - 0.35))
    const after = path.getPointAtLength(Math.min(total, length + 0.35))
    const dx = after.x - before.x
    const dy = after.y - before.y
    const tangent = Math.hypot(dx, dy) || 1
    const tx = dx / tangent
    const ty = dy / tangent
    const extension = distance - length
    const x = center.x + tx * extension
    const y = center.y + ty * extension

    for (let column = 0; column <= columns; column++) {
      vertices.set([x, y, -ty, tx, distance, (column / columns) * 2 - 1], vertex)
      vertex += vertexComponents

      if (row < segments && column < columns) {
        const a = row * (columns + 1) + column
        const b = a + columns + 1
        indices.set([a, b, a + 1, a + 1, b, b + 1], index)
        index += 6
      }
    }
  }

  return { vertices, indices, centerline, rowLength: columns * 6, segments, totalWithCaps, cap }
}

interface VeilFrame {
  macro: number
  scale: number
  centerX: number
  centerY: number
  weight: number
  lengths: number[]
  signals: (number | undefined)[]
  pointer: readonly [number, number, number]
  reveal?: number
  pulses?: (number | undefined)[]
  seat?: { photo: readonly [number, number, number, number]; progress: number }
}

function projectCenter(x: number, y: number, frame: VeilFrame, width: number, height: number) {
  const yaw = -0.28 * frame.macro
  const cameraX = x - frame.centerX
  const cameraY = y - frame.centerY
  const depth = frame.weight * 0.23
  const pitchedZ = depth + cameraX * yaw + cameraY * 0.04 * frame.macro
  const perspective = 1 / Math.max(0.7, 1 - (pitchedZ * frame.scale * 0.43) / height)
  const zoom = frame.scale * perspective
  return {
    x: (cameraX + depth * yaw) * zoom + width / 2,
    y: (cameraY - depth * 0.12 * frame.macro) * zoom + height / 2,
    radius: frame.weight * zoom * 0.47,
  }
}

export function createLogoVeil(canvas: HTMLCanvasElement, paths: SVGPathElement[]) {
  const context = canvas.getContext('webgl', { alpha: true, antialias: false, depth: false })
  const maskCanvas = canvas.ownerDocument.createElement('canvas')
  const brush = maskCanvas.getContext('2d')
  if (!context || !brush) {
    return null
  }

  const gl = context
  const mask = brush
  const vertex = compile(gl, gl.VERTEX_SHADER, vertexSource)
  const fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentSource)
  const program = gl.createProgram()
  if (!vertex || !fragment || !program) {
    gl.deleteShader(vertex)
    gl.deleteShader(fragment)
    gl.deleteProgram(program)
    return null
  }

  gl.attachShader(program, vertex)
  gl.attachShader(program, fragment)
  gl.linkProgram(program)
  gl.deleteShader(vertex)
  gl.deleteShader(fragment)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program)
    return null
  }

  const ribbons = paths.map((path) => {
    const { vertices, indices, ...layout } = buildRibbon(path)
    const mesh = gl.createBuffer()
    const elements = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh)
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, elements)
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW)
    return { mesh, elements, ...layout }
  })
  const pathAttribute = gl.getAttribLocation(program, 'aPath')
  const ribbonAttribute = gl.getAttribLocation(program, 'aRibbon')
  const viewportUniform = gl.getUniformLocation(program, 'uViewport')
  const resolutionUniform = gl.getUniformLocation(program, 'uResolution')
  const cameraUniform = gl.getUniformLocation(program, 'uCamera')
  const shapeUniform = gl.getUniformLocation(program, 'uShape')
  const pointerUniform = gl.getUniformLocation(program, 'uPointer')
  const railUniform = gl.getUniformLocation(program, 'uRail')
  const apertureUniform = gl.getUniformLocation(program, 'uAperture')
  const revealUniform = gl.getUniformLocation(program, 'uReveal')
  const modeUniform = gl.getUniformLocation(program, 'uMode')
  const seatUniform = gl.getUniformLocation(program, 'uSeat')
  const seatProgressUniform = gl.getUniformLocation(program, 'uSeatProgress')
  // biome-ignore lint/correctness/useHookAtTopLevel: This is a WebGL context method.
  gl.useProgram(program)
  gl.enableVertexAttribArray(pathAttribute)
  gl.enableVertexAttribArray(ribbonAttribute)
  gl.enable(gl.BLEND)
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  gl.clearColor(0, 0, 0, 0)
  const plate = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, plate)
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 0, 0, 0, 0, 1, -1, 0, 0, 0, 0, -1, 1, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0]),
    gl.STATIC_DRAW,
  )

  const aperture = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, aperture)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
  gl.uniform1i(apertureUniform, 0)

  let width = 0
  let height = 0
  let maskVersion = ''
  let lastFrame: VeilFrame | undefined

  function bindGeometry(buffer: WebGLBuffer | null) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.vertexAttribPointer(pathAttribute, 4, gl.FLOAT, false, vertexComponents * 4, 0)
    gl.vertexAttribPointer(ribbonAttribute, 2, gl.FLOAT, false, vertexComponents * 4, 16)
  }

  function paintAperture(frame: VeilFrame, progress: number) {
    const version = [
      progress,
      frame.scale,
      frame.centerX,
      frame.centerY,
      frame.macro,
      frame.weight,
      ...frame.lengths,
    ].join()
    if (version === maskVersion) {
      return
    }

    maskVersion = version
    mask.clearRect(0, 0, width, height)
    mask.lineCap = 'round'
    mask.lineJoin = 'round'
    mask.strokeStyle = '#fff'

    // Cut along the projected rail itself, including its current reveal length.
    for (const [lane, path] of paths.entries()) {
      const drawn = frame.lengths[lane] ?? 0
      const delay = 0.03 + (2 - lane) * 0.022
      const growth = Math.max(0, (progress - delay) / (1 - delay))
      if (growth === 0 || drawn <= 0) {
        continue
      }

      const focus = drawn * (0.7 + lane * 0.032)
      const reach = drawn * Math.min(1, 0.035 + growth * 3.2)
      const start = Math.max(0, focus - reach)
      const end = Math.min(drawn, focus + reach)
      const radius = Math.hypot(width * 0.44, height * 0.65) * growth ** 2.1
      const first = path.getPointAtLength(start)
      const origin = projectCenter(first.x, first.y, frame, width, height)
      mask.lineWidth = Math.max(1, radius * 2)
      mask.beginPath()
      mask.moveTo(origin.x, origin.y)
      for (const point of ribbons[lane]?.centerline ?? []) {
        if (point.s > start && point.s < end) {
          const pixel = projectCenter(point.x, point.y, frame, width, height)
          mask.lineTo(pixel.x, pixel.y)
        }
      }
      const last = path.getPointAtLength(end)
      const finish = projectCenter(last.x, last.y, frame, width, height)
      mask.lineTo(finish.x, finish.y)
      mask.stroke()
    }

    gl.bindTexture(gl.TEXTURE_2D, aperture)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, maskCanvas)
  }

  function drawRails(frame: VeilFrame, mode: 0 | 1) {
    gl.uniform1f(modeUniform, mode)
    for (const [lane, ribbon] of ribbons.entries()) {
      const length = frame.lengths[lane] ?? 0
      gl.uniform3f(railUniform, length, frame.signals[lane] ?? -1000, frame.pulses?.[lane] ?? -1000)
      const rows = Math.min(
        ribbon.segments,
        Math.ceil(((length + ribbon.cap * 2) / ribbon.totalWithCaps) * ribbon.segments),
      )

      bindGeometry(ribbon.mesh)
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ribbon.elements)
      gl.drawElements(gl.TRIANGLES, rows * ribbon.rowLength, gl.UNSIGNED_SHORT, 0)
    }
  }

  return {
    resize(nextWidth: number, nextHeight: number) {
      width = nextWidth
      height = nextHeight
      const ratio = Math.min(window.devicePixelRatio || 1, 1.5)
      canvas.width = Math.max(1, Math.round(width * ratio))
      canvas.height = Math.max(1, Math.round(height * ratio))
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.uniform2f(viewportUniform, width, height)
      gl.uniform1f(resolutionUniform, ratio)
      const maskRatio = Math.min(1, 640 / Math.max(width, height))
      maskCanvas.width = Math.max(1, Math.round(width * maskRatio))
      maskCanvas.height = Math.max(1, Math.round(height * maskRatio))
      mask.setTransform(maskCanvas.width / width, 0, 0, maskCanvas.height / height, 0, 0)
      maskVersion = ''
      gl.bindTexture(gl.TEXTURE_2D, aperture)
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        maskCanvas.width,
        maskCanvas.height,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        null,
      )
    },
    draw(frame: VeilFrame) {
      lastFrame = frame
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.uniform3f(cameraUniform, frame.centerX, frame.centerY, frame.scale)
      gl.uniform2f(shapeUniform, frame.macro, frame.weight)
      gl.uniform3f(pointerUniform, ...frame.pointer)
      gl.uniform1f(seatProgressUniform, frame.seat?.progress ?? 0)
      if (frame.seat) {
        gl.uniform4f(seatUniform, ...frame.seat.photo)
      }

      gl.uniform1f(revealUniform, frame.reveal ?? 0)

      if (frame.reveal !== undefined) {
        if (frame.reveal > 0) {
          paintAperture(frame, frame.reveal)
        }
        gl.uniform1f(modeUniform, 2)
        bindGeometry(plate)
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      }

      drawRails(frame, 1)
      drawRails(frame, 0)
    },
    hitTest(x: number, y: number) {
      const frame = lastFrame
      if (!frame || x < 0 || x > width || y < 0 || y > height || height === 0) {
        return
      }

      let nearest = Infinity
      let hit: number | undefined
      for (const [lane, ribbon] of ribbons.entries()) {
        const drawn = frame.lengths[lane] ?? 0
        let previous: ReturnType<typeof projectCenter> | undefined
        for (const [index, point] of ribbon.centerline.entries()) {
          const prior = ribbon.centerline[index - 1]
          const fraction = prior ? Math.min(1, (drawn - prior.s) / (point.s - prior.s)) : 1
          const px = prior ? prior.x + (point.x - prior.x) * fraction : point.x
          const py = prior ? prior.y + (point.y - prior.y) * fraction : point.y
          const current = projectCenter(px, py, frame, width, height)
          if (previous) {
            const dx = current.x - previous.x
            const dy = current.y - previous.y
            const along =
              ((x - previous.x) * dx + (y - previous.y) * dy) / Math.max(0.001, dx * dx + dy * dy)
            const t = Math.min(1, Math.max(0, along))
            const distance = Math.hypot(x - previous.x - dx * t, y - previous.y - dy * t)
            if (distance < current.radius && distance < nearest) {
              nearest = distance
              hit = lane
            }
          }
          if (point.s >= drawn) {
            break
          }
          previous = current
        }
      }
      return hit
    },
    packetPosition(lane: number, distance: number) {
      const path = paths[lane]
      if (!lastFrame || !path || height === 0) {
        return
      }

      const { x, y } = path.getPointAtLength(distance)
      return projectCenter(x, y, lastFrame, width, height)
    },
    destroy() {
      for (const { mesh, elements } of ribbons) {
        gl.deleteBuffer(mesh)
        gl.deleteBuffer(elements)
      }
      gl.deleteTexture(aperture)
      gl.deleteBuffer(plate)
      gl.deleteProgram(program)
    },
  }
}

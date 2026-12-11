import {
  BufferGeometry,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  PlaneGeometry,
  Texture,
  Vector3,
  Vector4,
} from 'three'
import { joinStart, photoHeight, photoWidth } from './photographed-lead'
import { studioGradeGLSL } from './studio-color'

const worldUp = new Vector3(0, 0, 1)
const ringCount = 77
const sides = 18

export function makeRackOccluder() {
  const front = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ colorWrite: false }))
  front.renderOrder = -12
  return front
}

export function makeWire(photo?: HTMLImageElement) {
  const geometry = new BufferGeometry()
  const positions = new Float32BufferAttribute(new Float32Array(ringCount * sides * 3), 3)
  const normals = new Float32BufferAttribute(new Float32Array(ringCount * sides * 3), 3)
  const distance = new Float32BufferAttribute(new Float32Array(ringCount * sides), 1)
  const angles = new Float32BufferAttribute(new Float32Array(ringCount * sides), 1)
  const photoOffset = new Float32BufferAttribute(new Float32Array(ringCount * sides), 1)
  const indices: number[] = []
  const radial = Array.from({ length: sides }, (_, side) => {
    const angle = (side / sides) * Math.PI * 2
    return { x: Math.cos(angle), y: Math.sin(angle), angle }
  })

  for (let ring = 0; ring < ringCount; ring += 1) {
    for (let side = 0; side < sides; side += 1) {
      const current = ring * sides + side
      angles.setX(current, radial[side]?.angle ?? 0)
      if (ring < ringCount - 1) {
        const nextSide = ring * sides + ((side + 1) % sides)
        indices.push(
          current,
          current + sides,
          nextSide,
          nextSide,
          current + sides,
          nextSide + sides,
        )
      }
    }
  }

  geometry.setIndex(indices)
  geometry.setAttribute('position', positions.setUsage(DynamicDrawUsage))
  geometry.setAttribute('normal', normals.setUsage(DynamicDrawUsage))
  geometry.setAttribute('leadDistance', distance.setUsage(DynamicDrawUsage))
  geometry.setAttribute('leadAngle', angles)
  if (photo) {
    geometry.setAttribute('leadPhotoOffset', photoOffset.setUsage(DynamicDrawUsage))
  }

  const opacity = { value: 1 }
  const signal = { value: -100 }
  const signalGain = { value: 0 }
  const photoTexture = photo ? new Texture(photo) : null
  const photoRect = { value: new Vector4() }
  const photoReady = { value: 0 }
  const material = new MeshPhysicalMaterial({
    color: 0x242427,
    roughness: 0.58,
    metalness: 0.06,
    specularIntensity: 0.92,
    clearcoat: 0.055,
    clearcoatRoughness: 0.66,
    transparent: Boolean(photo),
  })
  material.onBeforeCompile = (shader) => {
    shader.uniforms.leadOpacity = opacity
    shader.uniforms.leadSignal = signal
    shader.uniforms.leadSignalGain = signalGain
    shader.vertexShader =
      `attribute float leadDistance; attribute float leadAngle; varying vec2 leadSurface;\n${shader.vertexShader}`.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nleadSurface = vec2(leadDistance, leadAngle);',
      )
    shader.fragmentShader =
      `uniform float leadOpacity; uniform float leadSignal; uniform float leadSignalGain; varying vec2 leadSurface;\n${shader.fragmentShader}`
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
      vec2 grainScale = floor(leadSurface * vec2(2.4, 17.0));
      float tooth = fract(sin(dot(grainScale, vec2(19.912, 59.247))) * 41787.421);
      diffuseColor.rgb *= mix(.91, 1.05, tooth);
      diffuseColor.a *= leadOpacity;`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
        float bounce = pow(max(0.0, dot(normal, normalize(vec3(-.57, .17, .81)))), 6.0);
        float distanceFromSignal = leadSurface.x - leadSignal;
        float pulseWidth = mix(16.0, 5.5, smoothstep(-1.0, 4.0, distanceFromSignal));
        float current = distanceFromSignal / pulseWidth;
        float spark = exp(-current * current) * leadSignalGain;
        float facing = pow(max(0.0, dot(normal, normalize(vec3(-.25, .02, .97)))), 8.0);
        totalEmissiveRadiance += vec3(.0165, .017, .0175) * bounce;
        totalEmissiveRadiance += vec3(.24, .52, 1.0) * spark * (.06 + .72 * facing);`,
        )
    if (photo) {
      shader.uniforms.leadPhoto = { value: photoTexture }
      shader.uniforms.leadPhotoRect = photoRect
      shader.uniforms.leadPhotoReady = photoReady
      shader.vertexShader = `uniform vec4 leadPhotoRect; attribute float leadPhotoOffset;
        varying vec3 vLeadPhoto;
        ${shader.vertexShader}`.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vLeadPhoto = vec3(
          (position.x - leadPhotoRect.x) / leadPhotoRect.z,
          (leadPhotoRect.y - position.y) / leadPhotoRect.w,
          leadPhotoOffset * ${photoWidth}.0 / leadPhotoRect.z
        );`,
      )
      shader.fragmentShader =
        `uniform sampler2D leadPhoto; uniform float leadPhotoReady; varying vec3 vLeadPhoto;
        ${studioGradeGLSL}
        float centerLead(float row) {
          float offset = row - 900.0;
          return 576.5 + offset * .116 + offset * offset * .00175;
        }
        ${shader.fragmentShader}`
          .replace(
            'diffuseColor.a *= leadOpacity;',
            `diffuseColor.a *= leadOpacity * smoothstep(${joinStart}.0, 930.0, vLeadPhoto.y * ${photoHeight}.0);`,
          )
          .replace(
            '#include <colorspace_fragment>',
            `#include <colorspace_fragment>
        if (leadPhotoReady > .5) {
          float photoY = vLeadPhoto.y * ${photoHeight}.0;
          float row = min(photoY, 981.0);
          vec2 inFrame = vec2(vLeadPhoto.x, min(vLeadPhoto.y, .993));
          vec2 profile = vec2((centerLead(row) + vLeadPhoto.z) / ${photoWidth}.0, row / ${photoHeight}.0);
          vec2 reference = mix(inFrame, profile, smoothstep(967.0, 1002.0, photoY));
          vec3 fromPlate = coolMetal(texture2D(leadPhoto, vec2(reference.x, 1.0 - reference.y)).rgb);
          float matched = (1.0 - smoothstep(968.0, 1130.0, photoY)) * (1.0 - spark * .85);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, fromPlate, matched);
        }`,
          )
    }
  }

  material.customProgramCacheKey = () => (photo ? 'wire-with-photo-join' : 'wire')
  const mesh = new Mesh(geometry, material)
  // The mesh spans document coordinates, so visibility is handled per lead before uploading.
  mesh.frustumCulled = false
  mesh.visible = false
  const sideAxis = new Vector3()
  const normalAxis = new Vector3()
  const normal = new Vector3()
  const tangent = new Vector3()

  return {
    mesh,
    dispose() {
      photoTexture?.dispose()
    },
    update(
      line: Vector3[],
      scroll: number,
      width: number,
      height: number,
      radius: number,
      entry: number,
      alpha: number,
      phase: number,
      gain: number,
      plate?: DOMRect,
    ) {
      let length = 0
      for (let ring = 0; ring < ringCount; ring += 1) {
        const p = line[ring]
        if (!p) {
          continue
        }

        const before = line[ring - 1] ?? p
        const after = line[ring + 1] ?? p
        if (ring > 0) {
          length += p.distanceTo(before)
        }

        tangent.set(after.x - before.x, before.y - after.y, after.z - before.z).normalize()
        sideAxis.crossVectors(tangent, worldUp).normalize()
        normalAxis.crossVectors(sideAxis, tangent).normalize()
        const change = Math.min(1, length / 142)
        const widthAt = entry + (radius - entry) * change * change * (3 - 2 * change)

        for (const [side, spoke] of radial.entries()) {
          const index = ring * sides + side
          normal.copy(sideAxis).multiplyScalar(spoke.x).addScaledVector(normalAxis, spoke.y)
          positions.setXYZ(
            index,
            p.x - width / 2 + normal.x * widthAt,
            height / 2 - p.y + scroll + normal.y * widthAt,
            p.z + normal.z * widthAt,
          )
          normals.setXYZ(index, normal.x, normal.y, normal.z)
          distance.setX(index, length)
          if (photo) {
            photoOffset.setX(index, normal.x * widthAt)
          }
        }
      }

      positions.needsUpdate = true
      normals.needsUpdate = true
      distance.needsUpdate = true
      opacity.value = alpha
      signal.value = phase * length
      signalGain.value = gain
      if (photo && plate) {
        photoOffset.needsUpdate = true
        photoRect.value.set(
          plate.left - width / 2,
          height / 2 - plate.top,
          plate.width,
          plate.height,
        )
        if (photoTexture && !photoReady.value && photo.complete && photo.naturalWidth) {
          photoTexture.needsUpdate = true
          photoReady.value = 1
        }
      }
      mesh.visible = true
    },
  }
}

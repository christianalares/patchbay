// Split a reflection into its neutral brightness and its red-to-blue difference.
// Keep the photograph and the join on the rendered lead in the same color space.
const luma = [0.2126, 0.7152, 0.0722]
const blueGrade = [-0.12, -0.025, 0.22]
const alpha = '0 0 0 1 0'

export const studioFilterId = 'patchbay-studio-metal'
export const studioFilterChannels = [
  `${luma.join(' ')} 0 0`,
  '1 0 -1 0 0',
  '0 0 0 0 0',
  alpha,
].join(' ')
export const studioFilterValues = [...blueGrade.map((amount) => `1 ${amount} 0 0 0`), alpha].join(
  ' ',
)
export const studioGradeGLSL = `
vec3 coolMetal(vec3 pixel) {
  float brightness = dot(pixel, vec3(${luma.join(', ')}));
  float warmth = max(0.0, pixel.r - pixel.b);
  return vec3(brightness) + vec3(${blueGrade.join(', ')}) * warmth;
}
`

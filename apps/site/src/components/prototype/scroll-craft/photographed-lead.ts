export const photoWidth = 1561
export const photoHeight = 1008
export const joinStart = 892

// Measured down the center cable in the hero render, in source-image pixels.
export function photoCenter(row: number) {
  const offset = row - 900
  return 576.5 + offset * 0.116 + offset * offset * 0.00175
}

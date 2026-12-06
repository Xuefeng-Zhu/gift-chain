export function polar(angle: number, radius: number) {
  return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius }
}

const scallops = 44
const step = 2 * Math.PI / scallops
const edge = Array.from({ length: scallops }, (_, index) => {
  const tip = polar((index + .5) * step, 53)
  const end = polar((index + 1) * step, 49)
  return `Q${tip.x.toFixed(2)} ${tip.y.toFixed(2)} ${end.x.toFixed(2)} ${end.y.toFixed(2)}`
}).join(' ')

export const scallopedEdge = `M49 0 ${edge}Z`

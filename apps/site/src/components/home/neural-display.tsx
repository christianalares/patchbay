// Fixed LED matrix. Signals fan out left to right, firing each layer in turn.
const layers = [[10], [4, 10, 16], [2, 7, 13, 18], [4, 10, 16], [10]]
const columns = [4, 19, 35, 51, 66]

export function NeuralDisplay({ pulse }: { pulse: number }) {
  return (
    <div className="pb-meter">
      <svg viewBox="0 0 70 20" fill="none" aria-hidden="true">
        <defs>
          <pattern id="diodes" width="1" height="1" patternUnits="userSpaceOnUse">
            <rect width="0.85" height="0.85" rx="0.18" fill="#fff" />
          </pattern>
          <mask id="diode-mask">
            <rect width="70" height="20" fill="url(#diodes)" />
          </mask>
        </defs>
        <g mask="url(#diode-mask)" key={pulse}>
          <rect width="70" height="20" fill="#ff8035" opacity=".14" />
          {layers.map((layer, index) => {
            const x = columns[index]
            const next = columns[index + 1]
            return (
              <g key={x}>
                {layer.map((y) => {
                  return layers[index + 1]?.map((end) => {
                    if (Math.abs(y - end) > 10) {
                      return null
                    }

                    const line = `M${x} ${y}L${next} ${end}`
                    const delay = index * 205 + Math.abs(10 - end) * 7
                    return (
                      <g key={line}>
                        <path d={line} stroke="#df6527" strokeWidth=".7" opacity=".68" />
                        <path
                          className="pb-synapse"
                          d={line}
                          stroke="#ffd091"
                          strokeWidth="1.25"
                          pathLength="1"
                          style={{ animationDelay: `${delay}ms` }}
                        />
                      </g>
                    )
                  })
                })}
                {layer.map((y) => {
                  return (
                    <g key={y} transform={`translate(${x} ${y})`}>
                      <circle r="2" fill="#ff8d44" />
                      <circle
                        className="pb-neuron"
                        r="1.5"
                        fill="#fff4d4"
                        style={{ animationDelay: `${index * 205 + Math.abs(10 - y) * 7}ms` }}
                      />
                    </g>
                  )
                })}
              </g>
            )
          })}
        </g>
      </svg>
    </div>
  )
}

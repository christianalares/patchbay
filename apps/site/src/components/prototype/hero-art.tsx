// Geometry from the dashboard's PatchbayLogo.
export const stripes = [
  { name: 'outer', path: 'M20 77V30c0-7 5-12 12-12h25c12 0 22 10 22 22S69 62 57 62h-9' },
  { name: 'middle', path: 'M29 77V31c0-2 2-4 4-4h24a13 13 0 0 1 0 26h-9' },
  { name: 'inner', path: 'M38 77V36h19a4 4 0 0 1 0 8h-9' },
] as const

// The large rendering needs an inside radius at the tightest elbow.
export const revealStripes = stripes.map((stripe) => {
  return stripe.name === 'inner'
    ? { ...stripe, path: 'M38 77V39.8A3.8 3.8 0 0 1 41.8 36H57a4 4 0 0 1 0 8h-9' }
    : stripe
})

export function PatchbayMark() {
  return (
    <svg
      aria-hidden="true"
      viewBox="11.5 9.5 76 76"
      fill="none"
      stroke="currentColor"
      strokeWidth="4.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {stripes.map(({ name, path }) => (
        <path key={name} d={path} />
      ))}
    </svg>
  )
}

export function SignalPulse() {
  return (
    <svg aria-hidden="true" viewBox="0 0 640 438" fill="none">
      <defs>
        <pattern id="pulse-grid" width="19" height="19" patternUnits="userSpaceOnUse" x="6" y="10">
          <circle cx="1" cy="1" r=".65" fill="#9aab79" fillOpacity=".38" />
        </pattern>
        <radialGradient id="pulse-grid-fade">
          <stop offset=".12" stopColor="#fff" />
          <stop offset="1" stopColor="#000" />
        </radialGradient>
        <mask id="pulse-grid-mask">
          <rect width="640" height="438" fill="url(#pulse-grid-fade)" />
        </mask>
        <radialGradient id="pulse-spill">
          <stop stopColor="#adca4b" stopOpacity=".17" />
          <stop offset=".64" stopColor="#879638" stopOpacity=".08" />
          <stop offset="1" stopColor="#879638" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="pulse-metal" x1="0" x2=".67" y1="1" y2="0">
          <stop stopColor="#555f48" />
          <stop offset=".58" stopColor="#a5ad92" />
          <stop offset="1" stopColor="#e5e9d9" />
        </linearGradient>
        <filter id="pulse-bloom" x="-45%" y="-50%" width="190%" height="205%">
          <feGaussianBlur stdDeviation="1.7" />
        </filter>
        {stripes.map(({ name, path }) => (
          <path key={name} id={`pulse-${name}`} d={path} pathLength="100" />
        ))}
      </defs>

      <rect width="640" height="438" fill="url(#pulse-grid)" mask="url(#pulse-grid-mask)" />
      <ellipse cx="322" cy="216" rx="264" ry="206" fill="url(#pulse-spill)" />
      <ellipse
        className="hero-pulse-flash"
        cx="310"
        cy="210"
        rx="220"
        ry="185"
        fill="url(#pulse-spill)"
      />

      <g transform="translate(107 14) scale(4.3)" strokeLinecap="round" strokeLinejoin="round">
        {stripes.map(({ name }) => {
          return (
            <g key={name} className={`hero-pulse-stripe hero-pulse-${name}`}>
              <use
                href={`#pulse-${name}`}
                transform="translate(0 1.1)"
                stroke="#080b07"
                strokeWidth="5.4"
              />
              <use href={`#pulse-${name}`} stroke="url(#pulse-metal)" strokeWidth="4.6" />
              <use
                href={`#pulse-${name}`}
                transform="translate(0 -.65)"
                stroke="#edf4d8"
                strokeOpacity=".39"
                strokeWidth=".32"
              />
              <use
                href={`#pulse-${name}`}
                className="hero-pulse-halo"
                stroke="#b8f743"
                strokeWidth="7"
                filter="url(#pulse-bloom)"
              />
              <use
                href={`#pulse-${name}`}
                className="hero-pulse-trail"
                stroke="#c5fa6e"
                strokeWidth="4.8"
              />
              <use
                href={`#pulse-${name}`}
                className="hero-pulse-tip"
                stroke="#faffd8"
                strokeWidth="3"
              />
            </g>
          )
        })}
      </g>
    </svg>
  )
}

export function EdgeLight() {
  return (
    <svg aria-hidden="true" viewBox="0 0 640 438" fill="none">
      <defs>
        <radialGradient id="edge-ambient" cx=".69" cy=".35" r=".65">
          <stop stopColor="#b8643b" stopOpacity=".24" />
          <stop offset="1" stopColor="#a85736" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="edge-halo">
          <stop stopColor="#ffc28a" stopOpacity=".25" />
          <stop offset="1" stopColor="#ea7c45" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="edge-metal" x1=".2" x2=".74" y1="1" y2="0">
          <stop stopColor="#4a3831" />
          <stop offset=".33" stopColor="#877162" />
          <stop offset=".67" stopColor="#b19a87" />
          <stop offset=".91" stopColor="#e9cbb0" />
          <stop offset="1" stopColor="#f3d9bd" />
        </linearGradient>
        <linearGradient id="edge-rim" x1=".15" x2=".72" y1="1" y2="0">
          <stop stopColor="#886559" stopOpacity=".12" />
          <stop offset=".58" stopColor="#f0c7a6" stopOpacity=".7" />
          <stop offset="1" stopColor="#fff0d6" />
        </linearGradient>
        <linearGradient id="edge-sweep">
          <stop stopColor="#fd713a" stopOpacity="0" />
          <stop offset=".37" stopColor="#ffad69" stopOpacity=".36" />
          <stop offset=".49" stopColor="#fff0c8" stopOpacity=".95" />
          <stop offset=".54" stopColor="#fff8e4" />
          <stop offset=".62" stopColor="#ffd29b" stopOpacity=".42" />
          <stop offset="1" stopColor="#fd713a" stopOpacity="0" />
        </linearGradient>
        <radialGradient id="edge-reflection">
          <stop stopColor="#dc8b56" stopOpacity=".16" />
          <stop offset="1" stopColor="#dc8b56" stopOpacity="0" />
        </radialGradient>
        <filter id="edge-shadow" x="-50%" y="-50%" width="200%" height="210%">
          <feGaussianBlur stdDeviation="2.4" />
        </filter>
        <filter id="edge-texture" x="0" y="0" width="100%" height="100%">
          <feTurbulence
            type="fractalNoise"
            baseFrequency=".045 .56"
            numOctaves="2"
            stitchTiles="stitch"
          />
        </filter>
        {stripes.map(({ name, path }) => (
          <path key={name} id={`edge-${name}`} d={path} />
        ))}
        <g id="edge-tracks">
          {stripes.map(({ name }) => (
            <use key={name} href={`#edge-${name}`} />
          ))}
        </g>
        <mask id="edge-face" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">
          <use
            href="#edge-tracks"
            stroke="#fff"
            strokeWidth="4.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </mask>
      </defs>

      <rect width="640" height="438" fill="url(#edge-ambient)" />
      <ellipse cx="315" cy="364" rx="179" ry="20" fill="url(#edge-reflection)" />
      <g transform="translate(107 14) scale(4.3)" strokeLinecap="round" strokeLinejoin="round">
        <ellipse className="hero-edge-cast" cx="0" cy="44" rx="34" ry="46" fill="url(#edge-halo)" />
        <use
          href="#edge-tracks"
          transform="translate(-2.2 3.2)"
          stroke="#080605"
          strokeWidth="7"
          filter="url(#edge-shadow)"
        />
        <use
          href="#edge-tracks"
          transform="translate(-.6 1.2)"
          stroke="#150e0b"
          strokeWidth="5.2"
        />
        <use href="#edge-tracks" stroke="url(#edge-metal)" strokeWidth="4.6" />
        <g mask="url(#edge-face)">
          <rect width="100" height="100" filter="url(#edge-texture)" opacity=".14" />
          <g className="hero-edge-scan">
            <rect
              x="-25"
              y="-18"
              width="50"
              height="136"
              fill="url(#edge-sweep)"
              transform="rotate(-25 0 50)"
            />
          </g>
          <use
            href="#edge-tracks"
            transform="translate(-.7 -.7)"
            stroke="url(#edge-rim)"
            strokeWidth=".75"
          />
          <use
            href="#edge-tracks"
            transform="translate(.8 .9)"
            stroke="#3f2a22"
            strokeOpacity=".7"
            strokeWidth=".65"
          />
        </g>
      </g>
    </svg>
  )
}

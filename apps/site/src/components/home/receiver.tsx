import { type PointerEvent, useRef, useState } from 'react'
import { track } from './analytics'
import device from './assets/receiver.avif'
import smallDevice from './assets/receiver-small.avif'
import { NeuralDisplay } from './neural-display'
import './receiver.css'

// The metal rails, strain reliefs and glass share the photo's coordinate system.
// Each lead starts inside the jacket at row 850, before the photograph fades.
const channels = [
  {
    rail: 'M777 418H920C1029 418 1105 349 1104 262C1105 166 1014 80 898 80H625C557 80 511 111 506 178L467 557',
    connector: 'L464 646L462 783',
    inlet: '454 850',
    lead: 'C420 1000 248 1050 317 1210C355 1298 369 1325 369 1410',
    x: 369,
  },
  {
    rail: 'M777 344H884C959 344 1007 300 1007 246C1008 190 961 142 894 141H677C626 142 593 161 591 217L572 558',
    connector: 'L572 647',
    inlet: '573 850',
    lead: 'C574 975 626 1041 678 1113S781 1262 781 1410',
    x: 781,
  },
  {
    rail: 'M777 274H869C896 274 914 256 914 237C914 216 893 207 872 206H735C702 206 679 222 677 249L674 556',
    connector: 'L679 646L682 785',
    inlet: '692 850',
    lead: 'C716 961 841 997 960 1058S1193 1201 1193 1410',
    x: 1193,
  },
]

type Channel = (typeof channels)[number]

// The circuit continues from the engraved stripe through the socket and cable.
// Only its final stretch is interactive. Its y coordinate is monotonic there.
function contactOffset(path: SVGPathElement, y: number) {
  const length = path.getTotalLength()
  let low = 0.5
  let high = 1

  for (let step = 0; step < 10; step++) {
    const mid = (low + high) / 2
    if (path.getPointAtLength(length * mid).y < y) {
      low = mid
    } else {
      high = mid
    }
  }

  return (low + high) / 2
}

function Beam({ href, reverse = false }: { href: string; reverse?: boolean }) {
  return (
    <g className={reverse ? 'pb-beam pb-return' : 'pb-beam'}>
      <use href={href} className="pb-bloom" filter="url(#warm-signal)" />
      <use href={href} className="pb-tail" />
      <use href={href} className="pb-filament" />
    </g>
  )
}

function Lead({ channel, pulse }: { channel: Channel; pulse: number }) {
  const circuit = useRef<SVGPathElement>(null)
  const light = useRef<SVGRadialGradientElement>(null)
  const [touch, setTouch] = useState({ id: 0, offset: 0 })
  const id = `lead-${channel.x}`
  const href = `#${id}`
  const route = `circuit-${channel.x}`

  function illuminate(event: PointerEvent<SVGUseElement>) {
    const path = circuit.current
    if (!path || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return
    }

    const local = path.getScreenCTM()?.inverse()
    if (!local) {
      return
    }

    const { x, y } = new DOMPoint(event.clientX, event.clientY).matrixTransform(local)
    light.current?.setAttribute('gradientTransform', `translate(${x} ${y})`)

    if (event.type === 'pointerenter') {
      if (touch.id === 0) {
        track('cable_hover', { cable: channels.indexOf(channel) + 1 })
      }

      const offset = contactOffset(path, y)
      setTouch((previous) => ({ id: previous.id + 1, offset }))
    }
  }

  return (
    <g className="pb-line">
      <defs>
        <radialGradient
          id={`light-${id}`}
          ref={light}
          gradientUnits="userSpaceOnUse"
          cx="0"
          cy="0"
          r="115"
        >
          <stop stopColor="#fff0cb" />
          <stop offset=".22" stopColor="#ff9d54" stopOpacity=".92" />
          <stop offset=".56" stopColor="#ff6d26" stopOpacity=".48" />
          <stop offset="1" stopColor="#e75717" stopOpacity="0" />
        </radialGradient>
        <path id={id} d={`M${channel.inlet}${channel.lead}`} pathLength="1" />
        <path
          id={route}
          ref={circuit}
          d={`${channel.rail}${channel.connector}L${channel.inlet}${channel.lead}`}
          pathLength="1"
        />
      </defs>
      <g mask="url(#lead-mask)">
        <use href={href} stroke="#050506" strokeWidth="43" />
        <use href={href} stroke="#141416" strokeWidth="37" />
        <use href={href} stroke="#1b1b1e" strokeWidth="30" />
        <use href={href} stroke="url(#lead-shine)" strokeOpacity=".4" strokeWidth="23" />
        <use href={href} stroke="url(#lead-shine)" strokeOpacity=".65" strokeWidth="14" />
        <use href={href} stroke="url(#lead-shine)" strokeWidth="6" />
        <g className="pb-contact" stroke={`url(#light-${id})`}>
          <use href={href} strokeWidth="33" opacity=".34" />
          <use href={href} strokeWidth="18" opacity=".6" />
          <use href={href} strokeWidth="6" />
        </g>
        <use href={href} className="pb-travel" stroke="#ffac64" strokeWidth="6" />
      </g>
      <use href="#lead-plug" x={channel.x} />
      <g mask="url(#socket-shade)">
        {pulse > 0 && (
          <g className="pb-call" key={pulse}>
            <Beam href={`#${route}`} />
            <Beam href={`#${route}`} reverse />
          </g>
        )}
        {touch.id > 0 && (
          <g className="pb-split" key={`touch-${touch.id}`} strokeDashoffset={-touch.offset}>
            <Beam href={`#${route}`} />
            <Beam href={`#${route}`} reverse />
          </g>
        )}
      </g>
      <use
        href={href}
        strokeWidth="64"
        stroke="transparent"
        pointerEvents="stroke"
        onPointerEnter={illuminate}
        onPointerMove={illuminate}
      />
    </g>
  )
}

function Leads({ channel, pulse }: { channel: number; pulse: number }) {
  return (
    <svg className="pb-leads" viewBox="0 0 1561 1500" aria-hidden="true" fill="none">
      <defs>
        <linearGradient id="socket-light" x2="0" y2="1">
          <stop offset=".38" stopColor="white" />
          <stop offset=".41" stopColor="white" stopOpacity=".16" />
          <stop offset=".43" stopColor="white" />
          <stop offset=".46" stopColor="white" stopOpacity=".28" />
          <stop offset=".54" stopColor="white" stopOpacity=".28" />
          <stop offset=".57" stopColor="white" />
        </linearGradient>
        <mask id="socket-shade" maskUnits="userSpaceOnUse" x="0" y="0" width="1561" height="1500">
          <rect width="1561" height="1500" fill="url(#socket-light)" />
        </mask>
        <linearGradient id="lead-join" x2="0" y2="1">
          <stop stopColor="white" stopOpacity="0" />
          <stop offset=".08" stopColor="white" />
        </linearGradient>
        <mask id="lead-mask">
          <rect y="850" width="1561" height="650" fill="url(#lead-join)" />
        </mask>
        <linearGradient id="lead-shine" x2="0" y2="1">
          <stop stopColor="#747379" />
          <stop offset=".16" stopColor="#383739" />
          <stop offset=".46" stopColor="#151517" />
          <stop offset=".73" stopColor="#383739" />
          <stop offset=".95" stopColor="#18181a" />
        </linearGradient>
        <linearGradient id="socket-steel">
          <stop stopColor="#060606" />
          <stop offset=".12" stopColor="#3a393b" />
          <stop offset=".24" stopColor="#19181a" />
          <stop offset=".48" stopColor="#080809" />
          <stop offset=".78" stopColor="#212124" />
          <stop offset=".89" stopColor="#514f50" />
          <stop offset="1" stopColor="#0d0c0d" />
        </linearGradient>
        <g id="lead-plug" fill="url(#socket-steel)" stroke="#070708" strokeWidth="2">
          <path d="M-39 1489V1410Q-39 1384 -25 1370H25Q39 1384 39 1410V1489" />
          <path
            d="M-37 1395Q0 1406 37 1395M-38 1406Q0 1417 38 1406M-38 1417Q0 1428 38 1417"
            fill="none"
            strokeWidth="5"
          />
          <rect x="-45" y="1436" width="90" height="61" rx="9" />
          <path d="M-45 1443Q0 1449 45 1443" opacity=".65" stroke="#737276" />
          <rect x="-62" y="1485" width="124" height="14" rx="4" />
        </g>
      </defs>
      {channels.map((lead, index) => {
        return <Lead key={lead.x} channel={lead} pulse={index === channel ? pulse : 0} />
      })}
    </svg>
  )
}

function reflect(event: PointerEvent<HTMLDivElement>) {
  if (
    event.pointerType !== 'mouse' ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    return
  }

  const plate = event.currentTarget
  const { left, top, width, height } = plate.getBoundingClientRect()
  plate.style.setProperty('--beam-x', `${event.clientX - left - width / 2}px`)
  plate.style.setProperty('--beam-y', `${event.clientY - top - height / 2}px`)
}

export function Receiver({ channel, pulse }: { channel: number; pulse: number }) {
  const reflected = useRef(false)
  return (
    <div className="pb-receiver" aria-hidden="true">
      <div
        className="pb-machine"
        onPointerMove={(event) => {
          if (!reflected.current && event.pointerType === 'mouse') {
            reflected.current = true
            track('receiver_hover', {})
          }

          reflect(event)
        }}
      >
        <img
          src={device}
          srcSet={`${smallDevice} 800w, ${device} 1561w`}
          sizes="(max-width: 850px) min(105vw, 673px), min(51vw, 754px)"
          width="1561"
          height="1008"
          alt=""
          fetchPriority="high"
        />
        <div className="pb-reflection">
          <span />
        </div>
        <NeuralDisplay pulse={pulse} />
      </div>
      <Leads channel={channel} pulse={pulse} />
      <svg className="pb-signals" viewBox="0 0 1561 1500" fill="none" aria-hidden="true">
        <defs>
          <filter
            id="warm-signal"
            x="-60%"
            width="220%"
            y="-40%"
            height="180%"
            colorInterpolationFilters="sRGB"
          >
            <feGaussianBlur stdDeviation="8" />
          </filter>
        </defs>
        {pulse === 0 &&
          channels.map(({ rail, x }) => {
            return (
              <g className="pb-rail" key={x}>
                <path d={rail} pathLength="1" filter="url(#warm-signal)" />
                <path d={rail} pathLength="1" />
              </g>
            )
          })}
      </svg>
    </div>
  )
}

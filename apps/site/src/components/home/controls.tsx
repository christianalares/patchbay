import { useEffect, useRef, useState } from 'react'
import { PatchbayMark } from '../brand'
import github from '../prototype/scroll-craft/provider-marks/github.svg'

export const chapters = [
  { href: '#routing', title: 'How it works' },
  { href: '#access', title: 'Access' },
  { href: '#skills', title: 'Skills' },
  { href: '#faq', title: 'FAQ' },
  { href: '/docs', title: 'Docs', destination: 'docs' },
]

export function Wordmark() {
  return (
    <a className="pb-wordmark" href="#top" aria-label="Patchbay home" data-track="section_link">
      <PatchbayMark />
      Patchbay
    </a>
  )
}

export function Arrow({ outward = false }: { outward?: boolean }) {
  return (
    <svg
      className={outward ? 'pb-outward' : 'pb-forward'}
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 20 20"
      stroke="currentColor"
      strokeWidth="1.7"
      fill="none"
    >
      <path d={outward ? 'M4 16 16 4M5 4H16V15' : 'M2 10H17M10 3L17 10L10 17'} />
    </svg>
  )
}

export function OpenPatchbay() {
  return (
    <a
      className="pb-open"
      href="https://app.patchbay.dev/login"
      data-track="link_out"
      data-destination="app"
    >
      Open Patchbay <Arrow outward />
    </a>
  )
}

export function SourceLink() {
  return (
    <a
      className="pb-source"
      href="https://github.com/christianalares/patchbay"
      data-track="link_out"
      data-destination="github"
    >
      <img src={github} width="20" height="20" alt="" />
      GitHub <Arrow outward />
    </a>
  )
}

// Keep the server-rendered examples readable but inert until their controls work.
export function useExamplesReady() {
  const [ready, setReady] = useState(false)
  useEffect(() => setReady(true), [])
  return ready
}

// Give each example one run when it first scrolls into view. A key press
// starts immediately, including when it comes before the observer fires.
export function useDemo() {
  const ready = useExamplesReady()
  const screen = useRef<HTMLDivElement>(null)
  const [run, setRun] = useState(0)

  useEffect(() => {
    if (!screen.current || run > 0) {
      return
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting && entry.intersectionRatio >= 0.18) {
          setRun((current) => current || 1)
        }
      },
      { threshold: 0.18 },
    )
    observer.observe(screen.current)

    return () => observer.disconnect()
  }, [run])

  function replay() {
    setRun((current) => current + 1)
  }

  return { screen, run, replay, ready }
}

export function ReplayIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 9a7 7 0 1 1 1 5 M3 3v6h6" />
    </svg>
  )
}

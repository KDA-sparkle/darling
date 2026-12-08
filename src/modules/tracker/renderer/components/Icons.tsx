import type { SVGProps } from 'react'

/** Custom 24px line icon set (1.6 stroke). Decorative by default; pass aria-label to expose. */
type P = SVGProps<SVGSVGElement> & { size?: number }

function Svg({ size = 18, children, ...rest }: P) {
  const labelled = rest['aria-label'] !== undefined
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={labelled ? undefined : true}
      role={labelled ? 'img' : undefined}
      {...rest}
    >
      {children}
    </svg>
  )
}

export const Icon = {
  Logo: (p: P) => (
    <Svg {...p} strokeWidth={1.5}>
      <path d="M12 2.5 20.5 7.4v9.2L12 21.5 3.5 16.6V7.4Z" />
      <path d="M12 7.2 16.2 9.6v4.8L12 16.8 7.8 14.4V9.6Z" fill="currentColor" fillOpacity={0.25} />
      <path d="M12 2.5v4.7M20.5 16.6l-4.3-2.2M3.5 16.6l4.3-2.2" />
    </Svg>
  ),
  Radar: (p: P) => (
    <Svg {...p}>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="5" opacity={0.6} />
      <path d="M12 12 18.4 5.6" />
      <circle cx="15.5" cy="9.2" r="1.2" fill="currentColor" />
    </Svg>
  ),
  Scroll: (p: P) => (
    <Svg {...p}>
      <path d="M6 4h11a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H8" />
      <path d="M6 4a2 2 0 0 0-2 2v1h4V6a2 2 0 0 0-2-2ZM8 6v12a2 2 0 1 1-4 0" />
      <path d="M11 9h5M11 12.5h5M11 16h3" />
    </Svg>
  ),
  Route: (p: P) => (
    <Svg {...p}>
      <rect x="3.5" y="4.5" width="17" height="16" rx="2.5" />
      <path d="M3.5 9h17M8 2.8v3.4M16 2.8v3.4" />
      <path d="M7.5 17c2-3 3.5 0 5.5-2.5S16 13 16.5 12.5" strokeDasharray="1.6 1.8" />
      <circle cx="16.5" cy="12.5" r="1" fill="currentColor" />
    </Svg>
  ),
  Gem: (p: P) => (
    <Svg {...p}>
      <path d="M7 4h10l4 5-9 11L3 9Z" />
      <path d="M3 9h18M9.5 4 8 9l4 11 4-11-1.5-5" />
    </Svg>
  ),
  Bell: (p: P) => (
    <Svg {...p}>
      <path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15Z" />
      <path d="M10 20.5a2.2 2.2 0 0 0 4 0" />
    </Svg>
  ),
  Flask: (p: P) => (
    <Svg {...p}>
      <path d="M9.5 3h5M10.5 3v5.5L5 18.2A1.9 1.9 0 0 0 6.7 21h10.6a1.9 1.9 0 0 0 1.7-2.8L13.5 8.5V3" />
      <path d="M7.6 14h8.8" />
      <circle cx="10.5" cy="17" r=".8" fill="currentColor" />
      <circle cx="14" cy="18" r=".6" fill="currentColor" />
    </Svg>
  ),
  Sliders: (p: P) => (
    <Svg {...p}>
      <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="17" r="2" />
    </Svg>
  ),
  Pulse: (p: P) => (
    <Svg {...p}>
      <path d="M3 12h4l2-5 4 10 2.5-6H21" />
    </Svg>
  ),
  Search: (p: P) => (
    <Svg {...p}>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m20 20-4.2-4.2" />
    </Svg>
  ),
  Plus: (p: P) => (
    <Svg {...p}>
      <path d="M12 5v14M5 12h14" />
    </Svg>
  ),
  Star: ({ filled, ...p }: P & { filled?: boolean }) => (
    <Svg {...p}>
      <path
        d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9Z"
        fill={filled ? 'currentColor' : 'none'}
      />
    </Svg>
  ),
  Trash: (p: P) => (
    <Svg {...p}>
      <path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l.8 12.2A1.5 1.5 0 0 0 8.8 20.5h6.4a1.5 1.5 0 0 0 1.5-1.3L17.5 7M10 11v6M14 11v6" />
    </Svg>
  ),
  Edit: (p: P) => (
    <Svg {...p}>
      <path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16Z" />
      <path d="m13.5 6.5 4 4" />
    </Svg>
  ),
  External: (p: P) => (
    <Svg {...p}>
      <path d="M14 4h6v6M20 4l-9 9M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10" />
    </Svg>
  ),
  Copy: (p: P) => (
    <Svg {...p}>
      <rect x="8" y="8" width="12" height="12" rx="2" />
      <path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8" />
    </Svg>
  ),
  Play: (p: P) => (
    <Svg {...p}>
      <path d="M7 4.8v14.4a.8.8 0 0 0 1.2.7l11.3-7.2a.8.8 0 0 0 0-1.4L8.2 4.1A.8.8 0 0 0 7 4.8Z" />
    </Svg>
  ),
  Pause: (p: P) => (
    <Svg {...p}>
      <path d="M8 5v14M16 5v14" />
    </Svg>
  ),
  Clock: (p: P) => (
    <Svg {...p}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </Svg>
  ),
  Hourglass: (p: P) => (
    <Svg {...p}>
      <path d="M6.5 3.5h11M6.5 20.5h11M7.5 3.5c0 5 9 5 9 8.5s-9 3.5-9 8.5M16.5 3.5c0 5-9 5-9 8.5s9 3.5 9 8.5" />
    </Svg>
  ),
  Check: (p: P) => (
    <Svg {...p}>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </Svg>
  ),
  X: (p: P) => (
    <Svg {...p}>
      <path d="M6 6l12 12M18 6 6 18" />
    </Svg>
  ),
  ChevronUp: (p: P) => (
    <Svg {...p}>
      <path d="m6 15 6-6 6 6" />
    </Svg>
  ),
  ChevronDown: (p: P) => (
    <Svg {...p}>
      <path d="m6 9 6 6 6-6" />
    </Svg>
  ),
  ChevronRight: (p: P) => (
    <Svg {...p}>
      <path d="m9 6 6 6-6 6" />
    </Svg>
  ),
  Snooze: (p: P) => (
    <Svg {...p}>
      <path d="M6 16V11a6 6 0 0 1 9-5.2M18 11v5l1.5 2h-15" />
      <path d="M15 3h4l-4 4h4" />
      <path d="M10 20.5a2.2 2.2 0 0 0 4 0" />
    </Svg>
  ),
  Upload: (p: P) => (
    <Svg {...p}>
      <path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M4.5 15v3a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-3" />
    </Svg>
  ),
  Download: (p: P) => (
    <Svg {...p}>
      <path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M4.5 15v3a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-3" />
    </Svg>
  ),
  Image: (p: P) => (
    <Svg {...p}>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
      <circle cx="9" cy="10" r="1.6" />
      <path d="m4 17 5-4.5 4 3.5 2.5-2 4.5 3.5" />
    </Svg>
  ),
  Tag: (p: P) => (
    <Svg {...p}>
      <path d="M3.5 12.2V4.5a1 1 0 0 1 1-1h7.7l8.3 8.3a1.4 1.4 0 0 1 0 2l-6.2 6.2a1.4 1.4 0 0 1-2 0Z" />
      <circle cx="8" cy="8" r="1.4" />
    </Svg>
  ),
  Alert: (p: P) => (
    <Svg {...p}>
      <path d="M10.3 4.2 2.9 17.5A2 2 0 0 0 4.6 20.5h14.8a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0Z" />
      <path d="M12 9.5v4M12 16.8v.2" />
    </Svg>
  ),
  Info: (p: P) => (
    <Svg {...p}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5M12 8v.2" />
    </Svg>
  ),
  Shield: (p: P) => (
    <Svg {...p}>
      <path d="M12 3 19.5 6v5.5c0 4.6-3.1 8-7.5 9.5-4.4-1.5-7.5-4.9-7.5-9.5V6Z" />
      <path d="m9 12 2.2 2.2L15.5 10" />
    </Svg>
  ),
  Gamepad: (p: P) => (
    <Svg {...p}>
      <path d="M7.5 7h9a5 5 0 0 1 4.9 6l-.7 3.4a2.4 2.4 0 0 1-4.2 1L15 15.5H9l-1.5 1.9a2.4 2.4 0 0 1-4.2-1L2.6 13A5 5 0 0 1 7.5 7Z" />
      <path d="M7.5 10v3M6 11.5h3" />
      <circle cx="15.5" cy="10.5" r=".9" fill="currentColor" />
      <circle cx="17.5" cy="12.5" r=".9" fill="currentColor" />
    </Svg>
  ),
  Broadcast: (p: P) => (
    <Svg {...p}>
      <circle cx="12" cy="12" r="2" />
      <path d="M8.3 15.7a5.2 5.2 0 0 1 0-7.4M15.7 8.3a5.2 5.2 0 0 1 0 7.4M5.5 18.5a9.2 9.2 0 0 1 0-13M18.5 5.5a9.2 9.2 0 0 1 0 13" />
    </Svg>
  ),
  Eye: (p: P) => (
    <Svg {...p}>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="2.8" />
    </Svg>
  ),
  Target: (p: P) => (
    <Svg {...p}>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="4.5" />
      <circle cx="12" cy="12" r=".8" fill="currentColor" />
    </Svg>
  ),
  Sparkle: (p: P) => (
    <Svg {...p}>
      <path d="M12 3.5c.6 4.3 2.2 5.9 6.5 6.5-4.3.6-5.9 2.2-6.5 6.5-.6-4.3-2.2-5.9-6.5-6.5 4.3-.6 5.9-2.2 6.5-6.5Z" />
      <path d="M18.5 15.5c.3 1.8 1 2.5 2.5 2.7-1.5.3-2.2 1-2.5 2.8-.3-1.8-1-2.5-2.5-2.8 1.5-.2 2.2-.9 2.5-2.7Z" />
    </Svg>
  ),
  Rocket: (p: P) => (
    <Svg {...p}>
      <path d="M13.5 15.5 8.5 10.5c2-5 5.5-7.5 11.5-7.5 0 6-2.5 9.5-7.5 11.5Z" />
      <path d="M8.5 10.5H5l2.5-3h4M13.5 15.5V19l3-2.5v-4M6 18c-1-1 0-3.5 1.5-4l2.5 2.5C9.5 18 7 19 6 18Z" />
      <circle cx="15" cy="9" r="1.3" />
    </Svg>
  ),
  Keyboard: (p: P) => (
    <Svg {...p}>
      <rect x="2.5" y="6" width="19" height="12" rx="2" />
      <path d="M6 10h.01M9 10h.01M12 10h.01M15 10h.01M18 10h.01M7 14h10" />
    </Svg>
  ),
  Lock: (p: P) => (
    <Svg {...p}>
      <rect x="5" y="10.5" width="14" height="10" rx="2" />
      <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
    </Svg>
  ),
  Grip: (p: P) => (
    <Svg {...p}>
      <circle cx="9" cy="7" r=".9" fill="currentColor" />
      <circle cx="15" cy="7" r=".9" fill="currentColor" />
      <circle cx="9" cy="12" r=".9" fill="currentColor" />
      <circle cx="15" cy="12" r=".9" fill="currentColor" />
      <circle cx="9" cy="17" r=".9" fill="currentColor" />
      <circle cx="15" cy="17" r=".9" fill="currentColor" />
    </Svg>
  ),
  Refresh: (p: P) => (
    <Svg {...p}>
      <path d="M19.5 12a7.5 7.5 0 0 1-13.2 4.9M4.5 12a7.5 7.5 0 0 1 13.2-4.9" />
      <path d="M18 3.5v4h-4M6 20.5v-4h4" />
    </Svg>
  ),
  FastForward: (p: P) => (
    <Svg {...p}>
      <path d="M4 6.5v11l7-5.5Z M12 6.5v11l7-5.5Z" />
    </Svg>
  ),
  Rewind: (p: P) => (
    <Svg {...p}>
      <path d="M20 6.5v11l-7-5.5Z M12 6.5v11l-7-5.5Z" />
    </Svg>
  ),
  Heart: ({ filled, ...p }: P & { filled?: boolean }) => (
    <Svg {...p}>
      <path
        d="M12 20.5 4.2 12.8a4.6 4.6 0 0 1 0-6.5 4.6 4.6 0 0 1 6.5 0l1.3 1.3 1.3-1.3a4.6 4.6 0 0 1 6.5 0 4.6 4.6 0 0 1 0 6.5Z"
        fill={filled ? 'currentColor' : 'none'}
      />
    </Svg>
  ),
  HeartBroken: (p: P) => (
    <Svg {...p}>
      <path d="M12 20.5 4.2 12.8a4.6 4.6 0 0 1 0-6.5 4.6 4.6 0 0 1 6.5 0l1.3 1.3 1.3-1.3a4.6 4.6 0 0 1 6.5 0 4.6 4.6 0 0 1 0 6.5Z" />
      <path d="m12 7 -2 3.5 3 2.5-2 3" />
    </Svg>
  )
}

export type IconName = keyof typeof Icon

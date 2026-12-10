import React from 'react';

/**
 * RMusic icon set: filled, slightly heavy glyphs drawn for this app so they
 * match the bold titles and still read on glass. All icons are decorative
 * (aria-hidden); the button around each one carries the accessible name.
 */

type IconProps = { className?: string };

function Svg({ className, children }: IconProps & { children: React.ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className={className ?? 'w-6 h-6'}>
      {children}
    </svg>
  );
}

export const RmHome = (p: IconProps) => (
  <Svg {...p}>
    <path fill="currentColor" d="M12 3.2 3 10.4V20a1 1 0 0 0 1 1h5.5v-6.2h5V21H20a1 1 0 0 0 1-1v-9.6z" />
  </Svg>
);
export const RmHomeOutline = (p: IconProps) => (
  <Svg {...p}>
    <path fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" d="M12 4.4 4 10.8V20h5v-6h6v6h5v-9.2z" />
  </Svg>
);
export const RmSearch = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="10.5" cy="10.5" r="6.3" fill="none" stroke="currentColor" strokeWidth="2.4" />
    <path d="m15.4 15.4 5 5" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
  </Svg>
);
export const RmExplore = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="8.6" fill="none" stroke="currentColor" strokeWidth="2" />
    <path fill="currentColor" d="m15.8 8.2-2.2 5.4-5.4 2.2 2.2-5.4z" />
  </Svg>
);
export const RmLibrary = (p: IconProps) => (
  <Svg {...p}>
    <rect x="3.5" y="4" width="3" height="16" rx="1" fill="currentColor" />
    <rect x="9" y="4" width="3" height="16" rx="1" fill="currentColor" />
    <path fill="currentColor" d="m14.6 5.3 2.8-1 5.3 14.8-2.8 1z" />
  </Svg>
);
export const RmPlay = (p: IconProps) => (
  <Svg {...p}>
    <path fill="currentColor" d="M8 5.5v13c0 .8.9 1.3 1.6.8l10-6.5c.6-.4.6-1.2 0-1.6l-10-6.5C8.9 4.2 8 4.7 8 5.5z" />
  </Svg>
);
export const RmPause = (p: IconProps) => (
  <Svg {...p}>
    <rect x="6.5" y="5" width="4" height="14" rx="1.2" fill="currentColor" />
    <rect x="13.5" y="5" width="4" height="14" rx="1.2" fill="currentColor" />
  </Svg>
);
export const RmNext = (p: IconProps) => (
  <Svg {...p}>
    <path fill="currentColor" d="M5 6.2v11.6c0 .8.9 1.2 1.5.7l8.3-5.8c.5-.4.5-1.1 0-1.4L6.5 5.5C5.9 5 5 5.4 5 6.2z" />
    <rect x="16.5" y="5.5" width="2.8" height="13" rx="1" fill="currentColor" />
  </Svg>
);
export const RmPrev = (p: IconProps) => (
  <Svg {...p}>
    <path fill="currentColor" d="M19 6.2v11.6c0 .8-.9 1.2-1.5.7l-8.3-5.8c-.5-.4-.5-1.1 0-1.4l8.3-5.8c.6-.5 1.5-.1 1.5.7z" />
    <rect x="4.7" y="5.5" width="2.8" height="13" rx="1" fill="currentColor" />
  </Svg>
);
export const RmHeart = (p: IconProps) => (
  <Svg {...p}>
    <path fill="currentColor" d="M12 20.3s-7.8-4.6-7.8-10.2A4.4 4.4 0 0 1 12 7.4a4.4 4.4 0 0 1 7.8 2.7c0 5.6-7.8 10.2-7.8 10.2z" />
  </Svg>
);
export const RmHeartOutline = (p: IconProps) => (
  <Svg {...p}>
    <path fill="none" stroke="currentColor" strokeWidth="2" d="M12 19.2s-7-4.2-7-9.1a3.9 3.9 0 0 1 7-2.4 3.9 3.9 0 0 1 7 2.4c0 4.9-7 9.1-7 9.1z" />
  </Svg>
);
export const RmShuffle = (p: IconProps) => (
  <Svg {...p}>
    <path fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" d="M3.5 7h3.2c4.6 0 6 10 10.6 10h3.2M3.5 17h3.2c1.7 0 2.9-1.4 3.9-3.1M13.4 10.1c1-1.7 2.2-3.1 3.9-3.1h3.2M18 4.5 20.5 7 18 9.5M18 14.5l2.5 2.5-2.5 2.5" />
  </Svg>
);
export const RmRepeat = (p: IconProps & { one?: boolean }) => (
  <Svg className={p.className}>
    <path fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" d="M4.5 11V9.5A2.5 2.5 0 0 1 7 7h12.5M17 4.5 19.5 7 17 9.5M19.5 13v1.5A2.5 2.5 0 0 1 17 17H4.5M7 19.5 4.5 17 7 14.5" />
    {p.one && <path fill="currentColor" d="M11 10.2h1.6V14h-1.6v-2.3l-.8.4-.5-1.2z" />}
  </Svg>
);
export const RmLyrics = (p: IconProps) => (
  <Svg {...p}>
    <path fill="currentColor" d="M5 5h14a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 17h-8.5L6 20.5V17H5a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 5 5zm2.5 4v1.6h9V9zm0 3.2v1.6h6v-1.6z" />
  </Svg>
);
export const RmQueue = (p: IconProps) => (
  <Svg {...p}>
    <rect x="3.5" y="5" width="12" height="2.2" rx="1.1" fill="currentColor" />
    <rect x="3.5" y="10.9" width="12" height="2.2" rx="1.1" fill="currentColor" />
    <rect x="3.5" y="16.8" width="7.5" height="2.2" rx="1.1" fill="currentColor" />
    <path fill="currentColor" d="M15 14.6v5.6c0 .6.6.9 1.1.6l4.3-2.8c.4-.3.4-.9 0-1.2l-4.3-2.8c-.5-.3-1.1 0-1.1.6z" />
  </Svg>
);
export const RmMore = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="5.5" cy="12" r="2" fill="currentColor" />
    <circle cx="12" cy="12" r="2" fill="currentColor" />
    <circle cx="18.5" cy="12" r="2" fill="currentColor" />
  </Svg>
);
export const RmChevronDown = (p: IconProps) => (
  <Svg {...p}>
    <path fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" d="m6 9.5 6 6 6-6" />
  </Svg>
);
export const RmChevronLeft = (p: IconProps) => (
  <Svg {...p}>
    <path fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" d="m14.5 6-6 6 6 6" />
  </Svg>
);
export const RmGear = (p: IconProps) => (
  <Svg {...p}>
    <path fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" d="M10.3 3.5h3.4l.5 2.4 1.7 1 2.3-.8 1.7 3-1.8 1.6v1.9l1.8 1.6-1.7 3-2.3-.8-1.7 1-.5 2.4h-3.4l-.5-2.4-1.7-1-2.3.8-1.7-3 1.8-1.6v-1.9L4.1 9.1l1.7-3 2.3.8 1.7-1z" />
    <circle cx="12" cy="12" r="2.6" fill="none" stroke="currentColor" strokeWidth="2" />
  </Svg>
);
export const RmPlus = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
  </Svg>
);
export const RmPlusCircle = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2" />
    <path d="M12 8v8M8 12h8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </Svg>
);
export const RmCheckCircle = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9.5" fill="currentColor" />
    <path d="m7.8 12.3 2.8 2.8 5.6-5.8" fill="none" stroke="#09090B" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </Svg>
);

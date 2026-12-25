/** Small line icons drawn for this app. */
const PATHS = {
  overview: "M2.5 2.5h4v4h-4zM9.5 2.5h4v4h-4zM2.5 9.5h4v4h-4zM9.5 9.5h4v4h-4z",
  clock: "M8 2a6 6 0 1 1 0 12A6 6 0 0 1 8 2zM8 4.8V8l2.2 1.4",
  chart: "M2.5 13.5h11M4.5 11V8M8 11V3.5M11.5 11V6",
  sync: "M13 6.2A5.3 5.3 0 0 0 3.6 5M3 2.6V5.2h2.6M3 9.8A5.3 5.3 0 0 0 12.4 11M13 13.4v-2.6h-2.6",
  search: "M7 2.5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9zM10.4 10.4 13.5 13.5",
  bell: "M4 7a4 4 0 0 1 8 0c0 3 1.2 4 1.2 4H2.8S4 10 4 7zM6.7 13.2a1.5 1.5 0 0 0 2.6 0",
  sun: "M8 5.2a2.8 2.8 0 1 1 0 5.6 2.8 2.8 0 0 1 0-5.6zM8 1.5v1.2M8 13.3v1.2M1.5 8h1.2M13.3 8h1.2M3.4 3.4l.9.9M11.7 11.7l.9.9M12.6 3.4l-.9.9M4.3 11.7l-.9.9",
  menu: "M2.5 4.5h11M2.5 8h11M2.5 11.5h11",
  download: "M8 2.5v7M5.2 6.9 8 9.7l2.8-2.8M2.8 11v2.2h10.4V11",
  upload: "M8 10V2.8M5.2 5.4 8 2.6l2.8 2.8M2.8 11v2.2h10.4V11",
  filter: "M2.5 4.5h4M9.5 4.5h4M8 3a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zM2.5 11.5h2M7.5 11.5h6M6 10a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3z",
  close: "M4 4l8 8M12 4l-8 8",
  copy: "M5.5 5.5h8v8h-8zM10.5 5.5v-3h-8v8h3",
  external: "M9 2.5h4.5V7M13.5 2.5 7.5 8.5M11.5 9.5v4h-9v-9h4",
  file: "M4 2.5h5l3 3v8H4zM6.2 8h3.6M6.2 10.5h3.6",
  out: "M9.5 2.5h-6v11h6M6.5 8h7M11 5.5 13.5 8 11 10.5",
  send: "M13.5 2.5 7 9M13.5 2.5 9.3 13.5 7 9 2.5 6.7z",
  enter: "M12.5 4v4.5h-9M6 6 3.5 8.5 6 11",
  move: "M5.5 13V3M3.2 5.3 5.5 3l2.3 2.3M10.5 3v10M8.2 10.7l2.3 2.3 2.3-2.3",
  plus: "M8 3.5v9M3.5 8h9",
  briefcase: "M2.5 5.5h11v7.5h-11zM6 5.5v-2.5h4v2.5M2.5 9h11",
  check: "M3.5 8.5 6.5 11.5 12.5 4.8",
  alert: "M8 2.3 14.3 13H1.7zM8 6.3v3M8 11.2v.1",
  reply: "M6 4 2.5 7.5 6 11M2.5 7.5h7a4 4 0 0 1 4 4V13",
  people: "M6 3a2.3 2.3 0 1 1 0 4.6A2.3 2.3 0 0 1 6 3zM1.8 13c0-2.3 1.7-3.7 4.2-3.7s4.2 1.4 4.2 3.7M10.5 3.2a2.2 2.2 0 0 1 0 4.2M12 9.6c1.4.5 2.2 1.7 2.2 3.4",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 14, width = 1.3 }: { name: IconName; size?: number; width?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

/** The burst used in status pills. */
export function Burst() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" aria-hidden="true">
      <path d="M6 1v2M6 9v2M1 6h2M9 6h2M2.5 2.5l1.3 1.3M8.2 8.2l1.3 1.3M9.5 2.5 8.2 3.8M3.8 8.2 2.5 9.5" />
    </svg>
  );
}

/** The app mark: applications going out, one answered. */
export function Mark({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 44 44" aria-hidden="true">
      <rect width="44" height="44" rx="9" fill="#0b0a0c" />
      <rect x="10" y="24" width="6" height="10" rx="2" fill="#6f6b76" />
      <rect x="19" y="18" width="6" height="16" rx="2" fill="#b9b5bd" />
      <rect x="28" y="10" width="6" height="24" rx="2" fill="#fff" />
    </svg>
  );
}

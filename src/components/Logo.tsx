// Marca Din Din: letras monolinha, pingos do i viram moedas.
export function Wordmark({ width = 132 }: { width?: number }) {
  return (
    <svg viewBox="-6 6 322 106" role="img" aria-label="Din Din" style={{ width, display: "block" }}>
      <g fill="none" stroke="currentColor" strokeWidth="14" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="24" cy="76" r="17" />
        <path d="M41 37V93M67 59V93M93 93V76a17 17 0 0 1 34 0V93" />
        <circle cx="192" cy="76" r="17" />
        <path d="M209 37V93M235 59V93M261 93V76a17 17 0 0 1 34 0V93" />
      </g>
      <g stroke="currentColor" strokeWidth="3.5" fill="#d4f53c">
        <circle cx="67" cy="34" r="10.5" />
        <ellipse cx="239" cy="29" rx="10.5" ry="9" transform="rotate(-24 239 29)" />
      </g>
      <g fill="none" stroke="#d4f53c" strokeWidth="4" strokeLinecap="round">
        <path d="M256 17l6-6M259 30h8M254 41l6 4" />
      </g>
    </svg>
  );
}

export function AppIcon({ size = 40 }: { size?: number }) {
  return (
    <svg viewBox="0 0 120 120" aria-hidden="true" style={{ width: size, height: size, flex: "none" }}>
      <rect width="120" height="120" rx="34" fill="#10130a" />
      <g fill="none" stroke="#f3f5ee" strokeWidth="17" strokeLinecap="round">
        <circle cx="46" cy="70" r="19" />
        <path d="M65 34V89" />
      </g>
      <ellipse cx="88" cy="33" rx="11" ry="9.5" transform="rotate(-24 88 33)" fill="#d4f53c" />
      <g fill="none" stroke="#d4f53c" strokeWidth="4.5" strokeLinecap="round">
        <path d="M102 19l5-5M105 33h7M101 46l5 4" />
      </g>
    </svg>
  );
}

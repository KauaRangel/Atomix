import Link from "next/link";

export function SiteLogo() {
  return (
    <Link href="/" className="logo" aria-label="Atomix, ir para o início">
      <svg
        className="logo-mark"
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
      >
        <circle cx="16" cy="16" r="4" fill="currentColor" />
        <ellipse
          cx="16"
          cy="16"
          rx="12"
          ry="5.5"
          stroke="currentColor"
          strokeWidth="1.6"
        />
        <ellipse
          cx="16"
          cy="16"
          rx="12"
          ry="5.5"
          stroke="currentColor"
          strokeWidth="1.6"
          transform="rotate(60 16 16)"
        />
      </svg>
      <span className="logo-word">Atomix</span>
    </Link>
  );
}

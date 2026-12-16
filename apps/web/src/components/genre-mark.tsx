import type { CSSProperties } from "react";
import { resolveGenreVisual, type GenreIconId } from "@/lib/genre-visuals";

type GenreMarkProps = {
  genreId: number;
  genreName: string;
};

function GenreGlyph({ icon }: { icon: GenreIconId }) {
  const common = {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    "aria-hidden": true as const,
  };

  switch (icon) {
    case "swords":
      return (
        <svg {...common}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M14.5 17.5 3 6V3h3l11.5 11.5" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M13 19l6-6M16 16l4 4M9 5l6 6" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M9.5 6.5 3 13v3h3l6.5-6.5" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M11 5 5 11M8 8 4 4" />
        </svg>
      );
    case "compass":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8.2" />
          <path strokeLinecap="round" strokeLinejoin="round" d="m14.8 9.2-1.6 4.6-4.6 1.6 1.6-4.6 4.6-1.6Z" />
        </svg>
      );
    case "laugh":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8.2" />
          <path strokeLinecap="round" d="M8.2 10.2h.01M15.8 10.2h.01" />
          <path strokeLinecap="round" d="M8.4 14.2c1.1 1.4 2.3 2.1 3.6 2.1s2.5-.7 3.6-2.1" />
        </svg>
      );
    case "ghost":
      return (
        <svg {...common}>
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M6 19.2V11a6 6 0 0 1 12 0v8.2c0 .7-.8 1.1-1.3.6L15 17.8l-1.7 1.9a.9.9 0 0 1-1.3 0L10.3 17.8 8.6 19.7c-.5.5-1.3.2-1.3-.5H6Z"
          />
          <path strokeLinecap="round" d="M9.4 11.2h.01M14.6 11.2h.01" />
        </svg>
      );
    case "heart":
      return (
        <svg {...common}>
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M12 19.2s-6.8-4.1-6.8-9.1A3.7 3.7 0 0 1 12 7.6a3.7 3.7 0 0 1 6.8 2.5c0 5-6.8 9.1-6.8 9.1Z"
          />
        </svg>
      );
    case "orbit":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="2.2" />
          <ellipse cx="12" cy="12" rx="9" ry="4.2" transform="rotate(-28 12 12)" />
          <ellipse cx="12" cy="12" rx="9" ry="4.2" transform="rotate(48 12 12)" />
        </svg>
      );
    case "theater":
      return (
        <svg {...common}>
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M4.5 8.5c1.8-1.5 3.7-2.3 5.7-2.3 1.4 0 2.5.4 3.3 1.1.8-.7 1.9-1.1 3.3-1.1 2 0 3.9.8 5.7 2.3v7.2c-1.8 1.5-3.7 2.3-5.7 2.3-1.4 0-2.5-.4-3.3-1.1-.8.7-1.9 1.1-3.3 1.1-2 0-3.9-.8-5.7-2.3V8.5Z"
          />
          <path strokeLinecap="round" d="M8.2 11.2h.01M15.8 11.2h.01" />
          <path strokeLinecap="round" d="M7.8 14.4c.8.7 1.7 1 2.6 1M13.6 15.4c.9 0 1.8-.3 2.6-1" />
        </svg>
      );
    case "wand":
      return (
        <svg {...common}>
          <path strokeLinecap="round" d="m15.2 4.8.7 1.7 1.7.7-1.7.7-.7 1.7-.7-1.7-1.7-.7 1.7-.7.7-1.7Z" />
          <path strokeLinecap="round" d="m4.5 19.5 8.2-8.2" />
          <path strokeLinecap="round" d="M18.8 11.5v2M20.5 14.8h-2M7.5 6.5v2M9.2 9.8h-2" />
        </svg>
      );
    case "search":
      return (
        <svg {...common}>
          <circle cx="11" cy="11" r="6.5" />
          <path strokeLinecap="round" d="m16.2 16.2 4 4" />
        </svg>
      );
    case "clapperboard":
      return (
        <svg {...common}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 9.5h15v9.2a1.5 1.5 0 0 1-1.5 1.5h-12a1.5 1.5 0 0 1-1.5-1.5V9.5Z" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 9.5 7.2 4.8h12.8L17 9.5" />
          <path strokeLinecap="round" d="m8.2 4.9 1.8 4.6M12.2 4.9l1.8 4.6" />
        </svg>
      );
    case "fingerprint":
      return (
        <svg {...common}>
          <path strokeLinecap="round" d="M12 20.2v-5.4a2.4 2.4 0 0 0-4.8 0" />
          <path strokeLinecap="round" d="M7.2 18.4a6 6 0 0 1-1.4-3.9V12a6.2 6.2 0 0 1 12.4 0v1.2" />
          <path strokeLinecap="round" d="M16.8 18.2a4.8 4.8 0 0 0 .8-2.6v-2.4a5.6 5.6 0 0 0-11.2 0" />
        </svg>
      );
    case "book":
      return (
        <svg {...common}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M5 5.5h5.2A3.3 3.3 0 0 1 13.5 8.8V19a2.4 2.4 0 0 0-2.4-2.4H5V5.5Z" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 5.5h-5.2A3.3 3.3 0 0 0 10.5 8.8V19a2.4 2.4 0 0 1 2.4-2.4H19V5.5Z" />
        </svg>
      );
    case "users":
      return (
        <svg {...common}>
          <circle cx="9" cy="9" r="2.8" />
          <circle cx="16.2" cy="10.2" r="2.2" />
          <path strokeLinecap="round" d="M3.8 18.5c.7-2.6 2.7-4 5.2-4s4.5 1.4 5.2 4" />
          <path strokeLinecap="round" d="M14.2 14.8c1.7-.3 3.3.4 4.2 2.2" />
        </svg>
      );
    case "landmark":
      return (
        <svg {...common}>
          <path strokeLinecap="round" d="M4.5 19.5h15" />
          <path strokeLinecap="round" strokeLinejoin="round" d="m5.5 9.5 6.5-5 6.5 5" />
          <path strokeLinecap="round" d="M7.2 19.5V11M12 19.5V11M16.8 19.5V11" />
        </svg>
      );
    case "music":
      return (
        <svg {...common}>
          <circle cx="8.2" cy="16.8" r="2.6" />
          <circle cx="17" cy="14.8" r="2.6" />
          <path strokeLinecap="round" d="M10.8 16.8V6.5l8.8-1.7v10" />
        </svg>
      );
    case "eye":
      return (
        <svg {...common}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M2.8 12S6.2 6.8 12 6.8 21.2 12 21.2 12s-3.4 5.2-9.2 5.2S2.8 12 2.8 12Z" />
          <circle cx="12" cy="12" r="2.4" />
        </svg>
      );
    case "shield":
      return (
        <svg {...common}>
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M12 3.8 19.2 6.5v5.2c0 4.4-2.9 7.4-7.2 8.7-4.3-1.3-7.2-4.3-7.2-8.7V6.5L12 3.8Z"
          />
        </svg>
      );
    case "hat":
      return (
        <svg {...common}>
          <path strokeLinecap="round" d="M3.5 15.2h17" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M6.2 15.2c.4-3.4 2.5-5.8 5.8-5.8s5.4 2.4 5.8 5.8" />
          <path strokeLinecap="round" d="M9.2 9.4c.7-.8 1.7-1.3 2.8-1.3s2.1.5 2.8 1.3" />
        </svg>
      );
    case "tv":
      return (
        <svg {...common}>
          <rect x="3.5" y="6.5" width="17" height="11.5" rx="1.8" />
          <path strokeLinecap="round" d="m9 3.8 3 2.7 3-2.7M8.5 20.2h7" />
        </svg>
      );
    case "tag":
    default:
      return (
        <svg {...common}>
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M4.5 12.2V5.8A1.3 1.3 0 0 1 5.8 4.5h6.4c.3 0 .7.1.9.4l6.4 6.4a1.3 1.3 0 0 1 0 1.8l-5.1 5.1a1.3 1.3 0 0 1-1.8 0l-6.4-6.4a1.3 1.3 0 0 1-.4-.9Z"
          />
          <circle cx="9" cy="9" r="1.1" fill="currentColor" stroke="none" />
        </svg>
      );
  }
}

export function GenreMark({ genreId, genreName }: GenreMarkProps) {
  const visual = resolveGenreVisual(genreId, genreName);
  return (
    <span
      className="genre-mark"
      style={{ "--genre-color": visual.color } as CSSProperties}
      title={genreName}
    >
      <GenreGlyph icon={visual.icon} />
    </span>
  );
}

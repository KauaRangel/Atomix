const NAMES: Record<string, string> = {
  oscar: "Oscar",
  "golden-globe-film": "Globo de Ouro",
  "bafta-film": "BAFTA de cinema",
  cannes: "Festival de Cannes",
  venice: "Festival de Veneza",
  berlin: "Festival de Berlim",
  "critics-choice-film": "Critics Choice",
  "sag-film": "SAG de cinema",
  spirit: "Independent Spirit Awards",
  annie: "Annie Awards",
  emmy: "Emmy",
  "golden-globe-tv": "Globo de Ouro de televisão",
  "bafta-tv": "BAFTA de televisão",
  "critics-choice-tv": "Critics Choice de televisão",
  "sag-tv": "SAG de televisão",
};

/** Imagens locais dos troféus (sem URLs externas). */
const AWARD_IMAGES: Record<string, string> = {
  oscar: "/awards/oscar.svg",
  "golden-globe-film": "/awards/golden-globe.svg",
  "golden-globe-tv": "/awards/golden-globe.svg",
  "bafta-film": "/awards/bafta.svg",
  "bafta-tv": "/awards/bafta.svg",
  cannes: "/awards/cannes.svg",
  venice: "/awards/venice.svg",
  berlin: "/awards/berlin.svg",
  "critics-choice-film": "/awards/critics-choice.svg",
  "critics-choice-tv": "/awards/critics-choice.svg",
  "sag-film": "/awards/sag.svg",
  "sag-tv": "/awards/sag.svg",
  spirit: "/awards/spirit.svg",
  annie: "/awards/annie.svg",
  emmy: "/awards/emmy.svg",
};

export function awardLabel(id: string) {
  return NAMES[id] ?? "Premiação";
}

export function AwardMark({ id }: { id: string }) {
  const src = AWARD_IMAGES[id];
  if (src) {
    return (
      <span className="award-mark-badge">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="award-mark-image" src={src} alt="" />
      </span>
    );
  }
  return (
    <span className="award-mark-badge is-fallback">
      <svg className="award-mark" viewBox="0 0 32 32" aria-hidden="true">
        <g fill="none" stroke="#e8eef6" strokeWidth="1.6">
          <circle cx="16" cy="16" r="8" />
          <path d="M16 10v4l3 2" />
        </g>
      </svg>
    </span>
  );
}

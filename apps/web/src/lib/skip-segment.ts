export type SkipKind = "intro" | "credits" | "recap";

export type SkipMode = "manual" | "immediate" | "countdown";

export function skipMode(value: unknown, legacyAuto = false): SkipMode {
  if (value === "manual" || value === "immediate" || value === "countdown") {
    return value;
  }
  return legacyAuto ? "immediate" : "manual";
}

export function skipPresentation(type: SkipKind, mode: SkipMode, hasNext: boolean) {
  if (type === "recap") {
    return { visible: true, label: "Pular resumo", countdown: false, action: "seek" as const, seconds: 0 };
  }
  if (type === "credits") {
    return {
      visible: hasNext && mode !== "immediate",
      label: "Próximo episódio",
      countdown: hasNext && mode === "countdown",
      action: "next" as const,
      seconds: 0,
    };
  }
  return {
    visible: mode !== "immediate",
    label: "Pular intro",
    countdown: mode === "countdown",
    action: "seek" as const,
    seconds: 0,
  };
}

export type SkipSegment = {
  id: string;
  type: SkipKind;
  startMs: number;
  endMs: number;
};

const LABEL: Record<SkipKind, string> = {
  intro: "Pular intro",
  credits: "Pular créditos",
  recap: "Pular resumo",
};

export function activeSkip(
  segments: SkipSegment[],
  positionSeconds: number,
  skippedIds: ReadonlySet<string>,
) {
  const positionMs = positionSeconds * 1000;
  const active = segments.find(
    (segment) =>
      !skippedIds.has(segment.id) &&
      positionMs >= segment.startMs &&
      positionMs < segment.endMs - 400,
  );
  if (!active) {
    return null;
  }
  return {
    id: active.id,
    type: active.type,
    label: LABEL[active.type],
    seekToSeconds: active.endMs / 1000,
  };
}

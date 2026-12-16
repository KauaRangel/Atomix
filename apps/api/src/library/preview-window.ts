export function clipStartSeconds(duration: number | null, windowSeconds: number) {
  const span = Math.min(180, Math.max(8, Math.round(windowSeconds)));
  // Sem duração (comum em addon/HTTP): começar no início — seek em 60s
  // costuma falhar em HLS/CDN sem Range confiável.
  if (duration == null || !Number.isFinite(duration) || duration <= 0) {
    return { start: 0, span };
  }
  if (duration <= span + 20) {
    return { start: 0, span: Math.max(8, Math.floor(duration)) };
  }
  const preferred = Math.min(180, Math.max(45, Math.round(duration * 0.12)));
  const start = Math.min(preferred, Math.max(0, Math.floor(duration - span - 5)));
  return { start, span };
}

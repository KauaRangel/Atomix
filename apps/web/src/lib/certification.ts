export type CertificationTone = "livre" | "10" | "12" | "14" | "16" | "18";

const TONES = new Set<CertificationTone>(["10", "12", "14", "16", "18"]);

export function certificationTone(value: string | null | undefined): CertificationTone | null {
  const raw = (value ?? "").trim().toLowerCase();
  if (!raw) {
    return null;
  }
  if (raw === "l" || raw === "livre" || raw === "al") {
    return "livre";
  }
  const age = raw.match(/\d{1,2}/)?.[0];
  if (age && TONES.has(age as CertificationTone)) {
    return age as CertificationTone;
  }
  return null;
}

/** Rótulo de UI no estilo BR (ex.: A16). Não altera o valor salvo na API. */
export function formatCertificationLabel(value: string | null | undefined): string {
  const raw = (value ?? "").trim();
  if (!raw) {
    return "";
  }
  const tone = certificationTone(raw);
  if (tone === "livre") {
    return "L";
  }
  if (tone) {
    return `A${tone}`;
  }
  return raw;
}

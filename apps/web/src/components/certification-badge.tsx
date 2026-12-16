import { certificationTone, formatCertificationLabel } from "@/lib/certification";

export function CertificationBadge({ value }: { value: string }) {
  const tone = certificationTone(value);
  const label = formatCertificationLabel(value);
  const ageHint =
    tone && tone !== "livre" ? `Classificação indicativa ${tone} anos` : "Classificação indicativa Livre";
  return (
    <span
      className={tone ? `hero-cert is-${tone}` : "hero-cert"}
      aria-label={label ? ageHint : undefined}
    >
      {label || value}
    </span>
  );
}

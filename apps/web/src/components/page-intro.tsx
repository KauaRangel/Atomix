"use client";

import { InfoTip } from "@/components/info-tip";

type PageIntroProps = {
  title: string;
  /** Texto auxiliar — aparece no ícone de info, não como parágrafo fixo. */
  description?: string;
};

export function PageIntro({ title, description }: PageIntroProps) {
  return (
    <header className="page-intro">
      <div className="heading-with-tip page-intro-title">
        <h1>{title}</h1>
        {description ? <InfoTip text={description} label={`Sobre: ${title}`} /> : null}
      </div>
    </header>
  );
}

import type { Metadata } from "next";
import { PageIntro } from "@/components/page-intro";

export const metadata: Metadata = {
  title: "Minha biblioteca",
};

export default function BibliotecaPage() {
  return (
    <div className="page">
      <PageIntro
        title="Minha biblioteca"
        description="A biblioteca local ainda não foi implementada. Quando existir, esta página listará os arquivos e pastas da sua coleção."
      />
      <section className="placeholder-panel">
        <h2>Nada para mostrar ainda</h2>
        <p className="empty-note">
          Não há pastas conectadas, scanner de mídia nem progresso de
          reprodução nesta etapa.
        </p>
      </section>
    </div>
  );
}

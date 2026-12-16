import type { Metadata } from "next";
import { Suspense } from "react";
import { TitleDetailsView } from "@/components/title-details";

export const metadata: Metadata = {
  title: "Filme",
};

export default function FilmeDetalhePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <div className="page page-movie-details">
      <Suspense fallback={<p className="empty-note">Carregando título…</p>}>
        <FilmeDetalhe params={params} />
      </Suspense>
    </div>
  );
}

async function FilmeDetalhe({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <TitleDetailsView type="movie" id={Number(id)} />;
}

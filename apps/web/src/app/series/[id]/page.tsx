import type { Metadata } from "next";
import { Suspense } from "react";
import { TitleDetailsView } from "@/components/title-details";

export const metadata: Metadata = {
  title: "Série",
};

export default function SerieDetalhePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <div className="page page-series-details">
      <Suspense fallback={<p className="empty-note">Carregando título…</p>}>
        <SerieDetalhe params={params} />
      </Suspense>
    </div>
  );
}

async function SerieDetalhe({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <TitleDetailsView type="series" id={Number(id)} />;
}

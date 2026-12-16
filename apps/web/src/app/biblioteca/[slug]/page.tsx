import { Suspense } from "react";
import { LibraryCatalog } from "@/components/library-catalog";

export default function BibliotecaPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  return (
    <div className="page">
      <Suspense fallback={<p className="empty-note">Carregando biblioteca…</p>}>
        <BibliotecaBody params={params} />
      </Suspense>
    </div>
  );
}

async function BibliotecaBody({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  return <LibraryCatalog slug={slug} />;
}

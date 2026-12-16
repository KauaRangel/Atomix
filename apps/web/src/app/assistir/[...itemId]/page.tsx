import type { Metadata } from "next";
import { Suspense } from "react";
import { PlaybackPlayer } from "@/components/playback-player";

export const metadata: Metadata = {
  title: "Assistir",
};

export default function AssistirPage({
  params,
}: {
  params: Promise<{ itemId: string[] }>;
}) {
  return (
    <div className="page page-player">
      <Suspense fallback={<p className="empty-note">Carregando reprodução…</p>}>
        <AssistirBody params={params} />
      </Suspense>
    </div>
  );
}

async function AssistirBody({
  params,
}: {
  params: Promise<{ itemId: string[] }>;
}) {
  const { itemId } = await params;
  return <PlaybackPlayer itemId={itemId.join("/")} />;
}

"use client";

import { useState } from "react";
import { DownloadSourcesModal } from "@/components/download-sources-modal";
import { DownloadIcon } from "@/components/icons";

export function DownloadButton({
  itemId,
  kind,
  episodeTitle,
}: {
  itemId: string;
  kind: "movie" | "episode";
  episodeTitle?: string;
}) {
  const [open, setOpen] = useState(false);
  const label = kind === "movie" ? "Baixar filme" : "Baixar episódio";

  const className =
    kind === "movie" ? "favorite-button is-download" : "episode-download";

  return (
    <>
      <button
        type="button"
        className={className}
        aria-label={label}
        title={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setOpen(true);
        }}
      >
        <DownloadIcon />
      </button>
      {open ? (
        <DownloadSourcesModal
          itemId={itemId}
          kind={kind}
          episodeTitle={episodeTitle}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

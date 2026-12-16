"use client";

import { useEffect } from "react";
import { usePlayback } from "@/components/playback-provider";

export function PlaybackPlayer({ itemId }: { itemId: string }) {
  const { watch, clear } = usePlayback();

  useEffect(() => {
    watch(
      {
        itemId,
        afterClose: () => window.history.back(),
      },
      { fullscreen: false },
    );
    return () => clear();
  }, [clear, itemId, watch]);

  return null;
}

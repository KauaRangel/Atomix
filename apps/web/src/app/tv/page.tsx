import type { Metadata } from "next";
import { LiveTvPage } from "@/components/live-tv-page";

export const metadata: Metadata = {
  title: "TV ao Vivo",
};

export default function TvPage() {
  return (
    <div className="page">
      <LiveTvPage />
    </div>
  );
}

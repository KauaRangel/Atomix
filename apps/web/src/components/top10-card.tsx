import { Card, type CardProps } from "@/components/card";

export type Top10CardProps = CardProps & {
  rank: number;
};

export function Top10Card({ rank, item, preview = false, orientation = "vertical" }: Top10CardProps) {
  const digits = String(rank).length;
  return (
    <article className={`top10-card${orientation === "horizontal" ? " is-horizontal" : ""} top10-card-digits-${digits}`}>
      <span className={`top10-rank${rank === 1 ? " is-one" : ""}`} aria-hidden="true">
        {rank}
      </span>
      {preview ? null : <span className="sr-only">Posição {rank}</span>}
      <Card item={item} orientation={orientation} preview={preview} />
    </article>
  );
}

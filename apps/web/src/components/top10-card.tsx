import { Card, type CardProps } from "@/components/card";

export type Top10CardProps = CardProps & {
  rank: number;
};

export function Top10Card({ rank, item, orientation = "vertical" }: Top10CardProps) {
  return (
    <article className={`top10-card top10-card-${orientation}`}>
      <span className="top10-rank" aria-hidden="true">
        {rank}
      </span>
      <span className="sr-only">Posição {rank}</span>
      <Card item={item} orientation={orientation} />
    </article>
  );
}

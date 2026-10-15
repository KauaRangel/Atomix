import Image from "next/image";
import type { CatalogItem } from "@/lib/catalog";

export type CardProps = {
  item: CatalogItem;
  orientation?: "vertical" | "horizontal";
};

export function Card({ item, orientation = "vertical" }: CardProps) {
  const imageUrl =
    orientation === "horizontal" ? item.landscapeUrl : item.posterUrl;
  const meta = [item.year, item.rating ? `${item.rating.toFixed(1)}` : null]
    .filter(Boolean)
    .join(" · ");

  return (
    <article className={`media-card media-card-${orientation}`}>
      <div className="media-card-image">
        {imageUrl ? (
          <Image
            src={imageUrl}
            alt=""
            fill
            sizes={
              orientation === "horizontal"
                ? "(max-width: 700px) 70vw, 280px"
                : "(max-width: 700px) 45vw, 180px"
            }
          />
        ) : (
          <div className="media-card-fallback" aria-hidden="true">
            {item.title.slice(0, 1)}
          </div>
        )}
      </div>
      <div className="media-card-body">
        <h3>{item.title}</h3>
        {meta ? <p>{meta}</p> : null}
      </div>
    </article>
  );
}

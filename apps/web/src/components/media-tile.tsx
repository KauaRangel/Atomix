import type { DemoTitle } from "@/lib/demo-content";

type MediaTileProps = {
  item: DemoTitle;
};

export function MediaTile({ item }: MediaTileProps) {
  return (
    <article className="media-tile">
      <div className="media-poster" style={{ backgroundColor: item.tone }}>
        <span aria-hidden="true">{item.title.slice(0, 1)}</span>
      </div>
      <h3>{item.title}</h3>
      <p>{item.year}</p>
    </article>
  );
}

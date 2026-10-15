import { MediaTile } from "@/components/media-tile";
import type { DemoTitle } from "@/lib/demo-content";

type ContentRowProps = {
  id: string;
  title: string;
  description?: string;
  items: DemoTitle[];
};

export function ContentRow({ id, title, description, items }: ContentRowProps) {
  return (
    <section className="content-row" aria-labelledby={`${id}-heading`}>
      <div className="section-heading">
        <h2 id={`${id}-heading`}>{title}</h2>
        {description ? <p>{description}</p> : null}
      </div>
      <div className="tile-row">
        {items.map((item) => (
          <MediaTile key={item.id} item={item} />
        ))}
      </div>
    </section>
  );
}

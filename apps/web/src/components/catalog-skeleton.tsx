export function HeroSkeleton() {
  return (
    <div className="hero-banner skeleton" aria-hidden="true" />
  );
}

export function ShelfSkeleton({
  orientation = "vertical",
  count = 6,
}: {
  orientation?: "vertical" | "horizontal";
  count?: number;
}) {
  return (
    <section className="shelf" aria-hidden="true">
      <div className="shelf-header">
        <span className="skeleton skeleton-line" />
      </div>
      <div className={`shelf-track shelf-track-${orientation}`}>
        {Array.from({ length: count }, (_, index) => (
          <div key={index} className={`media-card media-card-${orientation}`}>
            <div className="media-card-image skeleton" />
          </div>
        ))}
      </div>
    </section>
  );
}

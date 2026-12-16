export type FilterProps = {
  label: string;
  selected?: boolean;
  variant?: "rectangle" | "circle";
  imageUrl?: string | null;
  onSelect?: () => void;
};

export function Filter({
  label,
  selected = false,
  variant = "rectangle",
  imageUrl,
  onSelect,
}: FilterProps) {
  return (
    <button
      type="button"
      className={`filter-chip filter-${variant}${selected ? " is-selected" : ""}`}
      aria-pressed={onSelect ? selected : undefined}
      aria-label={label}
      onClick={onSelect}
    >
      {imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="filter-image" src={imageUrl} alt="" />
      ) : (
        <span className="filter-mark" aria-hidden="true" />
      )}
    </button>
  );
}

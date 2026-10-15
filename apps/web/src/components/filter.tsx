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
      aria-pressed={selected}
      onClick={onSelect}
    >
      {imageUrl ? (
        <span
          className="filter-image"
          style={{ backgroundImage: `url(${imageUrl})` }}
        />
      ) : (
        <span className="filter-mark" aria-hidden="true">
          {label.slice(0, 1)}
        </span>
      )}
      <span>{label}</span>
    </button>
  );
}

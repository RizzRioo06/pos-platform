import { Grid2X2, List } from "lucide-react";

export type MenuViewMode = "grid" | "list";

interface MenuViewToggleProps {
  value: MenuViewMode;
  onChange: (value: MenuViewMode) => void;
}

export function MenuViewToggle({ value, onChange }: MenuViewToggleProps) {
  return (
    <div className="inline-flex shrink-0 rounded-lg border border-border bg-card p-1">
      <button
        type="button"
        onClick={() => onChange("grid")}
        className={`flex h-8 w-8 items-center justify-center rounded-md transition-colors ${
          value === "grid" ? "bg-primary text-primary-foreground" : "text-muted-foreground"
        }`}
        aria-label="Grid view"
        title="Grid view"
      >
        <Grid2X2 className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={() => onChange("list")}
        className={`flex h-8 w-8 items-center justify-center rounded-md transition-colors ${
          value === "list" ? "bg-primary text-primary-foreground" : "text-muted-foreground"
        }`}
        aria-label="List view"
        title="List view"
      >
        <List className="h-4 w-4" />
      </button>
    </div>
  );
}

import { Button } from "../../../shared/ui/Button";
import { Checkbox, Input, Select } from "../../../shared/ui/Fields";
import { defaultFilters, type CatalogFilters } from "../lib/catalogBulk";

export function MoreCatalogFilters({
  value,
  onChange,
}: {
  value: CatalogFilters;
  onChange: (value: CatalogFilters) => void;
}) {
  const count = Object.entries(defaultFilters).filter(
    ([k, v]) => value[k as keyof CatalogFilters] !== v,
  ).length;
  return (
    <details className="rounded-lg border border-border bg-card text-sm">
      <summary className="cursor-pointer px-4 py-2 font-medium">
        More filters {count > 0 && "(" + count + ")"} {value.archived && " · Archived items"}
      </summary>
      <div className="space-y-3 px-4 pb-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <label>
            Catalog
            <Select
              value={value.archived ? "archived" : "active"}
              onChange={(e) => onChange({ ...value, archived: e.target.value === "archived" })}
            >
              <option value="active">Active</option>
              <option value="archived">Archived</option>
            </Select>
          </label>
          <label>
            Type
            <Select
              value={value.variant}
              onChange={(e) => onChange({ ...value, variant: e.target.value })}
            >
              <option value="all">All items</option>
              <option value="variants">Variants</option>
              <option value="single">Without variants</option>
            </Select>
          </label>
          {(["min", "max"] as const).map((k) => (
            <label key={k}>
              {k === "min" ? "Min price" : "Max price"}
              <Input
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                value={value[k]}
                onChange={(e) => onChange({ ...value, [k]: e.target.value })}
              />
            </label>
          ))}
        </div>
        {value.min && value.max && Number(value.min) > Number(value.max) && (
          <p role="alert" className="text-destructive">
            Minimum price exceeds maximum price.
          </p>
        )}
        <div className="flex flex-wrap items-center gap-4">
          {(
            [
              ["missingImage", "Missing image"],
              ["missingSku", "Missing SKU"],
              ["missingBarcode", "Missing barcode"],
            ] as const
          ).map(([k, label]) => (
            <label key={k} className="flex items-center gap-2">
              <Checkbox
                checked={value[k]}
                onChange={(e) => onChange({ ...value, [k]: e.target.checked })}
              />
              {label}
            </label>
          ))}
          <Button variant="ghost" size="sm" onClick={() => onChange(defaultFilters)}>
            Reset extra filters
          </Button>
        </div>
      </div>
    </details>
  );
}

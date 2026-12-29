import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import type { Profitability, ReportInsights } from "../../../api/reportApi";
import { analyzeProfitability, sections, type Section } from "../lib/profitability";

const pageSize = 25;
const button =
  "rounded-lg border border-border px-3 py-2 text-sm hover:bg-muted aria-pressed:bg-primary aria-pressed:text-primary-foreground";

export function ProfitabilityPanel({
  data,
  report,
  timestamp,
}: {
  data: Profitability;
  report: ReportInsights;
  timestamp: string;
}) {
  const [section, setSection] = useState<Section>(() =>
    data.merchandise.length
      ? "merchandise"
      : data.history?.dishes.length
        ? "kitchen"
        : data.recipes.length
          ? "recipes"
          : data.supplierCosts.length
            ? "supplierCosts"
            : "expenses",
  );
  const [search, setSearch] = useState("");
  const [flagged, setFlagged] = useState(false);
  const [limit, setLimit] = useState(pageSize);
  const analysis = useMemo(
    () => analyzeProfitability(section, data, report, timestamp),
    [section, data, report, timestamp],
  );
  const query = search.trim().toLowerCase();
  const matches = analysis.rows.filter(
    (row) =>
      (!flagged || row.flag) &&
      (!query || (row.name + " " + row.detail).toLowerCase().includes(query)),
  );
  const count = analysis.rows.filter((row) => row.flag).length;
  return (
    <details className="min-w-0 border-t border-border pt-3">
      <summary className="cursor-pointer font-medium">Profitability and costs</summary>
      <div className="mt-4 space-y-3 text-sm">
        <div className="flex flex-wrap gap-2">
          {(Object.keys(sections) as Section[])
            .filter((key) => data.history || !["kitchen", "usage", "comparison"].includes(key))
            .map((key) => (
              <button
                key={key}
                type="button"
                className={button}
                aria-pressed={key === section}
                onClick={() => {
                  setSection(key);
                  setFlagged(false);
                  setSearch("");
                  setLimit(pageSize);
                }}
              >
                {sections[key]}
              </button>
            ))}
        </div>
        <div className="space-y-1 rounded-lg bg-muted/50 p-4">
          <h4 className="font-semibold tabular-nums">{analysis.summary}</h4>
          <p className="text-xs text-muted-foreground">{analysis.note}</p>
          <Link className="inline-block text-primary underline" to={analysis.link}>
            {analysis.action}
          </Link>
        </div>
        {analysis.rows.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              aria-label="Search profitability"
              className="min-w-0 flex-1 basis-48 rounded-lg border border-border bg-background px-3 py-2"
              placeholder={"Search " + sections[section].toLowerCase()}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setLimit(pageSize);
              }}
            />
            <button
              type="button"
              className={button}
              aria-pressed={flagged}
              onClick={() => {
                setFlagged(!flagged);
                setLimit(pageSize);
              }}
            >
              Needs review · {count}
            </button>
          </div>
        )}
        {!matches.length && (
          <p role="status" className="py-3 text-muted-foreground">
            {analysis.rows.length ? "No matching entries." : "No entries for this view."}
          </p>
        )}
        <div className="divide-y divide-border">
          {matches.slice(0, limit).map((row, index) => (
            <div
              className="grid items-center gap-3 py-3 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,3fr)]"
              key={index}
            >
              <div className="min-w-0 break-words">
                <p className="font-medium">{row.name}</p>
                <p className="text-xs text-muted-foreground">{row.detail}</p>
                {row.flag && (
                  <p className="mt-1 text-xs font-medium text-destructive">{row.flag}</p>
                )}
                {row.link && (
                  <Link className="text-xs text-primary underline" to={row.link}>
                    {section === "supplierCosts" ? "Delivery history" : "Review records"}
                  </Link>
                )}
              </div>
              <dl className="grid grid-cols-2 gap-3 tabular-nums sm:grid-cols-4">
                {row.fields.map(([title, value]) => (
                  <div className="min-w-0 break-words" key={title}>
                    <dt className="text-xs text-muted-foreground">{title}</dt>
                    <dd className="font-medium">{value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
        {limit < matches.length && (
          <button className={button} type="button" onClick={() => setLimit((n) => n + pageSize)}>
            Show more
          </button>
        )}
      </div>
    </details>
  );
}

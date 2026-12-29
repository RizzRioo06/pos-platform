import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { api } from "../../../api/client";
import type { ApiResponse } from "../../../types/api";
import { getErrorMessage } from "../../../utils/errors";

type Choice = { key: string; name: string; count: number; preset: string };
const endpoint = "/api/v1/demo/catalogs";

export function DemoCatalogCard() {
  const [choices, setChoices] = useState<Choice[]>([]);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    api
      .get<ApiResponse<Choice[]>>(endpoint, { signal: controller.signal })
      .then((response) => setChoices(response.data.data))
      .catch((error) => {
        if (!controller.signal.aborted)
          setMessage(getErrorMessage(error, "Unable to load demo catalogs"));
      });
    return () => controller.abort();
  }, []);
  const add = async (catalog: string) => {
    setBusy(catalog);
    setMessage("");
    try {
      const result = await api.post<ApiResponse<{ created: number; skipped: number }>>(endpoint, {
        catalog,
      });
      const { created, skipped } = result.data.data;
      setMessage(String(created) + " added, " + skipped + " already present.");
    } catch (error) {
      setMessage(getErrorMessage(error, "Could not add sample items"));
    } finally {
      setBusy("");
    }
  };
  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-5">
      <h2 className="font-semibold">Demo catalogs</h2>
      <p className="text-sm text-muted-foreground">
        Add fictional products and illustrations to this demo. Existing items, counts and shop
        settings stay as they are. Choose the storefront style separately.
      </p>
      <div className="flex flex-wrap gap-2">
        {choices.map((choice) => (
          <button
            key={choice.key}
            type="button"
            disabled={!!busy}
            onClick={() => void add(choice.key)}
            className="rounded-lg border border-border px-3 py-2 text-sm hover:bg-muted disabled:opacity-60"
          >
            {busy === choice.key ? "Adding…" : "Add " + choice.name + " (" + choice.count + ")"}
          </button>
        ))}
      </div>
      <p role="status" className="text-sm">
        {message}{" "}
        <Link className="font-medium text-primary" to="/admin/menu">
          View catalog
        </Link>
      </p>
    </section>
  );
}

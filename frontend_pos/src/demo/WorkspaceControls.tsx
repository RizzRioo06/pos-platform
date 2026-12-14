import { useEffect, useState, useRef } from "react";
import type { RuntimeInfo } from "./context";

export function WorkspaceControls({
  workspace,
  onUnavailable,
}: {
  workspace: NonNullable<RuntimeInfo["workspace"]>;
  onUnavailable: () => void;
}) {
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const lastActivity = useRef(0);
  useEffect(() => {
    const activity = (event: Event) => {
      if (!event.isTrusted || Date.now() - lastActivity.current < 60000) return;
      lastActivity.current = Date.now();
      void fetch("/__workspace/activity", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      })
        .then((response) => {
          if ([403, 410].includes(response.status)) onUnavailable();
        })
        .catch(() => {});
    };
    window.addEventListener("pointerdown", activity);
    window.addEventListener("keydown", activity);
    const interval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      window.removeEventListener("pointerdown", activity);
      window.removeEventListener("keydown", activity);
      window.clearInterval(interval);
    };
  }, [onUnavailable]);
  const remaining = Math.max(
    0,
    Math.ceil((Math.min(workspace.idleExpiresAt, workspace.hardExpiresAt) - now) / 60000),
  );
  const reset = async () => {
    if (
      busy ||
      !window.confirm(
        "Restore this workspace's fictional sample data? All your demo changes, uploads and logins will be removed.",
      )
    )
      return;
    setBusy(true);
    setMessage("Restoring sample data…");
    try {
      const response = await fetch("/__workspace/reset", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: "reset" }),
      });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Reset unavailable. Reload or create a new workspace.");
      }
      window.location.reload();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Reset unavailable.");
      setBusy(false);
    }
  };
  const end = async () => {
    if (busy || !window.confirm("End this temporary workspace and remove its demo changes?"))
      return;
    setBusy(true);
    try {
      await fetch("/__workspace/end", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: "end" }),
      });
    } catch {
      /* Return to the launcher even if this private origin has already closed. */
    } finally {
      window.location.assign("http://127.0.0.1:5180");
    }
  };
  return (
    <div className="mt-1 flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
      <span>Private workspace · up to {remaining} min left without interaction</span>
      <a className="underline" href="/login">
        Staff login
      </a>
      <a className="underline" href="/">
        Customer view
      </a>
      <button
        className="underline disabled:opacity-50"
        disabled={busy}
        onClick={() => {
          void reset();
        }}
      >
        Reset my workspace
      </button>
      <button
        className="underline disabled:opacity-50"
        disabled={busy}
        onClick={() => {
          void end();
        }}
      >
        End workspace
      </button>
      {message && <span role="status">{message}</span>}
    </div>
  );
}

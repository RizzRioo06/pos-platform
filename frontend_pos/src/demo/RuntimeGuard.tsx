import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { API_BASE_URL, AUTH_TOKEN_KEY } from "../api/client";
import { deployment } from "../config/runtime";
import { DemoContext, type RuntimeInfo } from "./context";
import { prepareDemoStorage } from "./storage";
import { WorkspaceControls } from "./WorkspaceControls";

export function RuntimeGuard({ children }: { children: ReactNode }) {
  const [runtime, setRuntime] = useState<RuntimeInfo | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    let request: AbortController | undefined;
    const refresh = async () => {
      request?.abort();
      const controller = new AbortController();
      request = controller;
      const timeout = window.setTimeout(() => controller.abort(), 10000);
      try {
        const response = await fetch(`${API_BASE_URL}/api/v1/runtime`, {
          credentials: deployment.workspaceId || deployment.hostedDemo ? "same-origin" : "omit",
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Runtime unavailable");
        const data = (await response.json()).data as RuntimeInfo;
        if (!active || request !== controller) return;
        if (
          typeof data?.demoMode !== "boolean" ||
          data.demoMode !== Boolean(deployment.demoMode) ||
          (deployment.hostedDemo && data.deploymentId !== deployment.id) ||
          (deployment.workspaceId && data.workspace?.id !== deployment.workspaceId)
        ) {
          setError("Demo configuration mismatch. Use matching API and website configuration.");
          setRuntime(null);
          return;
        }
        if (data.demoMode) {
          if (!data.generation) throw new Error("Demo generation is missing");
          if (
            prepareDemoStorage(
              window.localStorage,
              window.sessionStorage,
              AUTH_TOKEN_KEY,
              data.generation,
            )
          ) {
            window.location.reload();
            return;
          }
        }
        setRuntime(data);
        setError("");
      } catch {
        if (!active || request !== controller) return;
        if (deployment.demoMode) {
          setError(
            deployment.workspaceId
              ? "Workspace expired or unavailable. Return to the launcher to create a new demo."
              : "Demo API is unavailable. Start the seeded demo API, then retry.",
          );
          setRuntime(null);
        } else setRuntime({ demoMode: false });
      } finally {
        window.clearTimeout(timeout);
      }
    };
    void refresh();
    const onFocus = () => {
      void refresh();
    };
    window.addEventListener("focus", onFocus);
    const timer = deployment.demoMode ? window.setInterval(onFocus, 5000) : undefined;
    return () => {
      active = false;
      request?.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [attempt]);
  if (!runtime)
    return (
      <main className="min-h-screen bg-background p-8 text-foreground">
        <p role={error ? "alert" : "status"}>{error || "Checking application configuration…"}</p>
        {error && (
          <button className="mt-4 underline" onClick={() => setAttempt((value) => value + 1)}>
            Retry
          </button>
        )}
        {error && deployment.hostedDemo && (
          <a className="ml-4 underline" href="/_demo/access">
            Reopen demo access
          </a>
        )}
        {error && deployment.workspaceId && (
          <a className="ml-4 underline" href="http://127.0.0.1:5180">
            Create a new workspace
          </a>
        )}
      </main>
    );
  return (
    <DemoContext.Provider value={runtime}>
      <div
        style={
          runtime.demoMode
            ? ({
                "--demo-notice-height": runtime.workspace ? "7rem" : "4rem",
                paddingTop: runtime.workspace ? "7rem" : "4rem",
              } as CSSProperties)
            : undefined
        }
      >
        {runtime.demoMode && (
          <aside
            role="note"
            aria-label="Demo environment"
            style={{ height: runtime.workspace ? "7rem" : "4rem" }}
            className="fixed inset-x-0 top-0 z-[100] flex flex-col items-center justify-center border-b border-amber-300 bg-amber-100 px-3 text-center text-xs leading-4 text-amber-950"
          >
            <strong>
              {deployment.hostedDemo ? "DEMO" : "LOCAL DEMO"} · FICTIONAL TEMPORARY DATA
            </strong>
            <span>
              {deployment.renderDemo
                ? "Temporary free demo: uploads can disappear on restart; the database expires after 30 days. Payments are simulated."
                : "Cash and PromptPay are simulated. Changes can be reset. Use fictional details only."}
            </span>
            {deployment.hostedDemo && (
              <span>
                <a className="underline" href="/login">
                  Staff login
                </a>
                {" · "}
                <a className="underline" href="/">
                  Customer view
                </a>
                {" · Shared shop; visitors see each other's edits."}
              </span>
            )}
            {runtime.workspace && (
              <WorkspaceControls
                workspace={runtime.workspace}
                onUnavailable={() => {
                  setRuntime(null);
                  setError(
                    "Workspace expired or unavailable. Create a new demo from the launcher.",
                  );
                }}
              />
            )}
          </aside>
        )}
        {children}
      </div>
    </DemoContext.Provider>
  );
}

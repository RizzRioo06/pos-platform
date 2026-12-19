import { Component, type ReactNode } from "react";

// A failed lazy import must leave an actionable screen, never an empty root.
export class AppErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="flex min-h-screen items-center justify-center bg-background p-6 text-foreground">
        <section
          role="alert"
          className="w-full max-w-md space-y-4 rounded-xl border border-border bg-card p-6 shadow-sm"
        >
          <h1 className="text-xl font-semibold">This screen could not load</h1>
          <p className="text-sm text-muted-foreground">
            The application may have been updated. Reload the page to try again. Reloading does not
            reset your shop data.
          </p>
          <button
            type="button"
            className="rounded-lg bg-primary px-4 py-3 font-semibold text-primary-foreground"
            onClick={() => window.location.reload()}
          >
            Reload page
          </button>
        </section>
      </main>
    );
  }
}

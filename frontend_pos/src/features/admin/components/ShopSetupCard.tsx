import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getShopSetup, type ShopSetup } from "../../../api/settingsApi";
import { Button } from "../../../shared/ui/Button";
import { StatusPill } from "../../../shared/ui/StatusPill";
import { formatDate, formatTime } from "../../../utils/format";
import { setupSteps, type SetupStep } from "../lib/shopSetup";
import { workflowLabels } from "../lib/workflowLabels";

function StepList({ title, steps }: { title: string; steps: SetupStep[] }) {
  if (!steps.length) return null;
  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
      <h4 className="border-b border-border px-5 py-4">{title}</h4>
      <ul className="divide-y divide-border">
        {steps.map((step) => (
          <li
            key={step.title}
            className="flex flex-wrap items-center justify-between gap-x-5 gap-y-1 px-5 py-3"
          >
            <div className="min-w-0 flex-1 basis-64">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{step.title}</span>
                {step.passed !== undefined && (
                  <StatusPill
                    label={step.passed ? "Passed" : "Needs setup"}
                    tone={step.passed ? "success" : "warning"}
                  />
                )}
              </div>
              <p className="mt-1 break-words text-sm text-muted-foreground">{step.detail}</p>
            </div>
            <Link
              className="inline-flex min-h-11 items-center text-sm font-semibold text-primary hover:underline"
              to={step.to}
            >
              {step.action}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ShopSetupCard() {
  const [attempt, setAttempt] = useState(0);
  const [setup, setSetup] = useState<ShopSetup | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    getShopSetup(controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        if (!result?.catalog || !result.ordering) throw Error("Incomplete setup check");
        setSetup(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [attempt]);

  function refresh() {
    setSetup(null);
    setFailed(false);
    setAttempt((current) => current + 1);
  }
  if (failed)
    return (
      <div role="alert" className="space-y-3 rounded-xl border border-border bg-card p-5">
        <p>Could not check saved shop settings. You can still use the other settings sections.</p>
        <Button variant="outline" onClick={refresh}>
          Retry
        </Button>
      </div>
    );
  if (!setup)
    return (
      <p role="status" className="p-4 text-sm text-muted-foreground">
        Checking saved settings and today's catalog…
      </p>
    );

  const { checks, existing, review, manual } = setupSteps(setup);
  const passed = checks.filter((step) => step.passed).length;
  const next = existing[0] ?? checks.find((step) => !step.passed);
  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 role="status" className="text-lg font-semibold">
              {passed} of {checks.length} setup checks passed
            </h3>
            <p className="text-sm text-muted-foreground">
              Saved settings · {formatDate(setup.checkedAt, "en-GB", setup.timeZone)} ·{" "}
              {formatTime(setup.checkedAt, "en-GB", setup.timeZone)} {setup.timeZone}
            </p>
          </div>
          <Button variant="outline" onClick={refresh}>
            Check again
          </Button>
        </div>
        <progress
          className="my-3 h-2 w-full accent-primary"
          value={passed}
          max={checks.length}
          aria-label="Setup checks passed"
        />
        {next ? (
          <p className="text-sm">
            Next step ·{" "}
            <Link className="font-semibold text-primary hover:underline" to={next.to}>
              {next.action}
            </Link>
          </p>
        ) : (
          <p className="text-sm">
            {review.length
              ? "Review the catalog notes, then check the devices and staff access."
              : "Check the devices and staff access before opening."}
          </p>
        )}
      </div>
      <StepList title="Review existing work" steps={existing} />
      {setup.ordering.version === 0 && !setup.catalog.active && setup.workflow === "restaurant" && (
        <div className="space-y-2 rounded-xl border border-border bg-card p-5 text-sm">
          <h4 className="font-semibold">Before adding your first item</h4>
          <p>
            {workflowLabels.restaurant} is the starting workflow. Keep it for table service, or
            choose {workflowLabels.cafe}, {workflowLabels.retail} or {workflowLabels.mixed}.{" "}
            {workflowLabels.retail} starts new items with stock tracking on and preparation off.
            Existing items keep their settings.
          </p>
          <Link
            className="inline-flex min-h-11 items-center font-semibold text-primary hover:underline"
            to="/admin/settings?section=ordering"
          >
            Choose workflow
          </Link>
        </div>
      )}
      <StepList title="Saved configuration" steps={checks} />
      <StepList title="Catalog notes" steps={review} />
      <StepList title="Check in person" steps={manual} />
      <p className="text-sm text-muted-foreground">
        These checks do not place orders or process payments. Rehearse an order and refund in an
        isolated test shop before opening.
      </p>
    </div>
  );
}

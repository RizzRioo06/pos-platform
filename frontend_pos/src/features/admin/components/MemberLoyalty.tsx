import { useEffect, useState } from "react";
import {
  changeLoyalty,
  getLoyalty,
  type LoyaltyAction,
  type LoyaltyHistory,
  type LoyaltyEntry,
} from "../../../api/loyaltyApi";
import { Button } from "../../../shared/ui/Button";
import { formatCurrency, formatDate, formatTime } from "../../../utils/format";
import { getErrorMessage } from "../../../utils/errors";

const labels: Record<LoyaltyEntry["action"], string> = {
  EARN: "Purchase",
  REFUND: "Refund adjustment",
  RESTORE: "Refund reversed",
  LINK: "Order linked",
  UNLINK: "Order unlinked",
  REDEEM: "Reward redeemed",
  UNDO: "Redemption reversed",
};
type Review = { command: LoyaltyAction; message: string; confirm: string };

export function MemberLoyalty({ id, onBusy }: { id: string; onBusy: (busy: boolean) => void }) {
  const [data, setData] = useState<LoyaltyHistory>();
  const [pages, setPages] = useState<number[]>([]);
  const [review, setReview] = useState<Review>();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    let active = true;
    getLoyalty(id, pages.at(-1))
      .then((result) => {
        if (active) setData(result);
      })
      .catch((err) => {
        if (active) setError(getErrorMessage(err));
      });
    return () => {
      active = false;
    };
  }, [id, pages]);
  function load(next: number[]) {
    setError("");
    setReview(undefined);
    setNotice("");
    setData(undefined);
    setPages(next);
  }
  async function confirm() {
    if (!review || !data || saving) return;
    onBusy(true);
    setSaving(true);
    try {
      const result = await changeLoyalty(id, data, review.command);
      setData(result);
      if (pages.length) setPages([]);
      setNotice("Saved. " + (result.member?.balance ?? 0) + " points remaining.");
    } catch (err) {
      setError(
        getErrorMessage(err, "Could not confirm this change.") +
          " Refresh to check the latest history before trying again.",
      );
    } finally {
      onBusy(false);
      setSaving(false);
      setReview(undefined);
    }
  }
  if (error)
    return (
      <div role="alert" className="space-y-2 text-sm">
        <p>{error}</p>
        <Button variant="outline" onClick={() => load([])}>
          Refresh loyalty
        </Button>
      </div>
    );
  if (!data) return <p role="status">Loading loyalty…</p>;
  const { program, member, profileActive, entries, nextCursor } = data;
  const available = program.enabled && profileActive;
  if (review)
    return (
      <section className="space-y-3 rounded-xl border border-border p-4 text-sm">
        <h3 className="font-semibold">Confirm change</h3>
        <p className="break-words">{review.message}</p>
        <div className="flex flex-wrap gap-2">
          <Button busy={saving} onClick={confirm}>
            {review.confirm}
          </Button>
          <Button variant="outline" disabled={saving} onClick={() => setReview(undefined)}>
            Cancel
          </Button>
        </div>
      </section>
    );
  return (
    <section className="space-y-4 text-sm">
      {notice && (
        <p role="status" className="font-medium">
          {notice}
        </p>
      )}
      {!profileActive && <p>Restore this archived customer to manage loyalty.</p>}
      {!program.enabled && (
        <p className="rounded-xl bg-muted p-3">
          Loyalty is off for this shop. Open Loyalty settings in Customers to enable it.
        </p>
      )}
      {available && (
        <p>
          Earn one point per {formatCurrency(program.spendPerPoint)} on each fully paid order. Link
          the customer before settlement.
        </p>
      )}
      {!member && available && (
        <Button
          onClick={() =>
            setReview({
              command: { action: "ENROLL" },
              message:
                "Confirm the customer wants to join. Previous purchases will not earn points.",
              confirm: "Confirm enrollment",
            })
          }
        >
          Enroll customer
        </Button>
      )}
      {member && (
        <>
          <div className="space-y-2 rounded-xl bg-muted p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="text-lg">{member.balance.toLocaleString()} points</strong>
              <span className="break-words font-semibold">
                {member.tier.name}
                {!member.active && " · Paused"}
              </span>
            </div>
            <p>
              {member.earned.toLocaleString()} earned · Member since {formatDate(member.joinedAt)}
            </p>
            {member.nextTier && (
              <>
                <progress
                  className="w-full accent-primary"
                  aria-label="Tier progress"
                  value={member.earned}
                  max={member.nextTier.points}
                />
                <p>
                  {(member.nextTier.points - member.earned).toLocaleString()} more points to{" "}
                  {member.nextTier.name}
                </p>
              </>
            )}
            {member.balance < 0 && (
              <p>
                Returns or corrected orders exceeded available points. New earnings will cover this
                balance first.
              </p>
            )}
          </div>
          {profileActive && (member.active || program.enabled) && (
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                setReview({
                  command: { action: member.active ? "PAUSE" : "RESUME" },
                  message: member.active
                    ? "Pause earning and redemption for this member? Their balance and history will be kept."
                    : "Resume earning and redemption from now on?",
                  confirm: member.active ? "Confirm pause" : "Confirm resume",
                })
              }
            >
              {member.active ? "Pause membership" : "Resume membership"}
            </Button>
          )}
          {available && member.active && (
            <div className="space-y-2">
              <h3 className="font-semibold">Rewards</h3>
              {!program.rewards.length && (
                <p>Add benefits in Loyalty settings to allow redemption.</p>
              )}
              {program.rewards.map((r) => (
                <div
                  key={r.name}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border p-3"
                >
                  <span className="min-w-0 break-words">
                    {r.name}
                    <span className="block text-muted-foreground">
                      {r.points.toLocaleString()} points
                    </span>
                  </span>
                  <Button
                    size="sm"
                    disabled={r.points > member.balance}
                    onClick={() =>
                      setReview({
                        command: { action: "REDEEM", reward: r.name },
                        message:
                          "Hand over “" +
                          r.name +
                          "” and deduct " +
                          r.points +
                          " points? The new balance will be " +
                          (member.balance - r.points) +
                          ". Orders and stock stay unchanged.",
                        confirm: "Confirm redemption",
                      })
                    }
                  >
                    Redeem
                  </Button>
                </div>
              ))}
            </div>
          )}
          <div>
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-semibold">Points history</h3>
              <Button variant="ghost" size="sm" onClick={() => load([])}>
                Refresh
              </Button>
            </div>
            {!entries.length && (
              <p className="py-2 text-muted-foreground">No points activity yet.</p>
            )}
            {entries.map((e) => (
              <div
                key={e.id}
                className="flex items-start justify-between gap-2 border-t border-border py-3"
              >
                <div className="min-w-0 break-words">
                  <p>
                    {labels[e.action]} {e.reversed && "· Reversed"}
                  </p>
                  <p>{e.reward ?? e.orderNumber}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatDate(e.createdAt)} · {formatTime(e.createdAt)}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <strong className="block">
                    {e.points > 0 ? "+" : ""}
                    {e.points.toLocaleString()}
                  </strong>
                  {profileActive && e.action === "REDEEM" && !e.reversed && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        setReview({
                          command: { action: "UNDO", entryId: e.id },
                          message:
                            "Reverse “" +
                            e.reward +
                            "” and restore " +
                            -e.points +
                            " points? Only confirm if the reward was not delivered or was returned.",
                          confirm: "Reverse redemption",
                        })
                      }
                    >
                      Undo
                    </Button>
                  )}
                </div>
              </div>
            ))}
            {(pages.length > 0 || nextCursor) && (
              <div className="flex justify-between gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!pages.length}
                  onClick={() => load(pages.slice(0, -1))}
                >
                  Newer
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!nextCursor}
                  onClick={() => nextCursor && load([...pages, nextCursor])}
                >
                  Older
                </Button>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}

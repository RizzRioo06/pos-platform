import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChefHat, Maximize2, RefreshCw, Volume2, VolumeX } from "lucide-react";
import toast from "react-hot-toast";
import { updateKitchenTicket, type KitchenAction, type KitchenTicket } from "../../api/kitchenApi";
import { deployment } from "../../config/runtime";
import { Button } from "../../shared/ui/Button";
import { getErrorMessage } from "../../utils/errors";
import { useKitchenBoard } from "./useKitchenBoard";
import { elapsedLabel, kitchenName, ticketActions, type KitchenLanguage } from "./kitchenDisplay";
import { createKitchenAudio, playKitchenChime } from "./kitchenSound";
import "./kitchen.css";

export function KitchenPage() {
  const { board, available, live, lastSync, refresh } = useKitchenBoard();
  const [now, setNow] = useState(Date.now);
  const [language, setLanguage] = useState<KitchenLanguage>("EN");
  const [sound, setSound] = useState(false);
  const [audioState, setAudioState] = useState<AudioContextState>("suspended");
  const [soundError, setSoundError] = useState("");
  const [showRecent, setShowRecent] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const busy = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  const audio = useRef<AudioContext | null>(null);
  const known = useRef<Map<string, number> | null>(null);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(
    () => () => {
      const context = audio.current;
      if (context) {
        context.onstatechange = null;
        void context.close().catch(() => {});
        audio.current = null;
      }
    },
    [],
  );
  useEffect(() => {
    if (!board) return;
    const notifications = new Map(board.active.map((ticket) => [ticket.id, ticket.version]));
    const added =
      known.current !== null &&
      board.active.some(
        (ticket) =>
          !known.current!.has(ticket.id) ||
          (ticket.cancellationPending && known.current!.get(ticket.id) !== ticket.version),
      );
    known.current = notifications;
    if (!added || !sound || !audio.current || audio.current.state !== "running") return;
    playKitchenChime(audio.current);
  }, [board, sound]);
  const testSound = async (enable = false) => {
    try {
      if (!audio.current || audio.current.state === "closed") {
        audio.current = createKitchenAudio();
        audio.current.onstatechange = () => {
          if (audio.current) setAudioState(audio.current.state);
        };
      }
      const context = audio.current;
      await context.resume();
      setAudioState(context.state);
      if (!playKitchenChime(context))
        throw new Error("Sound is paused by the browser. Tap Test sound again to resume.");
      setSoundError("");
      if (enable) setSound(true);
    } catch (error) {
      if (enable) setSound(false);
      setSoundError(
        getErrorMessage(
          error,
          "Unable to play sound. Check device media volume and browser audio permissions.",
        ),
      );
    }
  };
  const toggleSound = () => {
    if (sound) setSound(false);
    else void testSound(true);
  };
  const act = async (ticket: KitchenTicket, action: KitchenAction) => {
    if (busy.current || !available || !lastSync || now - lastSync > 15000) return;
    busy.current = true;
    setBusyId(ticket.id);
    try {
      await updateKitchenTicket(ticket, action);
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to update ticket. Refresh and try again."));
    } finally {
      await refresh();
      busy.current = false;
      setBusyId(null);
    }
  };
  const fullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await root.current?.requestFullscreen();
    } catch {
      toast.error("Fullscreen is unavailable. You can use your browser's fullscreen control.");
    }
  };
  const fresh = available && lastSync !== null && now - lastSync < 15000;
  const enabled = fresh && board?.mode === "SCREEN";
  const renderTicket = (ticket: KitchenTicket, recent = false) => {
    const snapshot = ticket.snapshot;
    const minutes = (now - new Date(ticket.createdAt).getTime()) / 60000;
    return (
      <article
        key={ticket.id}
        className={`kitchen-ticket ${ticket.cancellationPending ? "kitchen-ticket-alert" : ""}`}
        aria-label={`Order ${snapshot.orderNumber}`}
      >
        <div className="kitchen-ticket-heading">
          <div>
            <strong className="text-xl">
              {snapshot.orderType === "DINE_IN"
                ? snapshot.tableNumber || "Dine in"
                : snapshot.orderType === "TAKEAWAY"
                  ? "Takeaway"
                  : "Delivery"}
            </strong>
            <p className="text-sm text-muted-foreground">
              #{snapshot.orderNumber} · {ticket.status.toLowerCase().replaceAll("_", " ")}
            </p>
          </div>
          <span className={`kitchen-age ${minutes >= 15 && !recent ? "kitchen-age-late" : ""}`}>
            {elapsedLabel(ticket.createdAt, now)}
          </span>
        </div>
        {snapshot.isAdditional && (
          <span className="rounded-md bg-amber-100 px-2 py-1 text-xs font-bold text-amber-900">
            ADDITIONAL ITEMS
          </span>
        )}
        {snapshot.isDemo && (
          <span className="text-xs font-bold tracking-widest text-amber-700">
            DEMO · FICTIONAL ORDER
          </span>
        )}
        {ticket.cancellationPending && (
          <p className="rounded-lg bg-red-50 p-3 font-semibold text-red-800" role="alert">
            Cancellation — stop the crossed-out items and acknowledge.
          </p>
        )}
        <ul className="divide-y divide-border">
          {snapshot.items.map((item) => {
            const cancelled = snapshot.cancelledIds?.includes(item.id);
            return (
              <li key={item.id} className={`py-3 ${cancelled ? "opacity-60" : ""}`}>
                <div
                  className={`flex gap-3 text-lg font-semibold ${cancelled ? "line-through" : ""}`}
                >
                  <span className="kitchen-quantity">{item.quantity}×</span>
                  <span>{kitchenName(item, language)}</span>
                </div>
                {cancelled && <p className="font-semibold text-red-700">CANCELLED</p>}
                {[...item.modifiers, ...item.addOns].map((choice, i) => (
                  <p key={i} className="ml-10 text-base text-muted-foreground">
                    + {kitchenName(choice, language)}
                  </p>
                ))}
                {item.note && (
                  <p className="mt-2 rounded-lg bg-amber-50 p-2 text-base font-medium text-amber-950">
                    Note: {item.note}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
        {snapshot.orderNote && (
          <p className="rounded-lg bg-amber-50 p-3 text-amber-950">
            <strong>Order note:</strong> {snapshot.orderNote}
          </p>
        )}
        <div className="grid gap-2">
          {ticketActions(ticket).map(({ action, label, secondary }) => (
            <Button
              key={action}
              size="lg"
              variant={secondary ? "outline" : "primary"}
              disabled={!enabled || busyId !== null}
              busy={busyId === ticket.id}
              onClick={() => void act(ticket, action)}
            >
              {label}
            </Button>
          ))}
        </div>
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer">Ticket history</summary>
          <ul className="mt-2 space-y-1">
            {ticket.events.map((event) => (
              <li key={event.id}>
                {event.action.toLowerCase().replaceAll("_", " ")} ·{" "}
                {new Date(event.createdAt).toLocaleTimeString()}
                {event.actorId ? " · staff" : " · system"}
              </li>
            ))}
          </ul>
        </details>
        <Link
          to={`/admin/order-detail?orderId=${encodeURIComponent(ticket.orderId)}`}
          className="text-sm text-primary underline"
        >
          Order details / reviewed paper fallback
        </Link>
      </article>
    );
  };
  const active = board?.active ?? [];
  const cancellations = active.filter((ticket) => ticket.cancellationPending);
  const columns = [
    { status: "NEW", label: "New", description: "Waiting to start", tone: "new" },
    { status: "PREPARING", label: "Preparing", description: "In the kitchen", tone: "preparing" },
    { status: "READY", label: "Ready", description: "Waiting for handover", tone: "ready" },
  ];
  return (
    <div ref={root} className="kitchen-board">
      <header className="kitchen-header">
        <div className="flex items-center gap-3">
          <div className="kitchen-logo">
            <ChefHat size={28} />
          </div>
          <div>
            <h1 className="text-2xl font-bold">
              Kitchen service{" "}
              {deployment.demoMode && <span className="text-sm text-amber-700">· DEMO</span>}
            </h1>
            <p className="text-sm text-muted-foreground">
              Prepare, call, and hand over. Payments stay with the POS.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="kitchen-language">
            Item language
          </label>
          <select
            id="kitchen-language"
            value={language}
            onChange={(event) => setLanguage(event.target.value as KitchenLanguage)}
            className="rounded-lg border border-border bg-card p-2"
          >
            <option value="EN">English</option>
            <option value="MM">မြန်မာ</option>
            <option value="TH">ไทย</option>
          </select>
          <Button variant="outline" onClick={() => void toggleSound()} aria-pressed={sound}>
            {sound ? <Volume2 size={18} /> : <VolumeX size={18} />} Sound {sound ? "on" : "off"}
          </Button>
          <Button variant="outline" onClick={() => void testSound()}>
            Test sound
          </Button>
          <Button
            variant="outline"
            onClick={() => void refresh()}
            aria-label="Refresh kitchen board"
          >
            <RefreshCw size={18} />
          </Button>
          <Button
            variant="outline"
            onClick={() => void fullscreen()}
            aria-label="Toggle fullscreen"
          >
            <Maximize2 size={18} />
          </Button>
        </div>
      </header>
      {soundError ? (
        <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">
          {soundError}
        </p>
      ) : sound && audioState !== "running" ? (
        <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">
          Sound is paused by the browser. Tap Test sound to resume alerts.
        </p>
      ) : sound ? (
        <p className="text-sm text-muted-foreground">
          Sound enabled for new tickets and cancellations. Test sound should play two tones; check
          your device media volume and keep this page open.
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <p role="status" className={fresh ? "text-emerald-700" : "font-semibold text-red-700"}>
          {fresh
            ? live
              ? "● Live · saved to server"
              : "● Connected · refreshing every 5 seconds"
            : "Connection unavailable or refreshing — actions paused"}
        </p>
        <p className="text-muted-foreground">
          Last sync: {lastSync ? new Date(lastSync).toLocaleTimeString() : "waiting"} ·{" "}
          <Link className="underline" to="/admin/settings">
            Workflow settings
          </Link>
        </p>
      </div>
      {board?.mode === "PRINT" && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950">
          <strong>Printed-ticket mode is active.</strong> New orders go to the kitchen printer
          queue. An administrator can switch to the interactive screen in Settings.
        </div>
      )}
      {!board && (
        <div className="rounded-xl border border-border bg-card p-12 text-center">
          {available
            ? "Loading kitchen…"
            : "Waiting for the kitchen connection. Keep this screen open or try Refresh."}
        </div>
      )}
      {cancellations.length > 0 && (
        <section className="rounded-xl border-2 border-red-300 bg-red-50/50 p-4">
          <h2 className="mb-4 text-lg font-bold text-red-800">
            Cancellations to acknowledge · {cancellations.length}
          </h2>
          <div className="kitchen-grid">{cancellations.map((ticket) => renderTicket(ticket))}</div>
        </section>
      )}
      <div className="kitchen-columns">
        {columns.map((column) => {
          const tickets = active.filter(
            (ticket) => ticket.status === column.status && !ticket.cancellationPending,
          );
          return (
            <section
              key={column.status}
              className={`kitchen-column kitchen-column-${column.tone}`}
              aria-label={column.label}
            >
              <div className="kitchen-column-title">
                <div>
                  <h2 className="text-lg font-bold">{column.label}</h2>
                  <p className="text-xs text-muted-foreground">{column.description}</p>
                </div>
                <span className="kitchen-count">{tickets.length}</span>
              </div>
              <div className="space-y-4">
                {tickets.length ? (
                  tickets.map((ticket) => renderTicket(ticket))
                ) : (
                  <p className="kitchen-empty">
                    {column.status === "NEW"
                      ? "All caught up"
                      : column.status === "PREPARING"
                        ? "Nothing preparing"
                        : "No tickets waiting"}
                  </p>
                )}
              </div>
            </section>
          );
        })}
      </div>
      <section>
        <Button
          variant="outline"
          onClick={() => setShowRecent(!showRecent)}
          aria-expanded={showRecent}
        >
          {showRecent ? "Hide" : "Show"} recent completed tickets ({board?.recent.length ?? 0})
        </Button>
        {showRecent && (
          <div className="kitchen-grid mt-4">
            {board?.recent.map((ticket) => renderTicket(ticket, true))}
          </div>
        )}
      </section>
    </div>
  );
}

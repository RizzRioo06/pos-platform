import { useCallback, useEffect, useRef, useState } from "react";
import { getKitchenBoard, type KitchenBoard } from "../../api/kitchenApi";
import { createAppSocket, destroyAppSocket } from "../../lib/socket";

export function useKitchenBoard() {
  const [board, setBoard] = useState<KitchenBoard | null>(null);
  const [available, setAvailable] = useState(false);
  const [live, setLive] = useState(false);
  const [lastSync, setLastSync] = useState<number | null>(null);
  const revision = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++revision.current;
    try {
      const next = await getKitchenBoard();
      if (request === revision.current) {
        setBoard(next);
        setAvailable(true);
        setLastSync(Date.now());
      }
    } catch {
      if (request === revision.current) setAvailable(false);
    }
  }, []);
  useEffect(() => {
    const socket = createAppSocket({ label: "kitchen-board", reconnectionAttempts: Infinity });
    socket.on("connect", () => {
      setLive(true);
      setAvailable(false);
      void refresh();
    });
    socket.on("disconnect", () => {
      setLive(false);
      setAvailable(false);
      void refresh();
    });
    socket.on("connect_error", () => setLive(false));
    for (const event of ["order-created", "order-updated", "order-deleted", "kitchen-updated"])
      socket.on(event, () => void refresh());
    const offline = () => {
      ++revision.current;
      setAvailable(false);
      setLive(false);
    };
    const visible = () => {
      if (!document.hidden) {
        setAvailable(false);
        void refresh();
      }
    };
    window.addEventListener("offline", offline);
    window.addEventListener("online", visible);
    document.addEventListener("visibilitychange", visible);
    void refresh();
    socket.connect();
    const timer = window.setInterval(() => void refresh(), 5000);
    const requests = revision;
    return () => {
      ++requests.current;
      window.clearInterval(timer);
      destroyAppSocket(socket);
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", visible);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [refresh]);
  return { board, available, live, lastSync, refresh };
}

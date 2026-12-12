import { useEffect, useRef } from "react";
import toast from "react-hot-toast";
import { getShopSettings } from "../../../api/settingsApi";
import type { Order } from "../../../types/domain";
import { getErrorMessage } from "../../../utils/errors";
import {
  getNativeKitchenPrintServiceStatus,
  isNativeKitchenPrintServiceAvailable,
} from "../../../utils/nativeKitchenPrintService";
import { createAppSocket, destroyAppSocket } from "../../../lib/socket";

const shouldSkipForegroundPrint = async () => {
  if (!isNativeKitchenPrintServiceAvailable()) {
    return false;
  }

  try {
    const status = await getNativeKitchenPrintServiceStatus();
    return Boolean(status.enabled);
  } catch {
    return false;
  }
};

export const KitchenAutoPrintListener = () => {
  const shopNameRef = useRef("Ahnyar House");
  const printedOrderIds = useRef(new Set<string>());
  const queuedOrderIds = useRef(new Set<string>());
  const printQueue = useRef(Promise.resolve());

  useEffect(() => {
    getShopSettings()
      .then((settings) => {
        shopNameRef.current = settings.name || "Ahnyar House";
      })
      .catch(() => {
        /* keep default shop name */
      });
  }, []);

  useEffect(() => {
    const socket = createAppSocket({
      label: "kitchen-auto-print",
    });

    socket.on("order-created", (payload: Order) => {
      if (
        !payload?.id ||
        printedOrderIds.current.has(payload.id) ||
        queuedOrderIds.current.has(payload.id)
      ) {
        return;
      }

      queuedOrderIds.current.add(payload.id);
      printQueue.current = printQueue.current
        .catch(() => undefined)
        .then(async () => {
          try {
            const skip = await shouldSkipForegroundPrint();
            if (skip) {
              printedOrderIds.current.add(payload.id);
              toast.success("Kitchen ticket queued by background service");
              return;
            }
            printedOrderIds.current.add(payload.id);
            toast.success("Kitchen ticket queued");
          } catch (error) {
            toast.error(getErrorMessage(error, "Unable to confirm kitchen ticket queue"));
          } finally {
            queuedOrderIds.current.delete(payload.id);
          }
        });
    });
    socket.connect();

    return () => {
      destroyAppSocket(socket);
    };
  }, []);

  return null;
};

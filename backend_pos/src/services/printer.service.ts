import net from "net";
import { ApiError } from "../utils/errors";
import type { NetworkPrintInput } from "../validators/printer.validator";

export const printNetworkEscPos = async ({
  ipAddress,
  port,
  base64,
}: NetworkPrintInput): Promise<void> => {
  const payload = Buffer.from(base64, "base64");
  if (payload.length === 0) {
    throw new ApiError(400, "Print payload is empty");
  }

  await new Promise<void>((resolve, reject) => {
    const socket = new net.Socket();
    const timeout = setTimeout(() => {
      socket.destroy();
      reject(new ApiError(504, `Network printer timed out at ${ipAddress}:${port}`));
    }, 5000);

    socket.once("error", (error) => {
      clearTimeout(timeout);
      reject(new ApiError(502, `Unable to connect to network printer: ${error.message}`));
    });

    socket.connect(port, ipAddress, () => {
      socket.write(payload, (error) => {
        clearTimeout(timeout);
        if (error) {
          socket.destroy();
          reject(new ApiError(502, `Unable to write to network printer: ${error.message}`));
          return;
        }

        socket.end();
        resolve();
      });
    });
  });
};

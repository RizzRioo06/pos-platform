import { z } from "zod";

export const networkPrintSchema = z.object({
  ipAddress: z.string().trim().min(1, "Printer IP address is required").max(255),
  port: z.number().int().min(1).max(65535).default(9100),
  base64: z.string().trim().min(1, "Print payload is required"),
});

export type NetworkPrintInput = z.infer<typeof networkPrintSchema>;

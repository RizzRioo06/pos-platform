import type { ApiFailure } from "../types/api";
import axios from "axios";

const readable = (value: unknown) => (typeof value === "string" ? value.trim() : "");

export const getErrorMessage = (error: unknown, fallback = "Something went wrong"): string => {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as Partial<ApiFailure> | undefined;
    const message = readable(data?.message);
    if ((!message || message === "Validation error") && Array.isArray(data?.errors)) {
      const detail = data.errors.map(readable).find(Boolean);
      if (detail) return detail;
    }
    return message || readable(error.message) || fallback;
  }

  return (error instanceof Error && readable(error.message)) || fallback;
};

// A timeout or a gateway failure can occur after the transaction commits.
// Never interpret it as permission to send the write again.
export function isUncertainWrite(error: unknown) {
  const status = axios.isAxiosError(error) ? error.response?.status : undefined;
  return !status || status === 408 || status >= 500;
}

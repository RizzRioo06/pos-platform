// Current shop package uses one settlement currency. Keep display choices
// here, independent of the printer's byte encoding and payment protocols.
export const CURRENCY_CODE = "THB";
export const CURRENCY_SYMBOL = "฿";
const compactAmount = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const tenderAmount = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: CURRENCY_CODE,
  currencyDisplay: "code",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});
const reportAmount = new Intl.NumberFormat("en", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export const formatPaymentAmount = (value: number) => tenderAmount.format(value);
export const formatReportAmount = (value: number) =>
  CURRENCY_CODE + " " + reportAmount.format(value);

export const formatCurrency = (value: number, currency: string = CURRENCY_CODE): string => {
  if (currency === CURRENCY_CODE) {
    const amount = Number(value) || 0;
    return (amount < 0 ? "-" : "") + CURRENCY_SYMBOL + compactAmount.format(Math.abs(amount));
  }

  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return formatCurrency(value);
  }
};

export const formatDate = (value: string | Date, locale = "en-GB", timeZone?: string) => {
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) {
    return "-";
  }
  return date.toLocaleDateString(locale, {
    timeZone,
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

export const formatShortDate = (value: string | Date, locale = "en-GB") => {
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) {
    return "-";
  }
  return date.toLocaleDateString(locale, {
    day: "2-digit",
    month: "short",
  });
};

export const formatTime = (value: string | Date, locale = "en-GB", timeZone?: string) => {
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) {
    return "-";
  }
  return date.toLocaleTimeString(locale, {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
  });
};

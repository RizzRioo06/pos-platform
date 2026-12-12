export const formatCurrency = (value: number, currency = "THB") => {
  if (currency === "THB") {
    const amount = Number(value) || 0;
    const formattedAmount = new Intl.NumberFormat("en-US", {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(Math.abs(amount));

    return `${amount < 0 ? "-" : ""}฿${formattedAmount}`;
  }

  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `฿${value.toLocaleString()}`;
  }
};

export const formatDate = (value: string | Date, locale = "en-GB") => {
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) {
    return "-";
  }
  return date.toLocaleDateString(locale, {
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

export const formatTime = (value: string | Date, locale = "en-GB") => {
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) {
    return "-";
  }
  return date.toLocaleTimeString(locale, {
    hour: "2-digit",
    minute: "2-digit",
  });
};

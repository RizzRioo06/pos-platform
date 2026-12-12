const DELIVERY_SESSION_KEY = "pos-platform.delivery.session";
const DELIVERY_SESSION_TTL_MS = 15 * 60 * 1000;

export interface DeliverySessionDetails {
  customerName: string;
  customerPhone: string;
  deliveryAddress: string;
  deliveryLocation: string;
}

export interface DeliverySession {
  id: string;
  code: string;
  createdAt: number;
  lastOrderAt: number | null;
  details?: DeliverySessionDetails;
}

const randomPart = () => Math.random().toString(36).slice(2, 8).toUpperCase();

const createDeliverySession = (): DeliverySession => ({
  id: `${Date.now().toString(36)}-${randomPart()}-${randomPart()}`,
  code: `D-${Math.floor(1000 + Math.random() * 9000)}`,
  createdAt: Date.now(),
  lastOrderAt: null,
});

const isActiveSession = (session: DeliverySession) =>
  Date.now() - (session.lastOrderAt ?? session.createdAt) <= DELIVERY_SESSION_TTL_MS;

const normalizeDetails = (details: DeliverySessionDetails): DeliverySessionDetails => ({
  customerName: details.customerName.trim(),
  customerPhone: details.customerPhone.trim(),
  deliveryAddress: details.deliveryAddress.trim(),
  deliveryLocation: details.deliveryLocation.trim(),
});

const readDeliverySession = (): DeliverySession | null => {
  const stored = window.localStorage.getItem(DELIVERY_SESSION_KEY);
  if (!stored) return null;

  const parsed = JSON.parse(stored) as Partial<DeliverySession>;
  if (!parsed.id || !parsed.code) return null;

  return {
    id: parsed.id,
    code: parsed.code,
    createdAt:
      typeof parsed.createdAt === "number"
        ? parsed.createdAt
        : typeof parsed.lastOrderAt === "number"
          ? parsed.lastOrderAt
          : Date.now(),
    lastOrderAt: typeof parsed.lastOrderAt === "number" ? parsed.lastOrderAt : null,
    details: parsed.details,
  };
};

export const getDeliverySession = (): DeliverySession => {
  try {
    const session = readDeliverySession();
    if (session && isActiveSession(session)) {
      return session;
    }
  } catch {
    // Create a fresh session if local storage is unavailable or corrupted.
  }

  const session = createDeliverySession();
  window.localStorage.setItem(DELIVERY_SESSION_KEY, JSON.stringify(session));
  return session;
};

export const getDeliverySessionDetails = (): DeliverySessionDetails | null => {
  try {
    const session = readDeliverySession();
    if (session && isActiveSession(session) && session.details) {
      return session.details;
    }
  } catch {
    // Ignore invalid local storage and let the checkout form stay empty.
  }

  return null;
};

export const rememberDeliverySessionOrder = (
  session: DeliverySession,
  details: DeliverySessionDetails,
) => {
  const updatedSession: DeliverySession = {
    ...session,
    lastOrderAt: Date.now(),
    details: normalizeDetails(details),
  };

  window.localStorage.setItem(DELIVERY_SESSION_KEY, JSON.stringify(updatedSession));
};

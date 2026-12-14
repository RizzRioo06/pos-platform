// Intentionally public, demo-only accounts. Never used by normal shop seeding.
export const PUBLIC_DEMO_ACCOUNTS = [
  {
    role: "ADMIN" as const,
    name: "Demo Administrator",
    email: "admin@pos.com",
    password: "admin123@",
  },
  { role: "WAITER" as const, name: "Demo Waiter", email: "waiter@pos.com", password: "waiter123@" },
];

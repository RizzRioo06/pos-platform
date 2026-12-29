import { createContext, useContext } from "react";

export interface RuntimeInfo {
  demoMode: boolean;
  stripeSandbox?: boolean;
  deploymentId?: string;
  generation?: string;
  notice?: string;
  accounts?: { name: string; role: string; email: string; password: string }[];
  workspace?: { id: string; idleExpiresAt: number; hardExpiresAt: number };
}
export const DemoContext = createContext<RuntimeInfo>({ demoMode: false });
export const useDemoRuntime = () => useContext(DemoContext);

import { readFrontendDeployment } from "./deployment";

const injected =
  import.meta.env.VITE_DEMO_WORKSPACE_BUILD === "true"
    ? JSON.parse(document.getElementById("pos-visitor-deployment")?.textContent || "null")
    : null;
if (import.meta.env.VITE_DEMO_WORKSPACE_BUILD === "true" && !injected?.VITE_DEMO_WORKSPACE_ID)
  throw new Error("Visitor build requires its private workspace gateway.");
export const deployment = readFrontendDeployment(injected || import.meta.env);
if (deployment.workspaceId && deployment.publicUrl !== window.location.origin)
  throw new Error("Visitor workspace origin mismatch.");

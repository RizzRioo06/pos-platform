import { readFrontendDeployment } from "./deployment";

const renderBuild = import.meta.env.VITE_DEMO_RENDER_BUILD === "true";
const injected = renderBuild
  ? JSON.parse(document.getElementById("pos-render-deployment")?.textContent || "null")
  : import.meta.env.VITE_DEMO_WORKSPACE_BUILD === "true"
    ? JSON.parse(document.getElementById("pos-visitor-deployment")?.textContent || "null")
    : null;
if (import.meta.env.VITE_DEMO_WORKSPACE_BUILD === "true" && !injected?.VITE_DEMO_WORKSPACE_ID)
  throw new Error("Visitor build requires its private workspace gateway.");
if (renderBuild && injected?.VITE_DEMO_RENDER !== "true")
  throw new Error("Render demo build requires its protected gateway configuration.");
export const deployment = readFrontendDeployment(injected || import.meta.env);
if (deployment.workspaceId && deployment.publicUrl !== window.location.origin)
  throw new Error("Visitor workspace origin mismatch.");

if (deployment.renderDemo && deployment.publicUrl !== window.location.origin)
  throw new Error("Render demo origin mismatch.");

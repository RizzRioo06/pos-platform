import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./app/App.tsx";
import { RuntimeGuard } from "./demo/RuntimeGuard";
import { LanguageProvider } from "./contexts/LanguageContext";
import "./styles/index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <LanguageProvider>
      <RuntimeGuard>
        <App />
      </RuntimeGuard>
    </LanguageProvider>
  </StrictMode>,
);

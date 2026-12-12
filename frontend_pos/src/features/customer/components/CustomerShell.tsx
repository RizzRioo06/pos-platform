import { useEffect, type ReactNode } from "react";

interface CustomerShellProps {
  children: ReactNode;
  bottomPadding?: boolean;
}

export function CustomerShell({ children, bottomPadding = true }: CustomerShellProps) {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;

    const updateKeyboardInset = () => {
      const inset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
      const keyboardInset = inset > 80 ? Math.round(inset) : 0;

      document.documentElement.style.setProperty("--keyboard-inset", `${keyboardInset}px`);
      document.body.classList.toggle("keyboard-open", keyboardInset > 0);

      if (keyboardInset > 0 && document.activeElement instanceof HTMLElement) {
        window.requestAnimationFrame(() => {
          document.activeElement?.scrollIntoView({
            block: "center",
            behavior: "smooth",
          });
        });
      }
    };

    updateKeyboardInset();
    viewport.addEventListener("resize", updateKeyboardInset);
    viewport.addEventListener("scroll", updateKeyboardInset);

    return () => {
      viewport.removeEventListener("resize", updateKeyboardInset);
      viewport.removeEventListener("scroll", updateKeyboardInset);
      document.documentElement.style.setProperty("--keyboard-inset", "0px");
      document.body.classList.remove("keyboard-open");
    };
  }, []);

  return (
    <div
      className={`min-h-screen w-full overflow-x-hidden bg-background ${
        bottomPadding ? "pb-24" : ""
      }`}
      style={{
        minHeight: "calc(100vh - var(--demo-notice-height, 0px))",
        paddingBottom: bottomPadding
          ? "calc(6rem + env(safe-area-inset-bottom, 0px) + var(--keyboard-inset, 0px))"
          : undefined,
      }}
    >
      <div
        style={{ minHeight: "calc(100vh - var(--demo-notice-height, 0px))" }}
        className="mx-auto min-h-screen w-full max-w-2xl overflow-x-hidden bg-background"
      >
        {children}
      </div>
    </div>
  );
}

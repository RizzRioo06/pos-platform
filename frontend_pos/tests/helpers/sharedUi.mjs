import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function installDialogDom(window) {
  const keys = [
    "window",
    "document",
    "HTMLElement",
    "HTMLInputElement",
    "HTMLButtonElement",
    "Element",
    "Node",
    "NodeFilter",
    "MutationObserver",
    "CustomEvent",
    "Event",
    "FocusEvent",
    "KeyboardEvent",
    "MouseEvent",
    "PointerEvent",
    "getComputedStyle",
  ];
  const previous = new Map(
    keys.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]),
  );
  for (const key of keys) {
    const value =
      key === "window"
        ? window
        : key === "getComputedStyle"
          ? window.getComputedStyle.bind(window)
          : key === "PointerEvent"
            ? window.PointerEvent || window.MouseEvent
            : window[key];
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  return () => {
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  };
}

// Load the real shared controls in existing VM-based screen tests, including real Radix behavior.
export async function sharedUiLoader(React, jsx) {
  const radix = await import("@radix-ui/react-dialog");
  const cache = new Map();
  function load(name) {
    const file = name.replace(/^.*\//, "").replace(/\.(tsx|ts)$/, "");
    if (cache.has(file)) return cache.get(file);
    const exports = {};
    cache.set(file, exports);
    const code = ts.transpileModule(
      readFileSync(
        new URL(`../../src/shared/ui/${file}.${file === "utils" ? "ts" : "tsx"}`, import.meta.url),
        "utf8",
      ),
      {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
        },
      },
    ).outputText;
    vm.runInNewContext(code, {
      exports,
      document: globalThis.document,
      HTMLElement: globalThis.HTMLElement,
      require(name) {
        if (name === "react") return React;
        if (name === "react/jsx-runtime") return jsx;
        if (name === "@radix-ui/react-dialog") return radix;
        if (name === "lucide-react") return { X: () => null };
        if (name === "clsx") return { clsx };
        if (name === "tailwind-merge") return { twMerge };
        if (name.startsWith("./")) return load(name);
        throw new Error(`Unexpected shared UI dependency: ${name}`);
      },
    });
    return exports;
  }
  return load;
}

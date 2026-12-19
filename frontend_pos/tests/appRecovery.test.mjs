import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { JSDOM } from "jsdom";
import React, { act, lazy, Suspense } from "react";
import * as jsx from "react/jsx-runtime";
import { createRoot } from "react-dom/client";
import { installDialogDom } from "./helpers/sharedUi.mjs";

test("a failed lazy screen offers reload and preserves browser order data", async () => {
  const dom = new JSDOM("<html><body><div id='root'></div></body></html>", {
    url: "http://192.168.1.20:5175/login",
  });
  const restore = installDialogDom(dom.window);
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  dom.window.localStorage.setItem("retained-order", "pending request");
  let reloads = 0;
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(
      readFileSync(new URL("../src/app/AppErrorBoundary.tsx", import.meta.url), "utf8"),
      {
        fileName: "AppErrorBoundary.tsx",
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
        },
      },
    ).outputText,
    {
      exports,
      window: {
        location: {
          reload: () => {
            reloads++;
          },
        },
      },
      require(name) {
        if (name === "react") return React;
        if (name === "react/jsx-runtime") return jsx;
        throw Error(`Unexpected recovery dependency ${name}`);
      },
    },
  );
  const root = createRoot(document.getElementById("root"), { onCaughtError() {} });
  try {
    await act(() =>
      root.render(
        React.createElement(
          exports.AppErrorBoundary,
          null,
          React.createElement("p", null, "Working screen"),
        ),
      ),
    );
    assert.match(document.body.textContent, /Working screen/);
    const BrokenScreen = lazy(() =>
      Promise.reject(new TypeError("Importing a module script failed")),
    );
    await act(async () => {
      root.render(
        React.createElement(
          exports.AppErrorBoundary,
          null,
          React.createElement(Suspense, { fallback: "Loading" }, React.createElement(BrokenScreen)),
        ),
      );
    });
    assert.match(document.querySelector("[role=alert]").textContent, /This screen could not load/);
    await act(() => document.querySelector("button").click());
    assert.equal(reloads, 1);
    assert.equal(dom.window.localStorage.getItem("retained-order"), "pending request");
  } finally {
    await act(() => root.unmount());
    restore();
    dom.window.close();
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  }
});

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { installDialogDom, sharedUiLoader } from "./helpers/sharedUi.mjs";

const dom = new JSDOM("<html><body></body></html>", { url: "http://localhost" });
const restore = installDialogDom(dom.window);
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const React = await import("react"),
  jsx = await import("react/jsx-runtime");
const { createRoot } = await import("react-dom/client");
const load = await sharedUiLoader(React, jsx);
const { Button } = load("Button"),
  { Input, Textarea, Select, Checkbox, Switch } = load("Fields"),
  { FormField } = load("FormField"),
  { ConfirmDialog } = load("ConfirmDialog");
const h = React.createElement;
const act = async (action) =>
  React.act(async () => {
    await action?.();
  });
async function mount(child) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(() => root.render(child));
  return {
    host,
    render: (child) => act(() => root.render(child)),
    close: async () => {
      await act(() => root.unmount());
      await new Promise((done) => setTimeout(done, 10));
      host.remove();
    },
  };
}
after(async () => {
  await new Promise((done) => setTimeout(done, 10));
  restore();
  dom.window.close();
  delete globalThis.IS_REACT_ACT_ENVIRONMENT;
});

test("buttons default to a safe form type, forward refs and block clicks while busy", async () => {
  let submitted = 0,
    clicked = 0;
  const ref = React.createRef();
  const content = (busy = false) =>
    h(
      "form",
      {
        onSubmit: (event) => {
          event.preventDefault();
          submitted++;
        },
      },
      h(Button, { ref, busy, onClick: () => clicked++ }, "Save"),
    );
  const view = await mount(content());
  try {
    assert.equal(ref.current.tagName, "BUTTON");
    await act(() => ref.current.click());
    assert.equal(clicked, 1);
    assert.equal(submitted, 0);
    await view.render(content(true));
    assert.equal(ref.current.disabled, true);
    assert.equal(ref.current.getAttribute("aria-busy"), "true");
    await act(() => ref.current.click());
    assert.equal(clicked, 1);
  } finally {
    await view.close();
  }
});

test("form controls connect labels, descriptions and errors while preserving native attributes and refs", async () => {
  const ref = React.createRef();
  const view = await mount(
    h(
      FormField,
      { id: "shop-name", label: "Shop name", description: "Public name", error: "Required" },
      h(Input, {
        ref,
        name: "shopName",
        required: true,
        maxLength: 120,
        defaultValue: "Maple",
        "aria-describedby": "extra-help",
      }),
    ),
  );
  try {
    const input = ref.current;
    assert.equal(view.host.querySelector("label").control, input);
    assert.equal(input.value, "Maple");
    assert.equal(input.name, "shopName");
    assert.equal(input.maxLength, 120);
    assert.equal(input.getAttribute("aria-invalid"), "true");
    assert.equal(
      input.getAttribute("aria-describedby"),
      "shop-name-description shop-name-error extra-help",
    );
    assert.equal(view.host.querySelector('[role="alert"]').textContent, "Required");
    await view.render(
      h(FormField, { id: "shop-name", label: "Shop name" }, h(Input, { ref, disabled: true })),
    );
    assert.equal(ref.current.disabled, true);
    assert.equal(ref.current.getAttribute("aria-invalid"), "false");
    assert.equal(ref.current.hasAttribute("aria-describedby"), false);
  } finally {
    await view.close();
  }
});

test("native select/textarea/checkbox and switch retain values, events and form behavior", async () => {
  let picked = "",
    checked = false,
    switched = false;
  const view = await mount(
    h(
      "form",
      null,
      h(Textarea, { name: "note", defaultValue: "Less sugar" }),
      h(
        Select,
        {
          name: "type",
          onChange: (event) => {
            picked = event.target.value;
          },
        },
        h("option", { value: "tea" }, "Tea"),
        h("option", { value: "coffee" }, "Coffee"),
      ),
      h(
        "label",
        null,
        h(Checkbox, {
          name: "receipt",
          onChange: (event) => {
            checked = event.target.checked;
          },
        }),
        "Receipt",
      ),
      h(Switch, {
        checked: false,
        onCheckedChange: (value) => {
          switched = value;
        },
        "aria-label": "Stock tracking",
      }),
    ),
  );
  try {
    const select = view.host.querySelector("select");
    select.value = "coffee";
    await act(() => select.dispatchEvent(new window.Event("change", { bubbles: true })));
    await act(() => view.host.querySelector("input").click());
    await act(() => view.host.querySelector('[role="switch"]').click());
    assert.equal(picked, "coffee");
    assert.equal(checked, true);
    assert.equal(switched, true);
    assert.equal(view.host.querySelector("textarea").value, "Less sugar");
    assert.equal(view.host.querySelector('[role="switch"]').type, "button");
  } finally {
    await view.close();
  }
});

test("confirmation dialogs name their purpose, focus Cancel, trap Tab and restore the opener", async () => {
  let cancel = 0,
    confirm = 0;
  const opener = document.createElement("button");
  opener.textContent = "Delete item";
  document.body.append(opener);
  opener.focus();
  const content = (open, busy = false) =>
    h(ConfirmDialog, {
      open,
      title: "Remove item?",
      description: "This removes the selected item.",
      isBusy: busy,
      onCancel: () => cancel++,
      onConfirm: () => confirm++,
    });
  const view = await mount(content(true));
  try {
    const dialog = document.querySelector('[role="dialog"]');
    assert.equal(dialog.getAttribute("aria-modal"), "true");
    assert.equal(
      document.getElementById(dialog.getAttribute("aria-labelledby")).textContent,
      "Remove item?",
    );
    assert.equal(
      document.getElementById(dialog.getAttribute("aria-describedby")).textContent,
      "This removes the selected item.",
    );
    assert.equal(document.activeElement.textContent, "Cancel");
    const buttons = [...dialog.querySelectorAll("button")];
    buttons.at(-1).focus();
    await act(() =>
      buttons
        .at(-1)
        .dispatchEvent(
          new window.KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }),
        ),
    );
    assert.equal(document.activeElement, buttons[0]);
    await act(() =>
      document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
    );
    assert.equal(cancel, 1);
    assert.equal(confirm, 0);
    await view.render(content(false));
    await new Promise((done) => setTimeout(done, 10));
    assert.equal(document.activeElement, opener);
  } finally {
    await view.close();
    opener.remove();
  }
});

test("busy dialogs refuse Escape, backdrop dismissal and repeated confirmation", async () => {
  let canceled = 0,
    confirmed = 0;
  const view = await mount(
    h(ConfirmDialog, {
      open: true,
      title: "Delete?",
      isBusy: true,
      onCancel: () => canceled++,
      onConfirm: () => confirmed++,
    }),
  );
  try {
    const dialog = document.querySelector('[role="dialog"]');
    assert.equal(document.activeElement, dialog);
    await act(() =>
      document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
    );
    await act(() => {
      for (const button of dialog.querySelectorAll("button")) button.click();
    });
    const overlay = document.querySelector(".ui-dialog-overlay");
    await act(() => overlay.dispatchEvent(new window.MouseEvent("pointerdown", { bubbles: true })));
    assert.equal(canceled, 0);
    assert.equal(confirmed, 0);
    assert.ok(document.querySelector('[role="dialog"]'));
  } finally {
    await view.close();
  }
});

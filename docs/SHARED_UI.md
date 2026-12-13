# Shared UI foundation

Phase 7's first milestone centralizes reusable presentation while retaining the existing colour
scheme. Business rules remain in feature modules. No theme selector, customer-specific source
branch, billing restriction or deployment setting is introduced.

## Where to change shared styles

| Concern | Source |
| --- | --- |
| Existing light/dark colours and base radius | `frontend_pos/src/styles/theme.css` (unchanged) |
| Shared spacing, typography, sizing, states and component classes | `frontend_pos/src/styles/shared-ui.css` |
| Self-hosted Myanmar font | `frontend_pos/src/styles/fonts.css` |
| Primitive behaviour and native prop/ref forwarding | `frontend_pos/src/shared/ui/` |

The shared font stack uses the operating system sans-serif font and bundled Noto Sans Myanmar;
there are no external font requests. The original font file and OFL notices remain unchanged.
Spacing uses a 4px grid. Default field/button/icon-button height is 44px, small buttons 40px and
large buttons 48px. Form controls use 16px type, labels/buttons 14px and helper text 13px.
Radii derive from the existing theme. Focus rings use the existing ring colour; errors use the
existing destructive colour. Shared spinners and skeletons respect reduced-motion preferences.

Legacy button font defaults now sit in the base CSS layer, allowing explicit utility classes
and shared button styles to work as intended. This can change compact legacy button text
previously forced to 16px; inspect those screens during the gradual rollout. Legacy text fields
retain the shared 16px size so mobile focus does not introduce text zoom.

## Component API

- `Button`: primary, secondary, outline, ghost and destructive variants; small/default/large/icon
  sizes. Defaults to `type="button"` to avoid unintended submissions. Use explicit `type="submit"`
  for form submission. `busy` disables interaction, sets `aria-busy` and adds a decorative spinner.
  Supply meaningful visible text or an `aria-label` for every icon-only action.
- `Input`, `Textarea`, `Select`, `Checkbox`: native elements retaining refs, event handlers,
  names, values, constraints and disabled semantics. Native selects keep platform keyboard
  behavior. Use `Checkbox` rather than `Input type="checkbox"` for the check control style.
- `Switch`: controlled native button with `role="switch"`, `checked`, `onCheckedChange` and
  `aria-checked`; it never submits a form. Give it a visible associated label or `aria-label`.
- `FormField`: a label, optional description and error around a control. Supply a unique `id`.
  Context associates `Input`/`Textarea`/`Select` with the label, description and error, sets
  `aria-invalid` and appends any caller-provided `aria-describedby`. Validation rules stay in
  the screen/form library; this component displays their result. Use separate fields for
  separate labelled controls, and keep any explicit child ID consistent with the field ID.
- `Card`, `CardHeader`, `CardBody`: shared panel surface, borders and padding. `Card` defaults
  to `section`, with `as="div"` for purely visual containers. Give sections an accessible heading.
- `DialogFrame`: uses the existing Radix dependency for a body portal, focus trapping and scroll
  locking. It names the dialog, associates an optional description, restores the opener when
  still present, and scrolls within the viewport. Escape closes idle dialogs; backdrop clicks
  do not dismiss them. `busy` blocks dismissal. Callers must disable their own pending actions.
  Pass `initialFocus` when needed; disabled targets fall back to focus within the dialog.
  Dialogs sit above the existing demo notice; the payment dialog retains its own simulation label.
- `ConfirmDialog` keeps its existing public API and destructive confirmation behavior. It uses
  `DialogFrame` and shared buttons, initially focusing Cancel when available.
- Existing `EmptyState`, `StatusPill` and `Skeleton` reuse the panel/style rules. Status tones
  remain unchanged, labels remain visible and decorative skeletons are hidden from assistive tech.

Utility classes can adjust layout such as width, margin or grid placement. Prefer shared props
for appearance and state. Keep feature-specific colours intentional: the payment dialog retains
its existing blue PromptPay action. Avoid copying a control's CSS into each page.

```tsx
import { Button } from "../../../shared/ui/Button";
import { Input } from "../../../shared/ui/Fields";
import { FormField } from "../../../shared/ui/FormField";

<FormField id="item-name" label="Item name" description="Shown on the menu" error={errors.name}>
  <Input {...register("name")} required maxLength={120} />
</FormField>
<Button type="submit" busy={saving}>{saving ? "Saving…" : "Save"}</Button>
```

## First adoption and verification

Login uses shared card, fields, buttons and checkbox with associated labels and password-manager
autocomplete. Shop profile uses shared card/header, text/file inputs, receipt textareas, Wi-Fi
checkboxes and save/discard actions. Existing form validation, upload limits, saved values and
API handlers are retained. The payment dialog retains order review, cash/change calculations,
printing choice, PromptPay, retry flow and simulation labels while sharing the dialog and controls.

`npm run test:ui --prefix frontend_pos` covers native props/refs, form semantics, field error
associations, busy interaction, keyboard focus, Tab trapping, Escape and focus return. Existing
screen/payment suites exercise the adopted controls with real Radix dialogs; DOM queries account
for body portals. Broad browser and physical-device acceptance remain manual.

The full frontend suite passed 179 tests with no failures/skips. The visitor build and targeted
ESLint checks passed. Android debug assembly and its 32 native tests passed; no installation
occurred. A final focused check also verifies initial focus in a busy dialog. Backend code,
database migrations, print formatters, native identifiers and the colour-token file are unchanged.

## Continue the rollout

After reviewing the first screens, migrate remaining admin forms and manually rendered modal
panels in small groups, followed by waiter/customer controls. Preserve each screen's permissions,
payment/stock semantics and print behavior. Custom multi-selects, tooltip keyboard behavior and
screen-specific layouts remain future adoption work; they have not all been replaced here.
Printing/PDF layouts and native platform UI have separate layout requirements and keep their
existing implementations. Hosting remains a final milestone.

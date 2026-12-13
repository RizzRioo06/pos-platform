import {
  forwardRef,
  type InputHTMLAttributes,
  type TextareaHTMLAttributes,
  type SelectHTMLAttributes,
  type ButtonHTMLAttributes,
} from "react";
import { useFormField } from "./FormField";
import { cn } from "./utils";

function useFieldAttributes(props: {
  id?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: InputHTMLAttributes<HTMLInputElement>["aria-invalid"];
}) {
  const field = useFormField();
  return {
    id: props.id ?? field.id,
    "aria-invalid": props["aria-invalid"] ?? field.invalid,
    "aria-describedby":
      [field.describedBy, props["aria-describedby"]].filter(Boolean).join(" ") || undefined,
  };
}
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className, ...props }, ref) {
    const attributes = useFieldAttributes(props);
    return <input {...props} {...attributes} ref={ref} className={cn("ui-field", className)} />;
  },
);
export const Textarea = forwardRef<
  HTMLTextAreaElement,
  TextareaHTMLAttributes<HTMLTextAreaElement>
>(function Textarea({ className, ...props }, ref) {
  const attributes = useFieldAttributes(props);
  return (
    <textarea
      {...props}
      {...attributes}
      ref={ref}
      className={cn("ui-field ui-textarea", className)}
    />
  );
});
export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(
  function Select({ className, children, ...props }, ref) {
    const attributes = useFieldAttributes(props);
    return (
      <select {...props} {...attributes} ref={ref} className={cn("ui-field ui-select", className)}>
        {children}
      </select>
    );
  },
);
export const Checkbox = forwardRef<
  HTMLInputElement,
  Omit<InputHTMLAttributes<HTMLInputElement>, "type">
>(function Checkbox({ className, ...props }, ref) {
  return <input {...props} type="checkbox" ref={ref} className={cn("ui-checkbox", className)} />;
});
interface SwitchProps extends Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "onChange" | "role" | "aria-checked"
> {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}
export const Switch = forwardRef<HTMLButtonElement, SwitchProps>(function Switch(
  { checked, onCheckedChange, className, onClick, ...props },
  ref,
) {
  return (
    <button
      {...props}
      ref={ref}
      type="button"
      role="switch"
      aria-checked={checked}
      className={cn("ui-switch", className)}
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented) onCheckedChange(!checked);
      }}
    >
      <span className="ui-switch-track" aria-hidden="true">
        <span />
      </span>
    </button>
  );
});

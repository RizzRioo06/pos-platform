import { createContext, useContext, type ReactNode } from "react";
import { cn } from "./utils";

const FieldContext = createContext<{ id?: string; describedBy?: string; invalid?: boolean }>({});
export const useFormField = () => useContext(FieldContext);

export function FormField({
  id,
  label,
  description,
  error,
  children,
  className,
}: {
  id: string;
  label: ReactNode;
  description?: ReactNode;
  error?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const describedBy =
    [description ? `${id}-description` : "", error ? `${id}-error` : ""]
      .filter(Boolean)
      .join(" ") || undefined;
  return (
    <FieldContext.Provider value={{ id, describedBy, invalid: Boolean(error) }}>
      <div className={cn("ui-form-field", className)}>
        <label className="ui-label" htmlFor={id}>
          {label}
        </label>
        {children}
        {description && (
          <p className="ui-field-description" id={`${id}-description`}>
            {description}
          </p>
        )}
        {error && (
          <p className="ui-field-error" id={`${id}-error`} role="alert">
            {error}
          </p>
        )}
      </div>
    </FieldContext.Provider>
  );
}

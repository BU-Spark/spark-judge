import {
  cloneElement,
  isValidElement,
  useEffect,
  useId,
  useState,
  type InputHTMLAttributes,
  type ReactElement,
  type ReactNode,
} from "react";

/**
 * Label, control, hint, and error, wired together. The single child control
 * receives the generated `id` and `aria-describedby`, so labels always work
 * for screen readers and clicks.
 */
export function Field({
  label,
  hint,
  error,
  optional,
  className,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  optional?: boolean;
  className?: string;
  children: ReactElement<{ id?: string; "aria-describedby"?: string; "aria-invalid"?: boolean }>;
}) {
  const generatedId = useId();
  const childId = isValidElement(children) ? children.props.id : undefined;
  const id = childId ?? generatedId;
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(" ") || undefined;

  return (
    <div className={className ? `admin-field ${className}` : "admin-field"}>
      <label htmlFor={id} className="admin-field-label">
        {label}
        {optional && <span className="admin-field-optional">Optional</span>}
      </label>
      {cloneElement(children, {
        id,
        "aria-describedby": describedBy,
        ...(error ? { "aria-invalid": true } : {}),
      })}
      {error && (
        <p id={errorId} className="admin-field-error">
          {error}
        </p>
      )}
      {hint && (
        <p id={hintId} className="admin-field-hint">
          {hint}
        </p>
      )}
    </div>
  );
}

/** A labelled checkbox with an optional line of supporting text. */
export function Checkbox({
  checked,
  onChange,
  label,
  hint,
  disabled,
  className,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: ReactNode;
  hint?: ReactNode;
  disabled?: boolean;
  className?: string;
}) {
  const id = useId();
  return (
    <div className={className ? `admin-check ${className}` : "admin-check"}>
      <input
        id={id}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        aria-describedby={hint ? `${id}-hint` : undefined}
      />
      <div>
        <label htmlFor={id}>{label}</label>
        {hint && (
          <p id={`${id}-hint`} className="admin-field-hint">
            {hint}
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * Number input that lets people clear and retype the value. The parent only
 * hears about valid numbers; blur restores the last valid value.
 */
export function NumberInput({
  value,
  onChange,
  min,
  max,
  step = 1,
  ...props
}: {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type" | "min" | "max" | "step">) {
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    setDraft((current) => (Number(current) === value && current !== "" ? current : String(value)));
  }, [value]);

  const clamp = (next: number) =>
    Math.min(max ?? Number.POSITIVE_INFINITY, Math.max(min ?? Number.NEGATIVE_INFINITY, next));

  return (
    <input
      {...props}
      type="number"
      inputMode="decimal"
      className={props.className ? `admin-input ${props.className}` : "admin-input"}
      min={min}
      max={max}
      step={step}
      value={draft}
      onChange={(event) => {
        setDraft(event.target.value);
        const parsed = Number.parseFloat(event.target.value);
        if (Number.isFinite(parsed)) onChange(clamp(parsed));
      }}
      onBlur={(event) => {
        setDraft(String(value));
        props.onBlur?.(event);
      }}
    />
  );
}

/** Shared class for native inputs, selects, and textareas. */
export const inputClass = "admin-input";

export function FieldGrid({ children, columns = 2 }: { children: ReactNode; columns?: 1 | 2 | 3 }) {
  return (
    <div className="admin-field-grid" data-columns={columns}>
      {children}
    </div>
  );
}

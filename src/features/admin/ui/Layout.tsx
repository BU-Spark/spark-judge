import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

/**
 * A titled block of a page. Use one per job ("Judging", "Prizes"); nest plain
 * content inside rather than more panels.
 */
export function Section({
  id,
  title,
  description,
  actions,
  children,
  tone = "default",
  headingLevel = 2,
}: {
  id?: string;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  tone?: "default" | "quiet" | "danger";
  headingLevel?: 2 | 3;
}) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  const headingId = id ? `${id}-title` : undefined;
  return (
    <section id={id} className="admin-section" data-tone={tone} aria-labelledby={headingId}>
      <header className="admin-section-header">
        <div>
          <Heading id={headingId}>{title}</Heading>
          {description && <p>{description}</p>}
        </div>
        {actions && <div className="admin-section-actions">{actions}</div>}
      </header>
      {children}
    </section>
  );
}

export type BadgeTone = "neutral" | "info" | "success" | "warning" | "danger" | "accent";

export function Badge({ tone = "neutral", children }: { tone?: BadgeTone; children: ReactNode }) {
  return (
    <span className="admin-badge" data-tone={tone}>
      {children}
    </span>
  );
}

/** An inline message. Use `danger` only for failures; `warning` for blockers. */
export function Notice({
  tone = "info",
  title,
  children,
  actions,
  live = false,
}: {
  tone?: "info" | "warning" | "danger" | "success";
  title?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  /** Announce politely when it appears or changes (e.g. an import result). */
  live?: boolean;
}) {
  const icon: IconName = tone === "success" ? "check" : tone === "info" ? "info" : "alert";
  return (
    <div className="admin-notice" data-tone={tone} role={tone === "danger" ? "alert" : live ? "status" : undefined}>
      <Icon name={icon} />
      <div className="admin-notice-body">
        {title && <p className="admin-notice-title">{title}</p>}
        {children && <div className="admin-notice-text">{children}</div>}
        {actions && <div className="admin-notice-actions">{actions}</div>}
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  children,
  action,
}: {
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="admin-empty">
      <p className="admin-empty-title">{title}</p>
      {children && <p className="admin-empty-text">{children}</p>}
      {action && <div className="admin-empty-action">{action}</div>}
    </div>
  );
}

/** A row of label/value figures. Values use tabular numbers. */
export function Stats({ items }: { items: Array<{ label: ReactNode; value: ReactNode; hint?: ReactNode }> }) {
  return (
    <dl className="admin-stats">
      {items.map((item, index) => (
        <div key={index}>
          <dt>{item.label}</dt>
          <dd>{item.value}</dd>
          {item.hint && <p>{item.hint}</p>}
        </div>
      ))}
    </dl>
  );
}

/** Buttons that switch between views of the same content. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Array<{ value: T; label: ReactNode; count?: number }>;
  onChange: (value: T) => void;
}) {
  return (
    <div className="admin-segmented-control" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
          {typeof option.count === "number" && <span className="admin-count">{option.count}</span>}
        </button>
      ))}
    </div>
  );
}

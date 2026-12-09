import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Link, type LinkProps } from "react-router-dom";
import { Icon, type IconName } from "./Icon";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "md" | "sm";

type CommonProps = {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: IconName;
  /** Icon-only buttons must pass `aria-label`. */
  iconOnly?: boolean;
  className?: string;
  children?: ReactNode;
};

function classes(className?: string) {
  return className ? `admin-button ${className}` : "admin-button";
}

function Content({
  icon,
  iconOnly,
  busy,
  children,
}: {
  icon?: IconName;
  iconOnly?: boolean;
  busy?: boolean;
  children?: ReactNode;
}) {
  return (
    <>
      {busy ? (
        <span className="admin-spinner" aria-hidden="true" />
      ) : (
        icon && <Icon name={icon} size={iconOnly ? 18 : 16} />
      )}
      {!iconOnly && children}
    </>
  );
}

/**
 * The one admin button. Primary is reserved for the main action of a view;
 * everything else is secondary or ghost. `busy` keeps the width and disables
 * the button while a request is in flight.
 */
export function Button({
  variant = "secondary",
  size = "md",
  icon,
  iconOnly,
  busy = false,
  busyLabel,
  className,
  children,
  type = "button",
  disabled,
  ...props
}: CommonProps & {
  busy?: boolean;
  busyLabel?: ReactNode;
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type={type}
      className={classes(className)}
      data-variant={variant}
      data-size={size}
      data-icon-only={iconOnly || undefined}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      {...props}
    >
      <Content icon={icon} iconOnly={iconOnly} busy={busy}>
        {busy && busyLabel ? busyLabel : children}
      </Content>
    </button>
  );
}

/** A router link that looks like a button. */
export function ButtonLink({
  variant = "secondary",
  size = "md",
  icon,
  iconOnly,
  className,
  children,
  ...props
}: CommonProps & LinkProps) {
  return (
    <Link
      className={classes(className)}
      data-variant={variant}
      data-size={size}
      data-icon-only={iconOnly || undefined}
      {...props}
    >
      <Content icon={icon} iconOnly={iconOnly}>
        {children}
      </Content>
    </Link>
  );
}

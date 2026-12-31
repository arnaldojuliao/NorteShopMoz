"use client";

import Link from "next/link";
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

type Variant = "primary" | "secondary" | "outline" | "ghost" | "danger" | "dark";
type Size = "sm" | "md" | "lg";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  href?: string;
  /** Só com `href`: abrir noutra aba (ex.: «Ver na loja» a partir do painel). */
  target?: string;
  rel?: string;
  fullWidth?: boolean;
  children: ReactNode;
}

const variants: Record<Variant, string> = {
  // `bg-brand*` (e não `bg-primary-*`): o azul como superfície tem de manter o
  // tom da marca no tema escuro — os shades `primary-*` clareiam para servir texto.
  primary:
    "bg-gradient-to-b from-brand to-brand-strong text-white shadow-md shadow-brand/25 hover:from-brand-strong hover:to-brand-deep active:from-brand-deep active:to-brand-deep",
  secondary:
    "bg-primary-50 text-primary-700 hover:bg-primary-100 active:bg-primary-200/70",
  outline:
    "border border-border-control bg-surface text-slate-800 shadow-xs hover:border-primary-600 hover:text-primary-700 active:bg-slate-50",
  ghost: "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
  danger: "bg-danger text-white shadow-md shadow-danger/25 hover:bg-danger-strong",
  dark: "bg-navy-900 text-white shadow-md shadow-navy-950/30 hover:bg-navy-800",
};

const sizes: Record<Size, string> = {
  sm: "min-h-11 px-4 text-sm gap-1.5 rounded-xl",
  md: "min-h-11 px-5 text-sm gap-2 rounded-xl",
  lg: "min-h-12 px-6 text-base gap-2 rounded-xl",
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "primary", size = "md", loading, href, target, rel, fullWidth, className, children, disabled, ...rest },
  ref,
) {
  const classes = cn(
    "inline-flex cursor-pointer select-none items-center justify-center font-semibold transition-all duration-200",
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600",
    "disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-60 disabled:shadow-none",
    "active:scale-[0.98]",
    variants[variant],
    sizes[size],
    fullWidth && "w-full",
    className,
  );

  const content = (
    <>
      {loading && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {children}
    </>
  );

  if (href) {
    return (
      <Link
        href={href}
        className={classes}
        target={target}
        // Abrir noutra aba sem `noopener` deixa a página de destino manipular
        // `window.opener` (tabnabbing) — aplica-se sempre que target é _blank.
        rel={rel ?? (target === "_blank" ? "noopener noreferrer" : undefined)}
      >
        {content}
      </Link>
    );
  }

  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={classes}
      {...rest}
    >
      {content}
    </button>
  );
});

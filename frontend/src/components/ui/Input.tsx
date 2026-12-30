"use client";

import { forwardRef, useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

const fieldBase =
  "w-full rounded-xl border border-slate-300 bg-surface px-4 text-sm text-slate-900 placeholder:text-slate-400 inset-shadow-2xs transition focus:border-primary-500 focus:ring-4 focus:ring-primary-500/15 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-50";

interface FieldWrapperProps {
  label?: string;
  error?: string;
  hint?: string;
  children: (fieldId: string, describedBy?: string, invalid?: boolean) => React.ReactNode;
  id?: string;
  required?: boolean;
}

function FieldWrapper({ label, error, hint, children, id, required }: FieldWrapperProps) {
  const autoId = useId();
  const fieldId = id ?? autoId;
  const errorId = `${fieldId}-error`;
  const hintId = `${fieldId}-hint`;
  const describedBy = error ? errorId : hint ? hintId : undefined;
  return (
    <div className="flex flex-col gap-1.5">
      {label && (
        <label htmlFor={fieldId} className="text-sm font-medium text-slate-700">
          {label}
          {/* `red-600` (4,8:1) em vez de `red-500` (3,8:1): o asterisco é
              conteúdo de texto, não decoração. */}
          {required && <span className="ml-0.5 text-red-600">*</span>}
        </label>
      )}
      {children(fieldId, describedBy, Boolean(error))}
      {error ? (
        <p id={errorId} className="text-xs font-medium text-red-600">
          {error}
        </p>
      ) : hint ? (
        <p id={hintId} className="text-xs text-slate-500">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  hint?: string;
  /** Ícone decorativo à esquerda do campo (ex.: Mail, Lock). */
  leadingIcon?: React.ReactNode;
  /** Ação/ícone à direita, dentro do campo (ex.: botão mostrar palavra-passe). */
  trailing?: ReactNode;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, error, hint, className, id, required, leadingIcon, trailing, ...rest },
  ref,
) {
  return (
    <FieldWrapper label={label} error={error} hint={hint} id={id} required={required}>
      {(fieldId, describedBy, invalid) => (
        <div className="relative">
          {leadingIcon && (
            <span
              aria-hidden
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
            >
              {leadingIcon}
            </span>
          )}
          <input
            ref={ref}
            id={fieldId}
            required={required}
            aria-invalid={invalid || undefined}
            aria-describedby={describedBy}
            className={cn(
              fieldBase,
              "h-11",
              Boolean(leadingIcon) && "pl-10",
              Boolean(trailing) && "pr-11",
              error && "border-red-400 focus:border-red-500 focus:ring-red-500/15",
              className,
            )}
            {...rest}
          />
          {trailing && (
            <span className="absolute inset-y-0 right-0 flex items-center">{trailing}</span>
          )}
        </div>
      )}
    </FieldWrapper>
  );
});

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
  hint?: string;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { label, error, hint, className, id, required, rows = 3, ...rest },
  ref,
) {
  return (
    <FieldWrapper label={label} error={error} hint={hint} id={id} required={required}>
      {(fieldId, describedBy, invalid) => (
        <textarea
          ref={ref}
          id={fieldId}
          rows={rows}
          required={required}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          className={cn(fieldBase, "py-2.5", error && "border-red-400 focus:border-red-500", className)}
          {...rest}
        />
      )}
    </FieldWrapper>
  );
});

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
  hint?: string;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { label, error, hint, className, id, required, children, ...rest },
  ref,
) {
  return (
    <FieldWrapper label={label} error={error} hint={hint} id={id} required={required}>
      {(fieldId, describedBy, invalid) => (
        <select
          ref={ref}
          id={fieldId}
          required={required}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          className={cn(fieldBase, "h-11 appearance-none bg-[url('data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2212%22%20height%3D%2212%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22%2364748b%22%20stroke-width%3D%222.5%22%3E%3Cpath%20d%3D%22m6%209%206%206%206-6%22%2F%3E%3C%2Fsvg%3E')] bg-[right_0.9rem_center] bg-no-repeat pr-10", error && "border-red-400", className)}
          {...rest}
        >
          {children}
        </select>
      )}
    </FieldWrapper>
  );
});

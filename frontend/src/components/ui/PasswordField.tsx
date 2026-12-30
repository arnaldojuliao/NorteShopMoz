"use client";

import { forwardRef, useState } from "react";
import { Eye, EyeOff, Lock } from "lucide-react";
import { Input, type InputProps } from "@/components/ui/Input";

export interface PasswordFieldProps extends Omit<InputProps, "type" | "leadingIcon" | "trailing"> {
  /** Mostra o cadeado à esquerda (padrão: true). */
  leadingIcon?: boolean;
  /** Nome do campo no rótulo acessível do botão (ex.: «palavra-passe», «confirmação da palavra-passe»). */
  toggleName?: string;
}

/**
 * Campo de palavra-passe com o seu próprio botão de visibilidade.
 *
 * Cada campo tem estado independente — revelar a confirmação não revela a
 * palavra-passe principal — e o botão tem alvo de 44×44 e `aria-pressed`.
 */
export const PasswordField = forwardRef<HTMLInputElement, PasswordFieldProps>(
  function PasswordField({ leadingIcon = true, toggleName, label, ...rest }, ref) {
    const [show, setShow] = useState(false);
    const name =
      toggleName ?? (typeof label === "string" ? label.toLowerCase() : "palavra-passe");

    return (
      <Input
        ref={ref}
        type={show ? "text" : "password"}
        label={label}
        leadingIcon={leadingIcon ? <Lock className="size-4" /> : undefined}
        trailing={
          <button
            type="button"
            onClick={() => setShow((visible) => !visible)}
            aria-label={show ? `Ocultar ${name}` : `Mostrar ${name}`}
            aria-pressed={show}
            className="flex size-11 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600"
          >
            {show ? (
              <EyeOff className="size-4.5" aria-hidden />
            ) : (
              <Eye className="size-4.5" aria-hidden />
            )}
          </button>
        }
        {...rest}
      />
    );
  },
);

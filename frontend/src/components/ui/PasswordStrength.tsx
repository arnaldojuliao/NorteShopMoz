"use client";

import { CheckCircle2, Circle } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Requisitos de força da palavra-passe em tempo real.
 *
 * Regra espelhada do backend (`AuthDtos.PASSWORD_PATTERN`) e do Supabase
 * (`validateStrongPassword`): 8+ caracteres, uma maiúscula, uma minúscula, um
 * número e um símbolo de `@$!%*?&`.
 */
export const PASSWORD_REQUIREMENTS = [
  { label: "8 ou mais caracteres", test: (pw: string) => pw.length >= 8 },
  { label: "Uma letra maiúscula", test: (pw: string) => /[A-Z]/.test(pw) },
  { label: "Uma letra minúscula", test: (pw: string) => /[a-z]/.test(pw) },
  { label: "Um número", test: (pw: string) => /\d/.test(pw) },
  { label: "Um símbolo (@$!%*?&)", test: (pw: string) => /[@$!%*?&]/.test(pw) },
] as const;

export function passwordMeetsAllRequirements(password: string): boolean {
  return PASSWORD_REQUIREMENTS.every((rule) => rule.test(password));
}

export function PasswordStrength({
  password,
  className,
}: {
  password: string;
  className?: string;
}) {
  const met = PASSWORD_REQUIREMENTS.filter((rule) => rule.test(password)).length;
  const level = met === PASSWORD_REQUIREMENTS.length ? 3 : met >= 3 ? 2 : 1;
  const label = level === 3 ? "Forte" : level === 2 ? "Média" : "Fraca";
  const labelColor =
    level === 3 ? "text-emerald-700" : level === 2 ? "text-amber-700" : "text-red-600";
  const barColor =
    level === 3 ? "bg-emerald-600" : level === 2 ? "bg-amber-500" : "bg-red-500";

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <div className="flex items-center gap-2.5">
        <div className="flex flex-1 gap-1" aria-hidden>
          {[1, 2, 3].map((step) => (
            <span
              key={step}
              className={cn(
                "h-1.5 flex-1 rounded-full transition-colors",
                step <= level ? barColor : "bg-slate-200",
              )}
            />
          ))}
        </div>
        <span className={cn("text-xs font-semibold", labelColor)} aria-live="polite">
          Força: {label}
        </span>
      </div>
      <ul className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs" aria-label="Requisitos da palavra-passe">
        {PASSWORD_REQUIREMENTS.map((rule) => {
          const ok = rule.test(password);
          return (
            <li
              key={rule.label}
              className={cn("flex items-center gap-1.5", ok ? "text-emerald-700" : "text-slate-500")}
            >
              {ok ? (
                <CheckCircle2 className="size-3.5 shrink-0" aria-hidden />
              ) : (
                <Circle className="size-3.5 shrink-0" aria-hidden />
              )}
              <span>
                {rule.label}
                <span className="sr-only">{ok ? " — cumprido" : " — em falta"}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

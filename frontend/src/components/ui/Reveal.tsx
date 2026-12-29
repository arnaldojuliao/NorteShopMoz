"use client";

import { cn } from "@/lib/utils";

/**
 * Animação de entrada por CSS (sem depender de hidratação/IntersectionObserver):
 * o conteúdo nunca fica escondido à espera de JavaScript. A animação corre
 * logo no primeiro paint e é desativada com `prefers-reduced-motion`.
 */
export function Reveal({
  children,
  className,
  delay = 0,
}: {
  children: React.ReactNode;
  className?: string;
  delay?: number;
}) {
  return (
    <div
      className={cn("animate-fade-up", className)}
      style={{ animationDelay: `${delay}ms` }}
    >
      {children}
    </div>
  );
}

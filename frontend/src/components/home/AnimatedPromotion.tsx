"use client";

import { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Shield,
  Lock,
  Pause,
  Play,
  Truck,
  RotateCcw,
  MessageSquare,
} from "lucide-react";
import { promotionMessages, type PromotionMessage, type IconName } from "@/lib/store-benefits";
import { cn } from "@/lib/utils";

const iconMap: Record<IconName, React.ComponentType<{ className?: string }>> = {
  CheckCircle2,
  Shield,
  Lock,
  Truck,
  RotateCcw,
  MessageSquare,
  Coins: ({ className }) => <svg className={className} />,
  Package: ({ className }) => <svg className={className} />,
  Star: ({ className }) => <svg className={className} />,
  Headphones: ({ className }) => <svg className={className} />,
};

interface AnimatedPromotionProps {
  messages?: PromotionMessage[];
  intervalMs?: number;
  className?: string;
}

export function AnimatedPromotion({
  messages = promotionMessages,
  intervalMs = 3500,
  className,
}: AnimatedPromotionProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const intervalRef = useRef<number | null>(null);
  const prefersReducedMotion = useRef(false);

  useEffect(() => {
    prefersReducedMotion.current = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    if (prefersReducedMotion.current || paused) return;

    intervalRef.current = window.setInterval(() => {
      setCurrentIndex((prev) => (prev + 1) % messages.length);
    }, intervalMs);

    return () => {
      if (intervalRef.current) {
        window.clearInterval(intervalRef.current);
      }
    };
  }, [messages.length, intervalMs, paused]);

  const currentMessage = messages[currentIndex];
  const IconComponent = iconMap[currentMessage.icon];

  return (
    <div
      className={cn(
        "relative overflow-hidden",
        className
      )}
      role="region"
      aria-label="Mensagens promocionais"
    >
      {/* Animação CSS (não Framer Motion): o conteúdo já vem visível no SSR,
          sem depender da hidratação para aparecer. */}
      <div
        key={currentMessage.id}
        className="flex min-h-[44px] animate-fade-in items-center gap-2 lg:min-h-[56px] lg:gap-3"
      >
          <div
            className={cn(
              "shrink-0 flex items-center justify-center rounded-full bg-primary-100 text-primary-700",
              "size-8 lg:size-10"
            )}
            aria-hidden="true"
          >
            <IconComponent className="size-4 lg:size-5" />
          </div>
          <div className="flex-1 min-w-0">
            <h3 className="font-display font-semibold text-slate-900 text-sm lg:text-base">
              {currentMessage.title}
            </h3>
            <p className="mt-0.5 text-xs lg:text-sm text-slate-600 leading-snug">
              {currentMessage.subtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setPaused((value) => !value)}
            aria-label={paused ? "Retomar mensagens" : "Pausar mensagens"}
            aria-pressed={paused}
            className="flex size-11 shrink-0 items-center justify-center rounded-full text-slate-600 transition hover:bg-primary-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600"
          >
            {paused ? (
              <Play className="size-4" aria-hidden />
            ) : (
              <Pause className="size-4" aria-hidden />
            )}
          </button>
      </div>
    </div>
  );
}
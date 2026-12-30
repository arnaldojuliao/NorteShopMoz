"use client";

import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "area[href]",
  "button:not([disabled])",
  'input:not([disabled]):not([type="hidden"])',
  "select:not([disabled])",
  "textarea:not([disabled])",
  "iframe",
  "object",
  "embed",
  '[tabindex]:not([tabindex="-1"])',
  '[contenteditable]:not([contenteditable="false"])',
  "audio[controls]",
  "video[controls]",
  "details > summary:first-of-type",
].join(",");

/** Pilha de diálogos abertos — só o do topo prende o foco e fecha com Escape. */
const dialogStack: symbol[] = [];
/** Bloqueio de scroll partilhado: vários modais empilhados só libertam o body quando o último fecha. */
let scrollLocks = 0;
let previousBodyOverflow = "";

function getFocusable(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter((el) => {
    if (el.hasAttribute("disabled") || el.getAttribute("aria-hidden") === "true") return false;
    if (el.closest("[inert]")) return false;
    const style = window.getComputedStyle(el);
    return style.display !== "none" && style.visibility !== "hidden";
  });
}

export interface UseDialogOptions {
  /** Chamado ao premir Escape (só quando este é o diálogo do topo). */
  onClose?: () => void;
  /** Elemento a focar ao abrir (ex.: primeiro campo do formulário). */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Repor o foco no elemento que abriu o diálogo ao fechar (padrão: true). */
  restoreFocus?: boolean;
}

/**
 * Comportamento partilhado dos diálogos (modais):
 *  - prende o foco dentro do painel (Tab/Shift+Tab circulam, foco externo é repelido);
 *  - foca o primeiro alvo útil ao abrir e repõe o foco ao fechar;
 *  - fecha com Escape (apenas no diálogo do topo, para não fechar dois de uma vez);
 *  - bloqueia o scroll do body com contagem de referência (modais empilhados).
 */
export function useDialog(
  open: boolean,
  panelRef: RefObject<HTMLElement | null>,
  { onClose, initialFocusRef, restoreFocus = true }: UseDialogOptions = {},
) {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    if (!panel) return;

    const token = Symbol("dialog");
    dialogStack.push(token);
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    scrollLocks += 1;
    if (scrollLocks === 1) {
      previousBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }

    const focusInitial = () => {
      // Um filho pode já ter-se auto-focado (ex.: OtpInput autoFocus): respeitar.
      if (document.activeElement instanceof Node && panel.contains(document.activeElement)) return;
      const explicit = initialFocusRef?.current;
      if (explicit && panel.contains(explicit) && !explicit.hasAttribute("disabled")) {
        explicit.focus({ preventScroll: true });
        return;
      }
      const preferred = panel.querySelector<HTMLElement>("[data-autofocus]");
      if (preferred && !preferred.hasAttribute("disabled")) {
        preferred.focus({ preventScroll: true });
        return;
      }
      // Focar o próprio painel (tabIndex=-1): leitores de ecrã leem o título do
      // diálogo (aria-labelledby) e o Tab seguinte entra no primeiro controlo.
      panel.focus({ preventScroll: true });
    };

    let raf = 0;
    if (typeof requestAnimationFrame === "function") {
      raf = requestAnimationFrame(focusInitial);
    } else {
      focusInitial();
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (dialogStack[dialogStack.length - 1] !== token) return;
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current?.();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = getFocusable(panel);
      if (focusable.length === 0) {
        event.preventDefault();
        panel.focus({ preventScroll: true });
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      const inside = active instanceof Node && panel.contains(active);
      if (event.shiftKey) {
        if (!inside || active === first || active === panel) {
          event.preventDefault();
          last.focus();
        }
      } else if (!inside || active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    const onFocusIn = (event: FocusEvent) => {
      if (dialogStack[dialogStack.length - 1] !== token) return;
      const target = event.target;
      if (target instanceof Node && panel.contains(target)) return;
      const first = getFocusable(panel)[0] ?? panel;
      first.focus({ preventScroll: true });
    };

    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("focusin", onFocusIn);
    return () => {
      if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(raf);
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("focusin", onFocusIn);
      const index = dialogStack.indexOf(token);
      if (index >= 0) dialogStack.splice(index, 1);
      scrollLocks = Math.max(0, scrollLocks - 1);
      if (scrollLocks === 0) document.body.style.overflow = previousBodyOverflow;
      if (restoreFocus && previouslyFocused && document.contains(previouslyFocused)) {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
  }, [open, panelRef, restoreFocus, initialFocusRef]);
}

"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { AuthLoading, AuthShell } from "@/components/auth/AuthShell";
import { useLoginModal } from "@/context/LoginModalContext";

/**
 * O login/registo já não é uma página: é um modal sobre a loja.
 * Quem ainda chegar aqui (links antigos, e-mails) é levado para a home
 * com o modal de login aberto.
 */
export default function EntrarRedirect() {
  const router = useRouter();
  const { openLogin } = useLoginModal();

  useEffect(() => {
    openLogin();
    router.replace("/");
  }, [openLogin, router]);

  return (
    <AuthShell>
      <h1 className="sr-only">Entrar na sua conta</h1>
      <AuthLoading label="A abrir o início de sessão…" />
    </AuthShell>
  );
}

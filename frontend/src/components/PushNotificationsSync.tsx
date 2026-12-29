"use client";

import { useEffect } from "react";
import { useAuth } from "@/context/AuthContext";
import { syncPushSubscription } from "@/lib/push";

/**
 * Mantém sincronizada a subscrição push com a conta atual: se o utilizador já
 * deu permissão de notificações neste dispositivo, (re)regista o endpoint no
 * backend quando a sessão inicia ou muda de conta. Sem permissão não mostra
 * prompt — isso acontece no botão dedicado das notificações/definições.
 */
export function PushNotificationsSync() {
  const { user } = useAuth();
  const userId = user?.id ?? null;

  useEffect(() => {
    if (!userId) return;
    void syncPushSubscription();
  }, [userId]);

  return null;
}

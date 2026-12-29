"use client";

import { useEffect, useState } from "react";
import { Toggle } from "@/components/ui/Toggle";
import { useToast } from "@/context/ToastContext";
import {
  getPushStatus,
  subscribeToPush,
  unsubscribeFromPush,
} from "@/lib/push";

/**
 * Interruptor das notificações push (avisos do sistema mesmo com a app
 * fechada). Só aparece quando o dispositivo suporta e o servidor tem VAPID
 * configurado.
 */
export function PushNotificationsToggle() {
  const { notify } = useToast();
  const [available, setAvailable] = useState(false);
  const [subscribed, setSubscribed] = useState(false);
  const [denied, setDenied] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    void getPushStatus().then((status) => {
      if (!alive) return;
      setAvailable(status.supported && status.serverEnabled);
      setSubscribed(status.subscribed && status.permission === "granted");
      setDenied(status.permission === "denied");
    });
    return () => {
      alive = false;
    };
  }, []);

  if (!available) return null;

  const onChange = async (value: boolean) => {
    if (busy) return;
    setBusy(true);
    if (value) {
      const result = await subscribeToPush();
      if (result === "subscribed") {
        setSubscribed(true);
        setDenied(false);
        notify("Notificações do telemóvel ativadas");
      } else if (result === "denied") {
        setDenied(true);
        notify("Permissão de notificações recusada pelo navegador.", "error");
      } else if (result === "disabled") {
        notify("Notificações push não estão configuradas nesta loja.", "info");
      } else if (result === "unsupported") {
        setAvailable(false);
      } else if (result === "error") {
        notify("Não foi possível ativar as notificações neste dispositivo.", "error");
      }
    } else {
      await unsubscribeFromPush(true);
      setSubscribed(false);
      notify("Notificações do telemóvel desativadas", "info");
    }
    setBusy(false);
  };

  return (
    <Toggle
      checked={subscribed}
      onChange={(value) => void onChange(value)}
      label="Telemóvel — estado do pedido (push)"
      description={
        denied
          ? "Bloqueadas nas definições do navegador. Permita as notificações para este site."
          : "Avisos do sistema que chegam mesmo com a aplicação fechada"
      }
    />
  );
}

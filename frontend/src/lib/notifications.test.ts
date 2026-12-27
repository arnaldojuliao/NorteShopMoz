// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import {
  markNotificationsRead,
  pushNotification,
  readNotifications,
  unreadNotificationsCount,
  useHasUnreadNotifications,
} from "./notifications";

describe("notificações", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("acrescenta notificações e conta as por ler", () => {
    expect(pushNotification("u1", { id: "n1", title: "Pedido registado" })).toBe(true);
    expect(pushNotification("u1", { id: "n2", title: "Pedido enviado" })).toBe(true);
    expect(unreadNotificationsCount("u1")).toBe(2);
    expect(readNotifications("u1").map((n) => n.id)).toEqual(["n2", "n1"]);
  });

  it("não duplica notificações com o mesmo id", () => {
    expect(pushNotification("u1", { id: "n1", title: "Pedido registado" })).toBe(true);
    expect(pushNotification("u1", { id: "n1", title: "Pedido registado" })).toBe(false);
    expect(readNotifications("u1")).toHaveLength(1);
  });

  it("separa notificações por utilizador", () => {
    pushNotification("u1", { id: "n1", title: "Pedido u1" });
    pushNotification("u2", { id: "n2", title: "Pedido u2" });
    expect(readNotifications("u1").map((n) => n.id)).toEqual(["n1"]);
    expect(readNotifications("u2").map((n) => n.id)).toEqual(["n2"]);
  });

  it("marcar como lidas limpa a bolinha", () => {
    pushNotification("u1", { id: "n1", title: "Pedido registado" });
    markNotificationsRead("u1");
    expect(unreadNotificationsCount("u1")).toBe(0);
    expect(readNotifications("u1")[0].read).toBe(true);
  });

  it("o hook reage a notificações novas e à leitura", () => {
    const { result } = renderHook(() => useHasUnreadNotifications("u1"));
    expect(result.current).toBe(false);

    act(() => {
      pushNotification("u1", { id: "n1", title: "Pedido registado" });
    });
    expect(result.current).toBe(true);

    act(() => {
      markNotificationsRead("u1");
    });
    expect(result.current).toBe(false);
  });
});

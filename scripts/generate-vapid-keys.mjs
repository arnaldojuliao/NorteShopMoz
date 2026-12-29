#!/usr/bin/env node
/**
 * Gera um par de chaves VAPID (P-256) para Web Push e imprime as variáveis de
 * ambiente prontas a colar em `.env` / `.env.prod`:
 *
 *   VAPID_PUBLIC_KEY=...
 *   VAPID_PRIVATE_KEY=...
 *   VAPID_SUBJECT=mailto:...
 *
 * Uso: node scripts/generate-vapid-keys.mjs [mailto:suporte@seudominio.com]
 */
import { generateKeyPairSync } from "node:crypto";

const subject = process.argv[2] || "mailto:suporte@norteshopmoz.com";

const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const pubJwk = publicKey.export({ format: "jwk" });
const privJwk = privateKey.export({ format: "jwk" });

const b64url = (value) => Buffer.from(value, "base64url").toString("base64url");
const rawPublic = Buffer.concat([
  Buffer.from([0x04]),
  Buffer.from(pubJwk.x, "base64url"),
  Buffer.from(pubJwk.y, "base64url"),
]);
const vapidPublic = rawPublic.toString("base64url");
const vapidPrivate = b64url(privJwk.d);

console.log(`VAPID_PUBLIC_KEY=${vapidPublic}`);
console.log(`VAPID_PRIVATE_KEY=${vapidPrivate}`);
console.log(`VAPID_SUBJECT=${subject}`);

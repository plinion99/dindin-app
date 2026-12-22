import "server-only";
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { getSetting, setSetting } from "./settings";

// Chaves coladas no app (Pluggy, IA) ficam no banco, criptografadas com AES-256-GCM.
// A chave da criptografia sai do SESSION_SECRET, que só existe no servidor: quem ler o banco não abre nada.
// Se o SESSION_SECRET mudar, elas deixam de abrir e o app pede para colar de novo.
export type SecretName = "pluggy_client_id" | "pluggy_client_secret" | "anthropic_api_key" | "resend_api_key" | "github_token";
const ENV: Record<SecretName, string> = {
  pluggy_client_id: "PLUGGY_CLIENT_ID",
  pluggy_client_secret: "PLUGGY_CLIENT_SECRET",
  anthropic_api_key: "ANTHROPIC_API_KEY",
  resend_api_key: "RESEND_API_KEY",
  github_token: "DINDIN_GITHUB_TOKEN",
};

function key() {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error("SESSION_SECRET não configurado");
  return Buffer.from(hkdfSync("sha256", secret, "dindin", "segredos-v1", 32));
}

export function encrypt(text: string, name: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  c.setAAD(Buffer.from(name));
  const body = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return ["v1", iv.toString("base64"), c.getAuthTag().toString("base64"), body.toString("base64")].join(".");
}

export function decrypt(stored: string, name: string) {
  const [v, iv, tag, body] = stored.split(".");
  if (v !== "v1" || !iv || !tag || !body) return null;
  try {
    const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"), { authTagLength: 16 });
    d.setAAD(Buffer.from(name));
    d.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([d.update(Buffer.from(body, "base64")), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}

// O que foi colado no app vale mais; sem isso, vale a variável do servidor.
export async function getSecret(name: SecretName) {
  const stored = await getSetting(`segredo_${name}`);
  return (stored && decrypt(stored, name)) || process.env[ENV[name]] || null;
}

export const aiConfigured = async () => !!(await getSecret("anthropic_api_key"));
export const pluggyConfigured = async () => (await Promise.all([getSecret("pluggy_client_id"), getSecret("pluggy_client_secret")])).every(Boolean);

export async function setSecret(name: SecretName, value: string | null) {
  await setSetting(`segredo_${name}`, value ? encrypt(value, name) : null);
}

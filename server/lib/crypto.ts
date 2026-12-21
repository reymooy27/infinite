import { randomBytes, createCipheriv, createDecipheriv } from "crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 16;

function keyFromSecret(secret: string): Buffer {
  if (!secret) throw new Error("ENCRYPTION_SECRET not set");
  const key = Buffer.from(secret, "hex");
  if (key.length !== 32) {
    throw new Error("ENCRYPTION_SECRET must be a 64-character hex string (32 bytes)");
  }
  return key;
}

export function encrypt(text: string, secret: string): string {
  const key = keyFromSecret(secret);
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  let encrypted = cipher.update(text, "utf8", "hex");
  encrypted += cipher.final("hex");
  const tag = cipher.getAuthTag();
  return iv.toString("hex") + ":" + tag.toString("hex") + ":" + encrypted;
}

export function decrypt(data: string, secret: string): string {
  const key = keyFromSecret(secret);
  const parts = data.split(":");
  if (parts.length !== 3 || !parts[0] || !parts[1] || parts[2] === undefined) {
    throw new Error("Invalid encrypted payload format");
  }
  const iv = Buffer.from(parts[0], "hex");
  const tag = Buffer.from(parts[1], "hex");
  const encrypted = parts[2];
  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);
  let decrypted = decipher.update(encrypted, "hex", "utf8");
  decrypted += decipher.final("utf8");
  return decrypted;
}

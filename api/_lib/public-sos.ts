import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Redis } from "@upstash/redis";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export type PublicSosRequest = IncomingMessage & {
  body?: unknown;
  url?: string;
};

export type PublicSosResponse = ServerResponse & {
  status(code: number): PublicSosResponse;
  json(body: Record<string, unknown>): PublicSosResponse;
};

export type PublicSosConfig = {
  supabaseUrl: string;
  anonKey: string;
  serviceRoleKey: string;
  turnstileSecret: string;
  redisUrl: string;
  redisToken: string;
  hashSecret: string;
  appUrl: string;
  appOrigin: string;
  appHostname: string;
};

export type PublicSosSmsConfig = PublicSosConfig & {
  accountSid: string;
  authToken: string;
  fromNumber: string;
};

export const PUBLIC_SOS_ATTESTATION_VERSION = "sender-attestation-v1";

const e164Pattern = /^\+[1-9]\d{7,14}$/;
const indianMobileE164Pattern = /^\+91[6-9]\d{9}$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const rateLimitScript = `
local count = redis.call("INCR", KEYS[1])
if count == 1 then
  redis.call("EXPIRE", KEYS[1], ARGV[1])
end
return count
`;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validHttpsOrLocalUrl(value: string): URL | null {
  try {
    const url = new URL(value);
    const localHttp = process.env.NODE_ENV !== "production" &&
      url.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (
      (url.protocol !== "https:" && !localHttp) ||
      url.pathname !== "/" ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    ) {
      return null;
    }
    return url;
  } catch {
    return null;
  }
}

export function readPublicSosConfig(): PublicSosConfig | null {
  const supabaseUrl = process.env.SUPABASE_URL?.trim() ?? "";
  const anonKey = process.env.SUPABASE_ANON_KEY?.trim() ?? "";
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? "";
  const turnstileSecret = process.env.TURNSTILE_SECRET_KEY?.trim() ?? "";
  const redisUrl = process.env.UPSTASH_REDIS_REST_URL?.trim() ?? "";
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim() ?? "";
  const hashSecret = process.env.SOS_HASH_SECRET?.trim() ?? "";
  const appUrl = process.env.PUBLIC_APP_URL?.trim() ?? "";
  const parsedSupabaseUrl = validHttpsOrLocalUrl(supabaseUrl);
  const parsedAppUrl = validHttpsOrLocalUrl(appUrl);

  if (
    !parsedSupabaseUrl ||
    !anonKey ||
    !serviceRoleKey ||
    !turnstileSecret ||
    !redisToken ||
    hashSecret.length < 32 ||
    !parsedAppUrl
  ) {
    return null;
  }

  try {
    const parsedRedisUrl = new URL(redisUrl);
    if (parsedRedisUrl.protocol !== "https:" || !parsedRedisUrl.hostname.endsWith(".upstash.io")) {
      return null;
    }
  } catch {
    return null;
  }

  return {
    supabaseUrl: parsedSupabaseUrl.origin,
    anonKey,
    serviceRoleKey,
    turnstileSecret,
    redisUrl,
    redisToken,
    hashSecret,
    appUrl: parsedAppUrl.origin,
    appOrigin: parsedAppUrl.origin,
    appHostname: parsedAppUrl.hostname,
  };
}

export function readPublicSosSmsConfig(): PublicSosSmsConfig | null {
  const base = readPublicSosConfig();
  const accountSid = process.env.TWILIO_ACCOUNT_SID?.trim() ?? "";
  const authToken = process.env.TWILIO_AUTH_TOKEN?.trim() ?? "";
  const fromNumber = process.env.TWILIO_FROM_NUMBER?.trim() ?? "";

  if (
    !base ||
    !/^AC[a-fA-F0-9]{32}$/.test(accountSid) ||
    !authToken ||
    !e164Pattern.test(fromNumber)
  ) {
    return null;
  }

  return { ...base, accountSid, authToken, fromNumber };
}

export function isPublicSosSmsEnabled(): boolean {
  return process.env.NODE_ENV === "production" &&
    process.env.PUBLIC_SOS_SMS_MODE === "enabled";
}

export function isRecordValue(value: unknown): value is Record<string, unknown> {
  return isRecord(value);
}

export function isValidE164(value: unknown): value is string {
  return typeof value === "string" && e164Pattern.test(value);
}

export function isIndianMobileE164(value: unknown): value is string {
  return typeof value === "string" && indianMobileE164Pattern.test(value);
}

export function isIndiaRequest(request: PublicSosRequest): boolean {
  const country = request.headers["x-vercel-ip-country"];
  return typeof country === "string" && country.trim().toUpperCase() === "IN";
}

export function isValidUuid(value: unknown): value is string {
  return typeof value === "string" && uuidPattern.test(value);
}

export function isJsonRequest(request: PublicSosRequest): boolean {
  const contentType = request.headers["content-type"];
  return typeof contentType === "string" &&
    /^application\/json(?:\s*;|$)/i.test(contentType.trim());
}

export function isSameOrigin(request: PublicSosRequest, config: PublicSosConfig): boolean {
  const origin = request.headers.origin;
  const host = request.headers.host;
  if (typeof origin !== "string" || typeof host !== "string") return false;
  try {
    return new URL(origin).origin === config.appOrigin &&
      host.toLowerCase() === new URL(config.appOrigin).host.toLowerCase();
  } catch {
    return false;
  }
}

export function respondError(
  response: PublicSosResponse,
  statusCode: number,
  error: string,
): void {
  response.status(statusCode).json({ error });
}

export function readBearerToken(request: PublicSosRequest): string | null {
  const authorization = request.headers.authorization;
  if (typeof authorization !== "string") return null;
  const match = /^Bearer\s+([^\s]+)$/i.exec(authorization.trim());
  return match && match[1].length <= 8192 ? match[1] : null;
}

export type AuthenticatedOwner =
  | { ok: true; userId: string }
  | { ok: false; status: 401 | 403 | 503 };

export async function authenticateOwner(
  request: PublicSosRequest,
  config: PublicSosConfig,
): Promise<AuthenticatedOwner> {
  const token = readBearerToken(request);
  if (!token) return { ok: false, status: 401 };

  try {
    const supabase = createClient(config.supabaseUrl, config.anonKey, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    });
    const { data, error } = await supabase.auth.getUser(token);
    if (error) {
      return { ok: false, status: error.status === 400 || error.status === 401 || error.status === 403 ? 401 : 503 };
    }
    if (!data.user) return { ok: false, status: 401 };
    return data.user.is_anonymous === true
      ? { ok: true, userId: data.user.id }
      : { ok: false, status: 403 };
  } catch {
    return { ok: false, status: 503 };
  }
}

export function createServiceClient(config: PublicSosConfig): SupabaseClient {
  return createClient(config.supabaseUrl, config.serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
}

export function createRedis(config: PublicSosConfig): Redis {
  return new Redis({ url: config.redisUrl, token: config.redisToken });
}

export function getClientAddress(request: PublicSosRequest): string {
  const realIp = request.headers["x-real-ip"];
  if (typeof realIp === "string" && realIp.trim().length <= 64) return realIp.trim();
  const forwardedFor = request.headers["x-forwarded-for"];
  const forwarded = typeof forwardedFor === "string"
    ? forwardedFor.split(",").map((part) => part.trim()).filter(Boolean).at(-1)
    : undefined;
  const address = forwarded ?? request.socket.remoteAddress ?? "";
  return address.length <= 64 ? address : "";
}

export function hashIdentifier(value: string, secret: string): string {
  return createHmac("sha256", secret).update(value).digest("hex");
}

export type EncryptedPhone = {
  phone_ciphertext: string;
  phone_iv: string;
  phone_tag: string;
  phone_hash: string;
  phone_last4: string;
};

function derivePhoneKey(secret: string): Buffer {
  return Buffer.from(hkdfSync(
    "sha256",
    Buffer.from(secret, "utf8"),
    Buffer.from("emergency-sos-phone-encryption-v1", "utf8"),
    Buffer.from("recipient-phone", "utf8"),
    32,
  ));
}

export function encryptPhone(phone: string, ownerId: string, secret: string): EncryptedPhone {
  const phoneHash = hashIdentifier(phone, secret);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", derivePhoneKey(secret), iv);
  cipher.setAAD(Buffer.from(`${ownerId}:${phoneHash}`, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(phone, "utf8"), cipher.final()]);

  return {
    phone_ciphertext: ciphertext.toString("base64url"),
    phone_iv: iv.toString("base64url"),
    phone_tag: cipher.getAuthTag().toString("base64url"),
    phone_hash: phoneHash,
    phone_last4: phone.slice(-4),
  };
}

export function decryptPhone(
  encrypted: Pick<EncryptedPhone, "phone_ciphertext" | "phone_iv" | "phone_tag" | "phone_hash">,
  ownerId: string,
  secret: string,
): string {
  const iv = Buffer.from(encrypted.phone_iv, "base64url");
  const tag = Buffer.from(encrypted.phone_tag, "base64url");
  const ciphertext = Buffer.from(encrypted.phone_ciphertext, "base64url");
  if (iv.length !== 12 || tag.length !== 16 || ciphertext.length < 8 || ciphertext.length > 16) {
    throw new Error("invalid_encrypted_phone");
  }

  const decipher = createDecipheriv("aes-256-gcm", derivePhoneKey(secret), iv);
  decipher.setAAD(Buffer.from(`${ownerId}:${encrypted.phone_hash}`, "utf8"));
  decipher.setAuthTag(tag);
  const phone = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  const actualHash = Buffer.from(hashIdentifier(phone, secret), "hex");
  const expectedHash = Buffer.from(encrypted.phone_hash, "hex");
  if (
    !isValidE164(phone) ||
    expectedHash.length !== actualHash.length ||
    !timingSafeEqual(actualHash, expectedHash)
  ) {
    throw new Error("invalid_encrypted_phone");
  }
  return phone;
}

export async function allowRate(
  redis: Redis,
  config: PublicSosConfig,
  scope: string,
  value: string,
  limit: number,
  windowSeconds: number,
): Promise<boolean> {
  const key = `emergency-sos:public:${scope}:${hashIdentifier(value, config.hashSecret)}`;
  const result = await redis.eval(rateLimitScript, [key], [String(windowSeconds)]);
  const count = Number(result);
  if (!Number.isSafeInteger(count) || count < 1) throw new Error("rate_limit_unavailable");
  return count <= limit;
}

export async function verifyTurnstile(
  config: PublicSosConfig,
  token: string,
  action: string,
  request: PublicSosRequest,
): Promise<boolean> {
  if (!token || token.length > 2048) return false;

  try {
    const parameters = new URLSearchParams({
      secret: config.turnstileSecret,
      response: token,
    });
    const remoteIp = getClientAddress(request);
    if (remoteIp) parameters.set("remoteip", remoteIp);

    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: parameters,
      cache: "no-store",
    });
    if (!response.ok) return false;
    const result: unknown = await response.json();
    return isRecord(result) &&
      result.success === true &&
      result.action === action &&
      result.hostname === config.appHostname;
  } catch {
    return false;
  }
}

export function maskPhone(value: string): string {
  return `•••• ${value.slice(-4)}`;
}

export function getRequestBody(request: PublicSosRequest): unknown {
  return request.body;
}

export function safeStringParams(value: unknown): Record<string, string> | null {
  if (!isRecord(value)) return null;
  const entries = Object.entries(value);
  if (entries.some(([, item]) => typeof item !== "string")) return null;
  return Object.fromEntries(entries) as Record<string, string>;
}

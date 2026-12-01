import { createHmac } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Redis } from "@upstash/redis";
import { createClient } from "@supabase/supabase-js";
import twilio from "twilio";

type ApiRequest = IncomingMessage & { body?: unknown };
type ResponseBody = { status?: string; alertId?: string; error?: string; message?: string };
type ApiResponse = ServerResponse & {
  status(code: number): ApiResponse;
  json(body: ResponseBody): ApiResponse;
};

const alertIdPattern = /^sos-[a-zA-Z0-9][a-zA-Z0-9-]{5,119}$/;
const e164Pattern = /^\+[1-9]\d{7,14}$/;
const testMessagePrefix = "SOS TEST ONLY:";
const rateWindowSeconds = 60 * 60;
const rateLimitTtlSeconds = rateWindowSeconds * 2;
const perIpLimit = 5;
const globalLimit = 25;

const rateLimitScript = `
local count = redis.call("INCR", KEYS[1])
if count == 1 then
  redis.call("EXPIRE", KEYS[1], ARGV[1])
end
return count
`;

type ServerConfig = {
  accountSid: string;
  authToken: string;
  fromNumber: string;
  testTo: string;
  redisUrl: string;
  redisToken: string;
};

type SupabaseAuthConfig = {
  url: string;
  anonKey: string;
  adminEmail: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidMessage(value: unknown): value is string {
  return typeof value === "string" &&
    value.trim().length >= 20 &&
    value.trim().length <= 320 &&
    value.trim().startsWith(`${testMessagePrefix} `) &&
    !/[\u0000-\u001f\u007f-\u009f]/.test(value);
}

function readSupabaseAuthConfig(): SupabaseAuthConfig | null {
  const url = process.env.VITE_SUPABASE_URL?.trim();
  const anonKey = process.env.VITE_SUPABASE_ANON_KEY?.trim();
  const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  if (!url || !anonKey || !adminEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail)) return null;

  try {
    const parsedUrl = new URL(url);
    const localHttp = parsedUrl.protocol === "http:" &&
      process.env.NODE_ENV !== "production" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(parsedUrl.hostname);
    if (
      (parsedUrl.protocol !== "https:" && !localHttp) ||
      parsedUrl.username ||
      parsedUrl.password ||
      parsedUrl.search ||
      parsedUrl.hash ||
      parsedUrl.pathname !== "/"
    ) {
      return null;
    }
  } catch {
    return null;
  }

  return { url, anonKey, adminEmail };
}

async function authorizeAdmin(request: ApiRequest, response: ApiResponse): Promise<boolean> {
  const authorization = request.headers.authorization;
  const match = typeof authorization === "string"
    ? /^Bearer\s+([^\s]+)$/i.exec(authorization.trim())
    : null;
  if (!match) {
    respondError(response, 401, "Authentication is required.");
    return false;
  }

  const config = readSupabaseAuthConfig();
  if (!config) {
    respondError(response, 503, "Administrator authentication is unavailable.");
    return false;
  }

  try {
    const supabase = createClient(config.url, config.anonKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
        detectSessionInUrl: false,
      },
    });
    const { data, error } = await supabase.auth.getUser(match[1]);
    if (error) {
      if (error.status === 400 || error.status === 401 || error.status === 403) {
        respondError(response, 401, "The access token is invalid or expired.");
      } else {
        respondError(response, 503, "Administrator authentication is temporarily unavailable.");
      }
      return false;
    }

    const user = data.user;
    if (!user) {
      respondError(response, 401, "The access token is invalid or expired.");
      return false;
    }

    if (
      !user.email_confirmed_at ||
      user.email?.trim().toLowerCase() !== config.adminEmail
    ) {
      respondError(response, 403, "Administrator access is required.");
      return false;
    }

    return true;
  } catch {
    respondError(response, 503, "Administrator authentication is temporarily unavailable.");
    return false;
  }
}

function readConfig(): ServerConfig | null {
  const {
    TWILIO_ACCOUNT_SID,
    TWILIO_AUTH_TOKEN,
    TWILIO_FROM_NUMBER,
    TWILIO_TEST_TO,
    SMS_MODE,
    UPSTASH_REDIS_REST_URL,
    UPSTASH_REDIS_REST_TOKEN,
  } = process.env;

  if (
    SMS_MODE !== "allowlisted-test" ||
    !TWILIO_ACCOUNT_SID ||
    !/^AC[a-fA-F0-9]{32}$/.test(TWILIO_ACCOUNT_SID) ||
    !TWILIO_AUTH_TOKEN ||
    !TWILIO_FROM_NUMBER ||
    !e164Pattern.test(TWILIO_FROM_NUMBER) ||
    !TWILIO_TEST_TO ||
    !e164Pattern.test(TWILIO_TEST_TO) ||
    !UPSTASH_REDIS_REST_URL ||
    !UPSTASH_REDIS_REST_TOKEN
  ) {
    return null;
  }

  try {
    const redisUrl = new URL(UPSTASH_REDIS_REST_URL);
    if (redisUrl.protocol !== "https:" || !redisUrl.hostname.endsWith(".upstash.io")) return null;
  } catch {
    return null;
  }

  return {
    accountSid: TWILIO_ACCOUNT_SID,
    authToken: TWILIO_AUTH_TOKEN,
    fromNumber: TWILIO_FROM_NUMBER,
    testTo: TWILIO_TEST_TO,
    redisUrl: UPSTASH_REDIS_REST_URL,
    redisToken: UPSTASH_REDIS_REST_TOKEN,
  };
}

function headerValue(value: string | string[] | undefined): string | null {
  if (typeof value !== "string") return null;
  return value.split(",")[0].trim() || null;
}

function isSameOrigin(request: ApiRequest): boolean {
  const origin = request.headers.origin;
  const host = request.headers.host;
  const protocol = headerValue(request.headers["x-forwarded-proto"]) ??
    ("encrypted" in request.socket && request.socket.encrypted === true ? "https" : "http");

  if (
    typeof origin !== "string" ||
    !host ||
    (protocol !== "http" && protocol !== "https")
  ) {
    return false;
  }

  try {
    const originUrl = new URL(origin);
    const requestUrl = new URL(`${protocol}://${host}`);
    return originUrl.origin === requestUrl.origin &&
      originUrl.pathname === "/" &&
      !originUrl.search &&
      !originUrl.hash;
  } catch {
    return false;
  }
}

function getClientAddress(request: ApiRequest): string {
  const forwardedFor = request.headers["x-forwarded-for"];
  const proxyAddress = typeof forwardedFor === "string"
    ? forwardedFor.split(",").map((address) => address.trim()).filter(Boolean).at(-1)
    : undefined;
  return proxyAddress ?? request.socket.remoteAddress ?? "unknown";
}

async function incrementRateCounter(redis: Redis, key: string): Promise<number> {
  const result = await redis.eval(
    rateLimitScript,
    [key],
    [String(rateLimitTtlSeconds)],
  );
  const count = Number(result);
  if (!Number.isSafeInteger(count) || count < 1) throw new Error("rate_limit_unavailable");
  return count;
}

function respondError(response: ApiResponse, statusCode: number, error: string): void {
  response.status(statusCode).json({ error });
}

export default async function handler(request: ApiRequest, response: ApiResponse): Promise<void> {
  if (!await authorizeAdmin(request, response)) return;

  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");
    respondError(response, 405, "Method not allowed.");
    return;
  }

  if (!isSameOrigin(request)) {
    respondError(response, 403, "Request origin is not allowed.");
    return;
  }

  const contentType = headerValue(request.headers["content-type"]);
  if (!contentType || !/^application\/json(?:\s*;|$)/i.test(contentType)) {
    respondError(response, 415, "A JSON request body is required.");
    return;
  }

  if (!isRecord(request.body)) {
    respondError(response, 400, "Invalid request body.");
    return;
  }

  const bodyKeys = Object.keys(request.body);
  if (
    bodyKeys.some((key) => key !== "alertId" && key !== "message") ||
    typeof request.body.alertId !== "string" ||
    !alertIdPattern.test(request.body.alertId) ||
    !isValidMessage(request.body.message)
  ) {
    respondError(response, 400, "Invalid alert ID or test message.");
    return;
  }

  const config = readConfig();
  if (!config) {
    respondError(response, 503, "SMS testing is unavailable.");
    return;
  }

  const alertId = request.body.alertId;
  const message = request.body.message.trim();

  try {
    const redis = new Redis({ url: config.redisUrl, token: config.redisToken });
    const hourBucket = Math.floor(Date.now() / (rateWindowSeconds * 1000));
    const ipHash = createHmac("sha256", config.authToken)
      .update(getClientAddress(request))
      .digest("hex");

    const globalCount = await incrementRateCounter(redis, `sos-test-sms:rate:global:${hourBucket}`);
    const ipCount = await incrementRateCounter(redis, `sos-test-sms:rate:ip:${hourBucket}:${ipHash}`);
    if (globalCount > globalLimit || ipCount > perIpLimit) {
      respondError(response, 429, "The SMS test rate limit has been reached.");
      return;
    }

    const reservation = await redis.set(`sos-test-sms:idempotency:${alertId}`, "reserved", { nx: true });
    if (reservation !== "OK") {
      respondError(response, 409, "This alert ID has already been used for a test attempt.");
      return;
    }
  } catch {
    respondError(response, 503, "SMS testing is temporarily unavailable.");
    return;
  }

  try {
    const client = twilio(config.accountSid, config.authToken);
    await client.messages.create({
      from: config.fromNumber,
      to: config.testTo,
      body: message,
    });
  } catch {
    respondError(response, 502, "The SMS request could not be confirmed. This alert ID cannot be retried.");
    return;
  }

  response.status(202).json({
    status: "accepted",
    alertId,
    message: "Twilio accepted the test request; delivery is not confirmed.",
  });
}

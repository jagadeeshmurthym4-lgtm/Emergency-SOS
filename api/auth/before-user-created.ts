import { createHmac, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import type { IncomingMessage, ServerResponse } from "node:http";

type Request = IncomingMessage & { method?: string };
type Response = ServerResponse & {
  status(code: number): Response;
  json(body: Record<string, unknown>): Response;
};

const maxBodyBytes = 64 * 1024;
const signatureToleranceSeconds = 5 * 60;
const geoIpTimeoutMilliseconds = 3000;

export const config = {
  api: { bodyParser: false },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function singleHeader(request: Request, name: string): string | null {
  const value = request.headers[name];
  return typeof value === "string" ? value : null;
}

async function readRawBody(request: Request): Promise<Buffer | null> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  try {
    for await (const chunk of request) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buffer.length;
      if (totalBytes > maxBodyBytes) return null;
      chunks.push(buffer);
    }
    return Buffer.concat(chunks);
  } catch {
    return null;
  }
}

function decodeWebhookSecret(secret: string | undefined): Buffer | null {
  if (!secret?.startsWith("v1,whsec_")) return null;
  const encoded = secret.slice("v1,whsec_".length);
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) {
    return null;
  }
  const key = Buffer.from(encoded, "base64");
  return key.length >= 24 && key.length <= 64 && key.toString("base64") === encoded
    ? key
    : null;
}

function verifyWebhookSignature(
  request: Request,
  rawBody: Buffer,
  secret: Buffer,
  nowSeconds = Math.floor(Date.now() / 1000),
): boolean {
  const webhookId = singleHeader(request, "webhook-id");
  const timestamp = singleHeader(request, "webhook-timestamp");
  const signatures = singleHeader(request, "webhook-signature");
  if (
    !webhookId ||
    webhookId.length > 256 ||
    !timestamp ||
    !/^[0-9]{1,12}$/.test(timestamp) ||
    !signatures ||
    signatures.length > 2048
  ) {
    return false;
  }

  const timestampSeconds = Number(timestamp);
  if (!Number.isSafeInteger(timestampSeconds) ||
    Math.abs(nowSeconds - timestampSeconds) > signatureToleranceSeconds) {
    return false;
  }

  const signedContent = Buffer.concat([
    Buffer.from(`${webhookId}.${timestamp}.`, "utf8"),
    rawBody,
  ]);
  const expected = createHmac("sha256", secret).update(signedContent).digest();
  return signatures.split(/\s+/).some((entry) => {
    const [version, encodedSignature, ...extra] = entry.split(",");
    if (version !== "v1" || !encodedSignature || extra.length > 0) return false;
    if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encodedSignature)) {
      return false;
    }
    const actual = Buffer.from(encodedSignature, "base64");
    return actual.length === expected.length &&
      actual.toString("base64") === encodedSignature &&
      timingSafeEqual(actual, expected);
  });
}

async function isIndianIp(ipAddress: unknown, token: string | undefined): Promise<boolean> {
  if (typeof ipAddress !== "string" || ipAddress.length > 45 || isIP(ipAddress) === 0 || !token) {
    return false;
  }

  try {
    const response = await fetch(
      `https://ipinfo.io/${encodeURIComponent(ipAddress)}/country`,
      {
        method: "GET",
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
        signal: AbortSignal.timeout(geoIpTimeoutMilliseconds),
      },
    );
    if (!response.ok) return false;
    const country = (await response.text()).trim();
    return /^[A-Za-z]{2}$/.test(country) && country.toUpperCase() === "IN";
  } catch {
    return false;
  }
}

function sendError(response: Response, status: number, message: string): void {
  response.status(status).json({
    error: {
      http_code: status,
      message,
    },
  });
}

export default async function handler(request: Request, response: Response): Promise<void> {
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");
    sendError(response, 405, "Method not allowed.");
    return;
  }

  const secret = decodeWebhookSecret(process.env.BEFORE_USER_CREATED_HOOK_SECRET);
  if (!secret) {
    sendError(response, 503, "Signup verification is unavailable.");
    return;
  }

  const rawBody = await readRawBody(request);
  if (!rawBody) {
    sendError(response, 400, "Invalid signup event.");
    return;
  }
  if (!verifyWebhookSignature(request, rawBody, secret)) {
    sendError(response, 401, "Invalid signup event signature.");
    return;
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody.toString("utf8"));
  } catch {
    sendError(response, 400, "Invalid signup event.");
    return;
  }

  if (!isRecord(payload) || !isRecord(payload.user) || !isRecord(payload.metadata) ||
    typeof payload.user.is_anonymous !== "boolean") {
    sendError(response, 400, "Invalid signup event.");
    return;
  }

  if (!payload.user.is_anonymous) {
    response.status(200).json({});
    return;
  }

  const allowed = await isIndianIp(payload.metadata.ip_address, process.env.IPINFO_TOKEN);
  if (!allowed) {
    sendError(response, 403, "Anonymous sign-up is available only in India.");
    return;
  }
  response.status(200).json({});
}

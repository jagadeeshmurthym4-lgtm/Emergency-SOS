import { createHmac } from "node:crypto";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import handler from "../../api/auth/before-user-created";

const webhookSecretBytes = Buffer.from("0123456789abcdef0123456789abcdef");
const webhookSecret = `v1,whsec_${webhookSecretBytes.toString("base64")}`;
const ipInfoToken = "server-only-ipinfo-token";

type TestResult = {
  statusCode: number;
  body: Record<string, unknown> | null;
  headers: Record<string, string>;
};

function signedRequest(
  payload: unknown,
  options: {
    secret?: string;
    secretBytes?: Buffer;
    timestamp?: number;
    signatureOverride?: string;
    bodyOverride?: string;
  } = {},
) {
  const body = options.bodyOverride ?? JSON.stringify(payload);
  const id = "hook-event-123";
  const timestamp = String(options.timestamp ?? Math.floor(Date.now() / 1000));
  const signingKey = options.secretBytes ?? webhookSecretBytes;
  const signature = options.signatureOverride ??
    createHmac("sha256", signingKey)
      .update(`${id}.${timestamp}.${body}`)
      .digest("base64");
  return {
    method: "POST",
    headers: {
      "webhook-id": id,
      "webhook-timestamp": timestamp,
      "webhook-signature": `v1,${signature}`,
    },
    raw: Buffer.from(body),
    secret: options.secret ?? `v1,whsec_${signingKey.toString("base64")}`,
  };
}

function invoke(
  payload: unknown,
  options?: Parameters<typeof signedRequest>[1],
): { result: TestResult; run: Promise<void> } {
  const signed = signedRequest(payload, options);
  vi.stubEnv("BEFORE_USER_CREATED_HOOK_SECRET", signed.secret);
  const result: TestResult = { statusCode: 0, body: null, headers: {} };
  const request = Object.assign(Readable.from([signed.raw]), {
    method: signed.method,
    headers: signed.headers,
  }) as unknown as Parameters<typeof handler>[0];
  const response = {
    status(code: number) {
      result.statusCode = code;
      return response;
    },
    json(body: Record<string, unknown>) {
      result.body = body;
      return response;
    },
    setHeader(name: string, value: string) {
      result.headers[name] = value;
    },
  } as unknown as Parameters<typeof handler>[1];
  return { result, run: handler(request, response) };
}

function makePayload(isAnonymous: boolean, ipAddress: unknown = "203.0.113.10") {
  return {
    metadata: {
      name: "before-user-created",
      ip_address: ipAddress,
    },
    user: {
      is_anonymous: isAnonymous,
      app_metadata: { provider: isAnonymous ? "anonymous" : "email" },
    },
  };
}

describe("Supabase Before User Created hook", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.stubEnv("IPINFO_TOKEN", ipInfoToken);
    fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => "IN\n",
    });
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("allows signed anonymous signup when metadata.ip_address geolocates to India", async () => {
    const consoleSpies = [
      vi.spyOn(console, "log").mockImplementation(() => undefined),
      vi.spyOn(console, "info").mockImplementation(() => undefined),
      vi.spyOn(console, "warn").mockImplementation(() => undefined),
      vi.spyOn(console, "error").mockImplementation(() => undefined),
    ];
    const call = invoke(makePayload(true));
    await call.run;

    expect(call.result.statusCode).toBe(200);
    expect(call.result.body).toEqual({});
    expect(fetchMock).toHaveBeenCalledWith(
      "https://ipinfo.io/203.0.113.10/country",
      expect.objectContaining({
        method: "GET",
        headers: { Authorization: `Bearer ${ipInfoToken}` },
        cache: "no-store",
      }),
    );
    expect(fetchMock.mock.calls[0][0]).not.toContain(ipInfoToken);
    expect(consoleSpies.every((spy) => spy.mock.calls.length === 0)).toBe(true);
    consoleSpies.forEach((spy) => spy.mockRestore());
  });

  it("allows a signed non-anonymous signup without GeoIP or IP metadata", async () => {
    const call = invoke(makePayload(false, null));
    await call.run;

    expect(call.result.statusCode).toBe(200);
    expect(call.result.body).toEqual({});
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects a non-Indian GeoIP country", async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, text: async () => "US" });
    const call = invoke(makePayload(true));
    await call.run;

    expect(call.result.statusCode).toBe(403);
    expect(call.result.body?.error).toMatchObject({ http_code: 403 });
  });

  it("rejects a missing anonymous metadata IP", async () => {
    const payload = makePayload(true);
    delete (payload.metadata as { ip_address?: unknown }).ip_address;
    const call = invoke(payload);
    await call.run;

    expect(call.result.statusCode).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([null, "", "not-an-ip", "999.1.1.1"])(
    "rejects an invalid anonymous metadata IP: %s",
    async (ipAddress) => {
      const call = invoke(makePayload(true, ipAddress));
      await call.run;

      expect(call.result.statusCode).toBe(403);
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    { label: "provider HTTP error", result: { ok: false, text: async () => "" } },
    { label: "malformed country response", result: { ok: true, text: async () => "IN-US" } },
  ])("rejects when GeoIP returns a $label", async ({ result }) => {
    fetchMock.mockResolvedValueOnce(result);
    const call = invoke(makePayload(true));
    await call.run;

    expect(call.result.statusCode).toBe(403);
  });

  it("rejects GeoIP exceptions and timeouts without leaking the IP or token", async () => {
    fetchMock.mockRejectedValueOnce(new DOMException("request timed out", "TimeoutError"));
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const call = invoke(makePayload(true));
    await call.run;

    expect(call.result.statusCode).toBe(403);
    expect(JSON.stringify([call.result.body, consoleSpy.mock.calls])).not.toContain(ipInfoToken);
    expect(JSON.stringify([call.result.body, consoleSpy.mock.calls])).not.toContain("203.0.113.10");
    consoleSpy.mockRestore();
  });

  it("rejects invalid Standard Webhooks signatures before parsing or GeoIP lookup", async () => {
    const call = invoke(makePayload(true), { signatureOverride: "invalid" });
    await call.run;

    expect(call.result.statusCode).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects stale Standard Webhooks timestamps", async () => {
    const call = invoke(makePayload(true), {
      timestamp: Math.floor(Date.now() / 1000) - 301,
    });
    await call.run;

    expect(call.result.statusCode).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects Standard Webhooks timestamps more than five minutes in the future", async () => {
    const call = invoke(makePayload(true), {
      timestamp: Math.floor(Date.now() / 1000) + 301,
    });
    await call.run;

    expect(call.result.statusCode).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects malformed signed payloads", async () => {
    const call = invoke(null, { bodyOverride: "{bad json" });
    await call.run;

    expect(call.result.statusCode).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fails closed when the webhook secret is missing or malformed", async () => {
    const call = invoke(makePayload(false), { secret: "not-a-standard-webhook-secret" });
    await call.run;

    expect(call.result.statusCode).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([24, 32, 64])(
    "accepts a decoded Standard Webhooks secret of %i bytes",
    async (length) => {
      const call = invoke(makePayload(false), {
        secretBytes: Buffer.alloc(length, 0x5a),
      });
      await call.run;

      expect(call.result.statusCode).toBe(200);
      expect(call.result.body).toEqual({});
    },
  );

  it.each([23, 65])(
    "rejects a decoded Standard Webhooks secret of %i bytes",
    async (length) => {
      const call = invoke(makePayload(false), {
        secretBytes: Buffer.alloc(length, 0x5a),
      });
      await call.run;

      expect(call.result.statusCode).toBe(503);
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it("fails closed when the GeoIP token is missing for anonymous signup", async () => {
    vi.stubEnv("IPINFO_TOKEN", "");
    const call = invoke(makePayload(true));
    await call.run;

    expect(call.result.statusCode).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

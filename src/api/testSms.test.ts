import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const redisSet = vi.fn();
  const redisEval = vi.fn();
  const twilioSend = vi.fn();
  const createTwilioClient = vi.fn(() => ({ messages: { create: twilioSend } }));
  const supabaseGetUser = vi.fn();
  const createSupabaseClient = vi.fn(() => ({ auth: { getUser: supabaseGetUser } }));
  return { redisSet, redisEval, twilioSend, createTwilioClient, supabaseGetUser, createSupabaseClient };
});

vi.mock("@upstash/redis", () => ({
  Redis: vi.fn(function RedisMock() {
    return { set: mocks.redisSet, eval: mocks.redisEval };
  }),
}));
vi.mock("twilio", () => ({ default: mocks.createTwilioClient }));
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createSupabaseClient }));

import handler from "../../api/sos/test-sms";

const alertId = "sos-123e4567-e89b-12d3-a456-426614174000";
const message = "SOS TEST ONLY: This is a test message, not an emergency alert.";
const expectedRecipient = "+15555550123";

type TestResult = { statusCode: number; body: Record<string, unknown> | null };

function createRequest(
  body: unknown,
  headers: Record<string, string> = {},
): Parameters<typeof handler>[0] {
  return {
    method: "POST",
    headers: {
      host: "sos.example.test",
      origin: "https://sos.example.test",
      "x-forwarded-proto": "https",
      "x-forwarded-for": "203.0.113.20",
      "content-type": "application/json",
      authorization: "Bearer valid-admin-access-token",
      ...headers,
    },
    body,
    socket: { remoteAddress: "203.0.113.20", encrypted: true },
  } as unknown as Parameters<typeof handler>[0];
}

function createResponse(): { response: Parameters<typeof handler>[1]; result: TestResult } {
  const result: TestResult = { statusCode: 0, body: null };
  const response = {
    status(code: number) {
      result.statusCode = code;
      return response;
    },
    json(body: Record<string, unknown>) {
      result.body = body;
      return response;
    },
    setHeader: vi.fn(),
  } as unknown as Parameters<typeof handler>[1];
  return { response, result };
}

function createCall(body: unknown, headers?: Record<string, string>) {
  const { response, result } = createResponse();
  return {
    result,
    run: handler(createRequest(body, headers), response),
  };
}

function validBody() {
  return { alertId, message };
}

describe("test SMS serverless endpoint", () => {
  beforeEach(() => {
    vi.stubEnv("SMS_MODE", "allowlisted-test");
    vi.stubEnv("TWILIO_ACCOUNT_SID", `AC${"a".repeat(32)}`);
    vi.stubEnv("TWILIO_AUTH_TOKEN", "test-auth-token-not-a-real-secret");
    vi.stubEnv("TWILIO_FROM_NUMBER", "+15555550006");
    vi.stubEnv("TWILIO_TEST_TO", expectedRecipient);
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://demo-db.upstash.io");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-redis-token-not-a-real-secret");
    vi.stubEnv("VITE_SUPABASE_URL", "https://demo-project.supabase.co");
    vi.stubEnv("VITE_SUPABASE_ANON_KEY", "public-anon-key");
    vi.stubEnv("ADMIN_EMAIL", "admin@example.com");
    mocks.redisSet.mockReset().mockResolvedValue("OK");
    mocks.redisEval.mockReset().mockResolvedValue(1);
    mocks.twilioSend.mockReset().mockResolvedValue({ status: "queued" });
    mocks.createTwilioClient.mockClear();
    mocks.supabaseGetUser.mockReset().mockResolvedValue({
      data: { user: { email: "Admin@Example.com", email_confirmed_at: "2026-01-01T00:00:00.000Z" } },
      error: null,
    });
    mocks.createSupabaseClient.mockClear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("rejects requests without a bearer token before contacting providers", async () => {
    const call = createCall(validBody(), { authorization: "" });
    await call.run;

    expect(call.result.statusCode).toBe(401);
    expect(mocks.supabaseGetUser).not.toHaveBeenCalled();
    expect(mocks.redisSet).not.toHaveBeenCalled();
    expect(mocks.twilioSend).not.toHaveBeenCalled();
  });

  it("rejects invalid access tokens with 401", async () => {
    mocks.supabaseGetUser.mockResolvedValue({
      data: { user: null },
      error: { status: 401 },
    });
    const call = createCall(validBody());
    await call.run;

    expect(call.result.statusCode).toBe(401);
    expect(mocks.redisSet).not.toHaveBeenCalled();
    expect(mocks.twilioSend).not.toHaveBeenCalled();
  });

  it("fails closed when administrator authorization is not configured", async () => {
    vi.stubEnv("ADMIN_EMAIL", "");
    const call = createCall(validBody());
    await call.run;

    expect(call.result.statusCode).toBe(503);
    expect(mocks.supabaseGetUser).not.toHaveBeenCalled();
    expect(mocks.redisSet).not.toHaveBeenCalled();
    expect(mocks.twilioSend).not.toHaveBeenCalled();
  });

  it("rejects unconfirmed and non-admin accounts with 403", async () => {
    mocks.supabaseGetUser.mockResolvedValue({
      data: { user: { email: "other@example.com", email_confirmed_at: "2026-01-01T00:00:00.000Z" } },
      error: null,
    });
    const nonAdmin = createCall(validBody());
    await nonAdmin.run;
    expect(nonAdmin.result.statusCode).toBe(403);

    mocks.supabaseGetUser.mockResolvedValue({
      data: { user: { email: "admin@example.com", email_confirmed_at: null } },
      error: null,
    });
    const unconfirmed = createCall(validBody());
    await unconfirmed.run;
    expect(unconfirmed.result.statusCode).toBe(403);
    expect(mocks.redisSet).not.toHaveBeenCalled();
    expect(mocks.twilioSend).not.toHaveBeenCalled();
  });

  it("does not allow anonymous public-session users to access the admin test endpoint", async () => {
    mocks.supabaseGetUser.mockResolvedValue({
      data: { user: { is_anonymous: true, email: null, email_confirmed_at: null } },
      error: null,
    });
    const call = createCall(validBody());
    await call.run;

    expect(call.result.statusCode).toBe(403);
    expect(mocks.twilioSend).not.toHaveBeenCalled();
  });

  it.each([
    ["null body", null],
    ["array body", []],
    ["unexpected fields", { ...validBody(), to: "+919999999999" }],
  ])("rejects %s without sending", async (_label, body) => {
    const call = createCall(body);
    await call.run;

    expect(call.result.statusCode).toBe(400);
    expect(mocks.twilioSend).not.toHaveBeenCalled();
  });

  it("rejects malformed alert IDs", async () => {
    const call = createCall({ ...validBody(), alertId: "alert-123" });
    await call.run;

    expect(call.result.statusCode).toBe(400);
    expect(mocks.redisSet).not.toHaveBeenCalled();
  });

  it.each([
    ["missing test marker", "Please send a message to this test number."],
    ["too long", `SOS TEST ONLY: ${"x".repeat(321)}`],
    ["control characters", `SOS TEST ONLY: ${"x".repeat(30)}\n`],
  ])("rejects invalid message input (%s)", async (_label, testMessage) => {
    const call = createCall({ ...validBody(), message: testMessage });
    await call.run;

    expect(call.result.statusCode).toBe(400);
    expect(mocks.twilioSend).not.toHaveBeenCalled();
  });

  it("rejects cross-origin requests", async () => {
    const call = createCall(validBody(), { origin: "https://attacker.example" });
    await call.run;

    expect(call.result.statusCode).toBe(403);
    expect(mocks.twilioSend).not.toHaveBeenCalled();
  });

  it("rejects non-POST requests and non-JSON content types", async () => {
    const request = createRequest(validBody());
    Object.defineProperty(request, "method", { value: "GET" });
    const getResponse = createResponse();
    await handler(request, getResponse.response);
    expect(getResponse.result.statusCode).toBe(405);

    const contentTypeCall = createCall(validBody(), { "content-type": "application/jsonp" });
    await contentTypeCall.run;
    expect(contentTypeCall.result.statusCode).toBe(415);
    expect(mocks.twilioSend).not.toHaveBeenCalled();
  });

  it("sends only to the server-configured recipient and returns acceptance, not delivery", async () => {
    const call = createCall(validBody());
    await call.run;

    expect(call.result.statusCode).toBe(202);
    expect(call.result.body).toEqual({
      status: "accepted",
      alertId,
      message: "Twilio accepted the test request; delivery is not confirmed.",
    });
    expect(mocks.twilioSend).toHaveBeenCalledWith({
      from: "+15555550006",
      to: expectedRecipient,
      body: message,
    });
    expect(mocks.redisSet).toHaveBeenCalledWith(
      `sos-test-sms:idempotency:${alertId}`,
      "reserved",
      { nx: true },
    );
    expect(mocks.supabaseGetUser).toHaveBeenCalledWith("valid-admin-access-token");
    expect(mocks.createSupabaseClient).toHaveBeenCalledWith(
      "https://demo-project.supabase.co",
      "public-anon-key",
      { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } },
    );
    expect(JSON.stringify(call.result.body)).not.toContain(expectedRecipient);
    expect(JSON.stringify(call.result.body)).not.toContain("test-auth-token");
  });

  it("rejects an alert ID already claimed by another request", async () => {
    mocks.redisSet.mockResolvedValue(null);
    const call = createCall(validBody());
    await call.run;

    expect(call.result.statusCode).toBe(409);
    expect(mocks.twilioSend).not.toHaveBeenCalled();
  });

  it("allows only one provider request for concurrent submissions of one alert ID", async () => {
    mocks.redisSet.mockResolvedValueOnce("OK").mockResolvedValueOnce(null);
    const first = createCall(validBody());
    const second = createCall(validBody());
    await Promise.all([first.run, second.run]);

    expect([first.result.statusCode, second.result.statusCode].sort()).toEqual([202, 409]);
    expect(mocks.twilioSend).toHaveBeenCalledTimes(1);
  });

  it("fails closed when the test mode or server credentials are missing", async () => {
    vi.stubEnv("SMS_MODE", "disabled");
    const disabled = createCall(validBody());
    await disabled.run;
    expect(disabled.result.statusCode).toBe(503);

    vi.stubEnv("SMS_MODE", "allowlisted-test");
    vi.stubEnv("TWILIO_AUTH_TOKEN", "");
    const missingTwilio = createCall(validBody());
    await missingTwilio.run;
    expect(missingTwilio.result.statusCode).toBe(503);

    vi.stubEnv("TWILIO_AUTH_TOKEN", "test-auth-token-not-a-real-secret");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
    const missingRedis = createCall(validBody());
    await missingRedis.run;
    expect(missingRedis.result.statusCode).toBe(503);
    expect(mocks.twilioSend).not.toHaveBeenCalled();
  });

  it("fails closed when durable Redis operations are unavailable", async () => {
    mocks.redisEval.mockRejectedValue(new Error("private Redis failure details"));
    const call = createCall(validBody());
    await call.run;

    expect(call.result.statusCode).toBe(503);
    expect(JSON.stringify(call.result.body)).not.toContain("private Redis failure details");
    expect(mocks.twilioSend).not.toHaveBeenCalled();
  });

  it("fails closed when Redis returns an invalid rate-limit counter", async () => {
    mocks.redisEval.mockResolvedValue("not-a-counter");
    const call = createCall(validBody());
    await call.run;

    expect(call.result.statusCode).toBe(503);
    expect(mocks.twilioSend).not.toHaveBeenCalled();
  });

  it("enforces global and per-client rate limits before reserving or sending", async () => {
    mocks.redisEval.mockResolvedValueOnce(1).mockResolvedValueOnce(6);
    const call = createCall(validBody());
    await call.run;

    expect(call.result.statusCode).toBe(429);
    expect(mocks.redisSet).not.toHaveBeenCalled();
    expect(mocks.twilioSend).not.toHaveBeenCalled();
  });

  it("does not reveal provider errors or allow retry after an uncertain send", async () => {
    mocks.twilioSend.mockRejectedValue(new Error("private Twilio auth details"));
    const call = createCall(validBody());
    await call.run;

    expect(call.result.statusCode).toBe(502);
    expect(call.result.body?.error).toContain("cannot be retried");
    expect(JSON.stringify(call.result.body)).not.toContain("private Twilio auth details");
    expect(mocks.redisSet).toHaveBeenCalled();
  });
});

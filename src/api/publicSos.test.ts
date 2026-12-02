import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const redisEval = vi.fn();
  const twilioSend = vi.fn();
  const createTwilioClient = vi.fn(() => ({ messages: { create: twilioSend } }));
  const validateRequest = vi.fn();
  const getUser = vi.fn();
  const rpc = vi.fn();
  const from = vi.fn();
  const createClient = vi.fn();
  let queryResult: { data: unknown; error: unknown } = { data: [], error: null };
  const queryCalls: Array<{ table: string; method: string; args: unknown[] }> = [];
  const setQueryResult = (result: { data: unknown; error: unknown }) => { queryResult = result; };
  const serviceClient = { rpc, from: (...args: unknown[]) => from(...args) };
  const authClient = { auth: { getUser } };

  createClient.mockImplementation((_url: string, key: string) =>
    key === "server-only-service-role-key" ? serviceClient : authClient);
  from.mockImplementation((table: string) => {
    const builder: Record<string, unknown> = {};
    for (const method of ["select", "eq", "neq", "not", "order", "limit", "update"]) {
      builder[method] = vi.fn((...args: unknown[]) => {
        queryCalls.push({ table, method, args });
        return builder;
      });
    }
    builder.then = (resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) =>
      Promise.resolve(queryResult).then(resolve, reject);
    return builder;
  });

  return {
    redisEval,
    twilioSend,
    createTwilioClient,
    validateRequest,
    getUser,
    rpc,
    from,
    createClient,
    setQueryResult,
    queryCalls,
  };
});

vi.mock("@upstash/redis", () => ({
  Redis: vi.fn(function RedisMock() {
    return { eval: mocks.redisEval };
  }),
}));
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));
vi.mock("twilio", () => ({
  default: Object.assign(mocks.createTwilioClient, { validateRequest: mocks.validateRequest }),
}));

import sendHandler from "../../api/sos/send";
import contactsHandler from "../../api/sos/contacts";
import attestHandler from "../../api/sos/attest";
import alertsHandler from "../../api/sos/alerts";
import registrationHandler from "../../api/sos/registration";
import statusHandler from "../../api/sos/twilio-status";
import { encryptPhone } from "../../api/_lib/public-sos";

const ownerId = "223e4567-e89b-12d3-a456-426614174000";
const recipientId = "323e4567-e89b-12d3-a456-426614174000";
const messageId = "423e4567-e89b-12d3-a456-426614174000";
const alertId = "sos-123e4567-e89b-12d3-a456-426614174000";
const phone = "+919876543210";
const hashSecret = "test-hash-secret-not-a-real-secret-0123456789";

type TestResult = {
  statusCode: number;
  body: Record<string, unknown> | null;
  headers: Record<string, string>;
  ended: boolean;
};

function createRequest(
  handler: typeof sendHandler | typeof contactsHandler | typeof attestHandler | typeof alertsHandler | typeof registrationHandler | typeof statusHandler,
  body: unknown,
  headers: Record<string, string> = {},
  url = "/api/sos/send",
): Parameters<typeof handler>[0] {
  return {
    method: "POST",
    url,
    headers: {
      host: "sos.example.test",
      origin: "https://sos.example.test",
      "content-type": "application/json",
      authorization: "Bearer anonymous-access-token",
      "x-forwarded-for": "203.0.113.20",
      "x-vercel-ip-country": "IN",
      "x-twilio-signature": "valid-signature",
      ...headers,
    },
    body,
    socket: { remoteAddress: "203.0.113.20", encrypted: true },
  } as unknown as Parameters<typeof handler>[0];
}

function createResponse<T extends typeof sendHandler | typeof contactsHandler | typeof attestHandler | typeof alertsHandler | typeof registrationHandler | typeof statusHandler>(
  handler: T,
): { response: Parameters<T>[1]; result: TestResult } {
  const result: TestResult = { statusCode: 0, body: null, headers: {}, ended: false };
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
    end() {
      result.ended = true;
    },
  } as unknown as Parameters<T>[1];
  return { response, result };
}

function makeRequestCall<T extends typeof sendHandler | typeof contactsHandler | typeof attestHandler | typeof alertsHandler | typeof registrationHandler | typeof statusHandler>(
  handler: T,
  body: unknown,
  headers?: Record<string, string>,
  url?: string,
) {
  const { response, result } = createResponse(handler);
  return {
    result,
    run: handler(createRequest(handler, body, headers, url), response),
  };
}

function makeRegistrationCall(headers?: Record<string, string>) {
  const { response, result } = createResponse(registrationHandler);
  const request = Object.assign(
    createRequest(registrationHandler, undefined, headers),
    { method: "GET" },
  );
  return { result, run: registrationHandler(request, response) };
}

function setBaseEnvironment() {
  vi.stubEnv("SUPABASE_URL", "https://demo-project.supabase.co");
  vi.stubEnv("SUPABASE_ANON_KEY", "public-anon-key");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "server-only-service-role-key");
  vi.stubEnv("TURNSTILE_SECRET_KEY", "server-only-turnstile-secret");
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://demo-db.upstash.io");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "server-only-redis-token");
  vi.stubEnv("SOS_HASH_SECRET", hashSecret);
  vi.stubEnv("PUBLIC_APP_URL", "https://sos.example.test");
  vi.stubEnv("PUBLIC_SOS_SMS_MODE", "disabled");
  vi.stubEnv("TWILIO_ACCOUNT_SID", `AC${"a".repeat(32)}`);
  vi.stubEnv("TWILIO_AUTH_TOKEN", "server-only-twilio-secret");
  vi.stubEnv("TWILIO_FROM_NUMBER", "+15555550006");
  vi.stubEnv("NODE_ENV", "test");
}

function enableSmsForMockedProvider() {
  vi.stubEnv("PUBLIC_SOS_SMS_MODE", "enabled");
  vi.stubEnv("NODE_ENV", "production");
}

function setServiceRecipientQuery(recipientPhone = phone) {
  const encrypted = encryptPhone(recipientPhone, ownerId, hashSecret);
  mocks.setQueryResult({
    data: [{
      id: recipientId,
      display_name: "Trusted contact",
      ...encrypted,
      created_at: "2026-01-01T00:00:00.000Z",
    }],
    error: null,
  });
  return encrypted;
}

function makeClaimedMessage(overrides: Record<string, unknown> = {}) {
  const encrypted = encryptPhone(phone, ownerId, hashSecret);
  return {
    message_id: messageId,
    recipient_id: recipientId,
    recipient_name: "Trusted contact",
    ...encrypted,
    message_status: "sending",
    is_new: true,
    ...overrides,
  };
}

describe("public SOS serverless API", () => {
  beforeEach(() => {
    setBaseEnvironment();
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => ({
        success: true,
        action: "sos_send",
        hostname: "sos.example.test",
      }),
    })));
    mocks.redisEval.mockReset().mockResolvedValue(1);
    mocks.twilioSend.mockReset().mockResolvedValue({
      sid: `SM${"a".repeat(32)}`,
      status: "queued",
    });
    mocks.createTwilioClient.mockClear();
    mocks.validateRequest.mockReset().mockReturnValue(true);
    mocks.getUser.mockReset().mockResolvedValue({
      data: { user: { id: ownerId, is_anonymous: true } },
      error: null,
    });
    mocks.rpc.mockReset().mockImplementation(async (name: string, args?: Record<string, unknown>) => {
      if (name === "claim_emergency_sos_alert") {
        return {
          data: [makeClaimedMessage()],
          error: null,
        };
      }
      return { data: args?.p_status ?? true, error: null };
    });
    mocks.from.mockClear();
    mocks.createClient.mockClear();
    mocks.setQueryResult({ data: [], error: null });
    mocks.queryCalls.length = 0;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("rejects authentication and arbitrary destination fields before sending", async () => {
    enableSmsForMockedProvider();
    const unauthenticated = makeRequestCall(sendHandler, {
      alertId,
      confirmed: true,
      includeLocation: false,
      location: null,
      captchaToken: "captcha-token",
    }, { authorization: "" });
    await unauthenticated.run;
    expect(unauthenticated.result.statusCode).toBe(401);

    const injectedDestination = makeRequestCall(sendHandler, {
      alertId,
      confirmed: true,
      includeLocation: false,
      location: null,
      captchaToken: "captcha-token",
      to: "+919999999999",
    });
    await injectedDestination.run;

    expect(injectedDestination.result.statusCode).toBe(400);
    expect(mocks.twilioSend).not.toHaveBeenCalled();

    const forgedOwner = makeRequestCall(contactsHandler, {
      name: "Trusted contact",
      phone,
      owner_id: "523e4567-e89b-12d3-a456-426614174000",
      captchaToken: "captcha-token",
    });
    await forgedOwner.run;
    expect(forgedOwner.result.statusCode).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("blocks public SOS registration and sending unless Vercel identifies India", async () => {
    enableSmsForMockedProvider();
    const countryHeaders = { "x-vercel-ip-country": "US" };
    const registrationGate = makeRegistrationCall(countryHeaders);
    await registrationGate.run;

    const send = makeRequestCall(sendHandler, {
      alertId,
      confirmed: true,
      includeLocation: false,
      location: null,
      captchaToken: "captcha-token",
      country: "IN",
    }, countryHeaders);
    await send.run;

    const registration = makeRequestCall(contactsHandler, {
      name: "Trusted contact",
      phone,
      captchaToken: "captcha-token",
    }, countryHeaders);
    await registration.run;

    const attestation = makeRequestCall(attestHandler, {
      confirmed: true,
      version: "sender-attestation-v1",
      captchaToken: "captcha-token",
    }, countryHeaders);
    await attestation.run;

    const historyRequest = Object.assign(
      createRequest(alertsHandler, undefined, countryHeaders),
      { method: "GET" },
    );
    const { response: historyResponse, result: historyResult } = createResponse(alertsHandler);
    await alertsHandler(historyRequest, historyResponse);

    expect(send.result.statusCode).toBe(403);
    expect(registrationGate.result.statusCode).toBe(403);
    expect(registration.result.statusCode).toBe(403);
    expect(attestation.result.statusCode).toBe(403);
    expect(historyResult.statusCode).toBe(403);
    expect(mocks.getUser).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.twilioSend).not.toHaveBeenCalled();
  });

  it("allows registration preflight when Vercel reports India", async () => {
    const call = makeRegistrationCall();
    await call.run;

    expect(call.result.statusCode).toBe(200);
    expect(call.result.body).toEqual({ eligible: true });
    expect(call.result.headers["Cache-Control"]).toBe("no-store");
  });

  it("fails closed when the trusted Vercel country header is missing", async () => {
    const call = makeRequestCall(contactsHandler, {}, { "x-vercel-ip-country": "" });
    await call.run;

    expect(call.result.statusCode).toBe(403);
    expect(mocks.getUser).not.toHaveBeenCalled();
  });

  it.each(["+14155550123", "+915555555555", "+91987654321", "+9198765432100"])(
    "rejects a non-Indian or invalid mobile number %s for public contacts",
    async (invalidPhone) => {
      const call = makeRequestCall(contactsHandler, {
        name: "Trusted contact",
        phone: invalidPhone,
        captchaToken: "contact-captcha-token",
      });
      await call.run;

      expect(call.result.statusCode).toBe(400);
      expect(call.result.body?.error).toContain("+91 E.164");
      expect(mocks.rpc).not.toHaveBeenCalledWith("create_emergency_sos_recipient", expect.anything());
    },
  );

  it("rejects an invalid Supabase access token before querying contacts", async () => {
    enableSmsForMockedProvider();
    mocks.getUser.mockResolvedValueOnce({
      data: { user: null },
      error: { status: 401 },
    });
    const call = makeRequestCall(sendHandler, {
      alertId,
      confirmed: true,
      includeLocation: false,
      location: null,
      captchaToken: "captcha-token",
    });
    await call.run;

    expect(call.result.statusCode).toBe(401);
    expect(mocks.from).not.toHaveBeenCalled();
    expect(mocks.twilioSend).not.toHaveBeenCalled();
  });

  it("sends only to the encrypted server-stored contact owned by the verified anonymous session", async () => {
    enableSmsForMockedProvider();
    setServiceRecipientQuery();
    const call = makeRequestCall(sendHandler, {
      alertId,
      confirmed: true,
      includeLocation: false,
      location: null,
      captchaToken: "single-use-turnstile-token",
    });
    await call.run;

    expect(call.result.statusCode).toBe(202);
    expect(call.result.body).toMatchObject({
      alertId,
      status: "accepted",
      messages: [{ name: "Trusted contact", phone: "•••• 3210", status: "accepted", delivery: "queued" }],
    });
    expect(mocks.twilioSend).toHaveBeenCalledWith(expect.objectContaining({
      from: "+15555550006",
      to: phone,
      body: "Emergency SOS alert: the sender may need urgent help.",
      statusCallback: `https://sos.example.test/api/sos/twilio-status?messageId=${messageId}`,
    }));
    expect(mocks.rpc).toHaveBeenCalledWith("claim_emergency_sos_alert", expect.objectContaining({
      p_owner_id: ownerId,
      p_attestation_version: "sender-attestation-v1",
      p_local_alert_id: alertId,
      p_recipient_ids: [recipientId],
      p_include_location: false,
      p_latitude: null,
      p_longitude: null,
      p_accuracy: null,
    }));
    expect(JSON.stringify(call.result.body)).not.toContain(phone);
    expect(JSON.stringify(call.result.body)).not.toContain("server-only");
    expect(mocks.queryCalls).toContainEqual({
      table: "emergency_sos_recipients",
      method: "eq",
      args: ["owner_id", ownerId],
    });
    expect(mocks.redisEval).toHaveBeenCalledTimes(4);
    expect(Math.max(...mocks.redisEval.mock.invocationCallOrder))
      .toBeLessThan(mocks.rpc.mock.invocationCallOrder[0] ?? Number.POSITIVE_INFINITY);
  });

  it("marks the provider-confirmed response accepted only after recording it", async () => {
    enableSmsForMockedProvider();
    setServiceRecipientQuery();
    const call = makeRequestCall(sendHandler, {
      alertId,
      confirmed: true,
      includeLocation: false,
      location: null,
      captchaToken: "single-use-turnstile-token",
    });
    await call.run;

    expect(call.result.body).toMatchObject({
      status: "accepted",
      messages: [{ status: "accepted", delivery: "queued", trackingAvailable: true }],
    });
    expect(mocks.rpc).toHaveBeenCalledWith("update_emergency_sos_message", expect.objectContaining({
      p_message_id: messageId,
      p_twilio_sid: `SM${"a".repeat(32)}`,
      p_status: "accepted",
      p_source: "api",
    }));
  });

  it("records a definite Twilio rejection as failed", async () => {
    enableSmsForMockedProvider();
    setServiceRecipientQuery();
    mocks.twilioSend.mockRejectedValueOnce(Object.assign(new Error("rejected"), {
      status: 400,
      code: 21211,
    }));
    const call = makeRequestCall(sendHandler, {
      alertId,
      confirmed: true,
      includeLocation: false,
      location: null,
      captchaToken: "single-use-turnstile-token",
    });
    await call.run;

    expect(call.result.body).toMatchObject({
      status: "failed",
      messages: [{ status: "failed", delivery: "failed" }],
    });
    expect(mocks.rpc).toHaveBeenCalledWith("update_emergency_sos_message", expect.objectContaining({
      p_status: "failed",
      p_error_code: "21211",
      p_source: "api",
    }));
  });

  it("keeps timeout outcomes uncertain and does not resend them on retry", async () => {
    enableSmsForMockedProvider();
    setServiceRecipientQuery();
    mocks.twilioSend.mockRejectedValueOnce(Object.assign(new Error("timeout"), {
      status: 408,
      code: "ETIMEDOUT",
    }));
    let claimed = false;
    let savedStatus = "sending";
    mocks.rpc.mockImplementation(async (name: string, args?: Record<string, unknown>) => {
      if (name === "claim_emergency_sos_alert") {
        if (claimed) {
          return {
            data: [makeClaimedMessage({ message_status: savedStatus, is_new: false })],
            error: null,
          };
        }
        claimed = true;
        return { data: [makeClaimedMessage()], error: null };
      }
      if (name === "update_emergency_sos_message") {
        savedStatus = String(args?.p_status);
        return { data: savedStatus, error: null };
      }
      return { data: true, error: null };
    });

    const body = {
      alertId,
      confirmed: true,
      includeLocation: false,
      location: null,
      captchaToken: "single-use-turnstile-token",
    };
    const first = makeRequestCall(sendHandler, body);
    await first.run;
    expect(first.result.body).toMatchObject({
      status: "uncertain",
      messages: [{ status: "uncertain", delivery: "uncertain" }],
    });

    const retry = makeRequestCall(sendHandler, body);
    await retry.run;
    expect(retry.result.statusCode).toBe(200);
    expect(retry.result.body).toMatchObject({
      status: "uncertain",
      messages: [{ status: "uncertain", delivery: "uncertain" }],
    });
    expect(mocks.twilioSend).toHaveBeenCalledTimes(1);
  });

  it("keeps a malformed provider response uncertain and does not resend on repeat", async () => {
    enableSmsForMockedProvider();
    setServiceRecipientQuery();
    mocks.twilioSend.mockResolvedValueOnce({ sid: "not-a-twilio-sid", status: "queued" });
    let claimed = false;
    let savedStatus = "sending";
    mocks.rpc.mockImplementation(async (name: string, args?: Record<string, unknown>) => {
      if (name === "claim_emergency_sos_alert") {
        if (claimed) {
          return {
            data: [makeClaimedMessage({ message_status: savedStatus, is_new: false })],
            error: null,
          };
        }
        claimed = true;
        return { data: [makeClaimedMessage()], error: null };
      }
      if (name === "update_emergency_sos_message") {
        savedStatus = String(args?.p_status);
        return { data: savedStatus, error: null };
      }
      return { data: true, error: null };
    });

    const body = {
      alertId,
      confirmed: true,
      includeLocation: false,
      location: null,
      captchaToken: "single-use-turnstile-token",
    };
    const first = makeRequestCall(sendHandler, body);
    await first.run;
    expect(first.result.body).toMatchObject({
      status: "uncertain",
      messages: [{ status: "uncertain", delivery: "uncertain" }],
    });

    const repeated = makeRequestCall(sendHandler, body);
    await repeated.run;
    expect(repeated.result.statusCode).toBe(200);
    expect(mocks.twilioSend).toHaveBeenCalledTimes(1);
  });

  it("includes coordinates only when the explicit request and validated payload both consent", async () => {
    enableSmsForMockedProvider();
    setServiceRecipientQuery();
    const call = makeRequestCall(sendHandler, {
      alertId,
      confirmed: true,
      includeLocation: true,
      location: { latitude: 28.6139, longitude: 77.209, accuracy: 18 },
      captchaToken: "single-use-turnstile-token",
    });
    await call.run;

    expect(call.result.statusCode).toBe(202);
    expect(mocks.twilioSend).toHaveBeenCalledWith(expect.objectContaining({
      body: expect.stringContaining("https://maps.google.com/?q=28.6139,77.209"),
    }));
    expect(mocks.rpc).toHaveBeenCalledWith("claim_emergency_sos_alert", expect.objectContaining({
      p_include_location: true,
      p_latitude: 28.6139,
      p_longitude: 77.209,
      p_accuracy: 18,
    }));
  });

  it("does not send to legacy non-Indian contacts already stored on the owner", async () => {
    enableSmsForMockedProvider();
    setServiceRecipientQuery("+14155550123");
    const call = makeRequestCall(sendHandler, {
      alertId,
      confirmed: true,
      includeLocation: false,
      location: null,
      captchaToken: "indian-recipient-test-token",
    });
    await call.run;

    expect(call.result.statusCode).toBe(409);
    expect(call.result.body?.error).toContain("+91 E.164");
    expect(mocks.rpc).not.toHaveBeenCalledWith("claim_emergency_sos_alert", expect.anything());
    expect(mocks.twilioSend).not.toHaveBeenCalled();
  });

  it("returns an existing alert state without sending a duplicate", async () => {
    enableSmsForMockedProvider();
    setServiceRecipientQuery();
    mocks.rpc.mockResolvedValueOnce({
      data: [makeClaimedMessage({ message_status: "uncertain", is_new: false })],
      error: null,
    });
    const call = makeRequestCall(sendHandler, {
      alertId,
      confirmed: true,
      includeLocation: false,
      location: null,
      captchaToken: "single-use-turnstile-token",
    });
    await call.run;

    expect(call.result.statusCode).toBe(200);
    expect(call.result.body).toMatchObject({
      status: "uncertain",
      messages: [{ status: "uncertain", delivery: "uncertain" }],
    });
    expect(mocks.twilioSend).not.toHaveBeenCalled();
  });

  it("allows only one provider send when concurrent requests race for the same alert ID", async () => {
    enableSmsForMockedProvider();
    setServiceRecipientQuery();
    let claims = 0;
    mocks.rpc.mockImplementation(async (name: string, args?: Record<string, unknown>) => {
      if (name === "claim_emergency_sos_alert") {
        claims += 1;
        if (claims > 1) {
          return {
            data: [makeClaimedMessage({ message_status: "sending", is_new: false })],
            error: null,
          };
        }
        return {
          data: [makeClaimedMessage()],
          error: null,
        };
      }
      return { data: args?.p_status ?? true, error: null };
    });

    const body = {
      alertId,
      confirmed: true,
      includeLocation: false,
      location: null,
      captchaToken: "single-use-turnstile-token",
    };
    const first = makeRequestCall(sendHandler, body);
    const second = makeRequestCall(sendHandler, body);
    await Promise.all([first.run, second.run]);

    expect([first.result.statusCode, second.result.statusCode].sort()).toEqual([200, 202]);
    expect(mocks.twilioSend).toHaveBeenCalledTimes(1);
  });

  it("fails closed when the public SMS mode is disabled or Twilio credentials are missing", async () => {
    vi.stubEnv("PUBLIC_SOS_SMS_MODE", "disabled");
    const disabled = makeRequestCall(sendHandler, {
      alertId,
      confirmed: true,
      includeLocation: false,
      location: null,
      captchaToken: "captcha-token",
    });
    await disabled.run;
    expect(disabled.result.statusCode).toBe(503);

    vi.stubEnv("PUBLIC_SOS_SMS_MODE", "enabled");
    vi.stubEnv("NODE_ENV", "test");
    const development = makeRequestCall(sendHandler, {
      alertId,
      confirmed: true,
      includeLocation: false,
      location: null,
      captchaToken: "captcha-token",
    });
    await development.run;
    expect(development.result.statusCode).toBe(503);

    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("TWILIO_AUTH_TOKEN", "");
    const missingTwilio = makeRequestCall(sendHandler, {
      alertId,
      confirmed: true,
      includeLocation: false,
      location: null,
      captchaToken: "captcha-token",
    });
    await missingTwilio.run;
    expect(missingTwilio.result.statusCode).toBe(503);
    expect(mocks.twilioSend).not.toHaveBeenCalled();
  });

  it("fails closed on CAPTCHA or durable rate-limit failure", async () => {
    enableSmsForMockedProvider();
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => ({ success: false }),
    })));
    const captchaFailure = makeRequestCall(sendHandler, {
      alertId,
      confirmed: true,
      includeLocation: false,
      location: null,
      captchaToken: "invalid-token",
    });
    await captchaFailure.run;
    expect(captchaFailure.result.statusCode).toBe(403);

    vi.stubEnv("PUBLIC_SOS_SMS_MODE", "enabled");
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => ({ success: true, action: "sos_send", hostname: "sos.example.test" }),
    })));
    setServiceRecipientQuery();
    mocks.redisEval.mockRejectedValue(new Error("private Redis failure"));
    const rateFailure = makeRequestCall(sendHandler, {
      alertId,
      confirmed: true,
      includeLocation: false,
      location: null,
      captchaToken: "valid-token",
    });
    await rateFailure.run;
    expect(rateFailure.result.statusCode).toBe(503);
    expect(JSON.stringify(rateFailure.result.body)).not.toContain("private Redis failure");
    expect(mocks.twilioSend).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalledWith("claim_emergency_sos_alert", expect.anything());
  });

  it("does not claim an alert if a durable quota rejects the request", async () => {
    enableSmsForMockedProvider();
    setServiceRecipientQuery();
    mocks.redisEval.mockResolvedValueOnce(51);
    const call = makeRequestCall(sendHandler, {
      alertId,
      confirmed: true,
      includeLocation: false,
      location: null,
      captchaToken: "quota-test-token",
    });
    await call.run;

    expect(call.result.statusCode).toBe(429);
    expect(mocks.rpc).not.toHaveBeenCalledWith("claim_emergency_sos_alert", expect.anything());
    expect(mocks.twilioSend).not.toHaveBeenCalled();
  });

  it("does not call Twilio when the atomic database claim fails", async () => {
    enableSmsForMockedProvider();
    setServiceRecipientQuery();
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "08006" } });
    const call = makeRequestCall(sendHandler, {
      alertId,
      confirmed: true,
      includeLocation: false,
      location: null,
      captchaToken: "database-claim-test-token",
    });
    await call.run;

    expect(call.result.statusCode).toBe(503);
    expect(mocks.rpc).toHaveBeenCalledWith("claim_emergency_sos_alert", expect.anything());
    expect(mocks.twilioSend).not.toHaveBeenCalled();
  });

  it("finalizes newly claimed rows when the pre-provider claim response is malformed", async () => {
    enableSmsForMockedProvider();
    setServiceRecipientQuery();
    mocks.rpc.mockResolvedValueOnce({
      data: [{ message_id: messageId, is_new: true }],
      error: null,
    });
    const call = makeRequestCall(sendHandler, {
      alertId,
      confirmed: true,
      includeLocation: false,
      location: null,
      captchaToken: "malformed-claim-test-token",
    });
    await call.run;

    expect(call.result.statusCode).toBe(503);
    expect(mocks.rpc).toHaveBeenCalledWith("update_emergency_sos_message", expect.objectContaining({
      p_message_id: messageId,
      p_status: "failed",
      p_source: "api",
    }));
    expect(mocks.twilioSend).not.toHaveBeenCalled();
  });

  it.each([
    { scope: "global", counts: [51] },
    { scope: "owner", counts: [1, 6] },
    { scope: "client IP", counts: [1, 1, 4] },
    { scope: "recipient", counts: [1, 1, 1, 4] },
  ])("enforces the durable $scope quota before sending", async ({ counts }) => {
    enableSmsForMockedProvider();
    setServiceRecipientQuery();
    const remaining = [...counts];
    mocks.redisEval.mockImplementation(async () => remaining.shift() ?? 1);
    const call = makeRequestCall(sendHandler, {
      alertId,
      confirmed: true,
      includeLocation: false,
      location: null,
      captchaToken: "quota-test-token",
    });
    await call.run;

    expect(call.result.statusCode).toBe(429);
    expect(mocks.twilioSend).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalledWith("claim_emergency_sos_alert", expect.anything());
  });

  it("stores encrypted contacts only after the one-time sender attestation and never sends an invitation", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => ({
        success: true,
        action: "contact_add",
        hostname: "sos.example.test",
      }),
    })));
    mocks.setQueryResult({ data: [{ owner_id: ownerId }], error: null });
    mocks.rpc.mockResolvedValueOnce({ data: recipientId, error: null });
    const call = makeRequestCall(contactsHandler, {
      name: "Trusted contact",
      phone,
      captchaToken: "enrollment-captcha-token",
    });
    await call.run;

    expect(call.result.statusCode).toBe(201);
    expect(call.result.body).toMatchObject({
      recipient: { id: recipientId, name: "Trusted contact", phone: "•••• 3210", status: "active" },
      message: "Contact saved. No SMS was sent during setup.",
    });
    expect(mocks.rpc).toHaveBeenCalledWith("create_emergency_sos_recipient", expect.objectContaining({
      p_owner_id: ownerId,
      p_attestation_version: "sender-attestation-v1",
      p_phone_ciphertext: expect.not.stringContaining(phone),
      p_phone_hash: expect.any(String),
    }));
    expect(mocks.twilioSend).not.toHaveBeenCalled();
    expect(JSON.stringify(call.result.body)).not.toContain(phone);
  });

  it("requires server attestation before contact creation", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => ({
        success: true,
        action: "contact_add",
        hostname: "sos.example.test",
      }),
    })));
    const call = makeRequestCall(contactsHandler, {
      name: "Trusted contact",
      phone,
      captchaToken: "contact-captcha-token",
    });
    await call.run;

    expect(call.result.statusCode).toBe(409);
    expect(call.result.body?.error).toContain("one-time sender attestation");
    expect(mocks.rpc).not.toHaveBeenCalledWith("create_emergency_sos_recipient", expect.anything());
    expect(mocks.twilioSend).not.toHaveBeenCalled();
  });

  it("records one-time sender attestation against only the verified anonymous owner", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => ({
        success: true,
        action: "sender_attestation",
        hostname: "sos.example.test",
      }),
    })));
    const call = makeRequestCall(attestHandler, {
      confirmed: true,
      version: "sender-attestation-v1",
      captchaToken: "attestation-captcha-token",
    });
    await call.run;

    expect(call.result.statusCode).toBe(200);
    expect(call.result.body).toMatchObject({
      attested: true,
      attestationVersion: "sender-attestation-v1",
    });
    expect(mocks.rpc).toHaveBeenCalledWith("record_emergency_sos_sender_attestation", {
      p_owner_id: ownerId,
      p_attestation_version: "sender-attestation-v1",
      p_request_ip_hash: expect.stringMatching(/^[a-f0-9]{64}$/),
      p_user_agent_hash: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
    expect(JSON.stringify(mocks.rpc.mock.calls)).not.toContain("203.0.113.20");
  });

  it("rejects a valid non-anonymous Supabase user for public contact ownership", async () => {
    mocks.getUser.mockResolvedValue({
      data: { user: { id: ownerId, is_anonymous: false } },
      error: null,
    });
    const call = makeRequestCall(contactsHandler, {});
    await call.run;

    expect(call.result.statusCode).toBe(403);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("updates delivery status only after Twilio signature validation", async () => {
    const body = {
      MessageSid: `SM${"b".repeat(32)}`,
      MessageStatus: "delivered",
    };
    const call = makeRequestCall(
      statusHandler,
      body,
      {},
      `/api/sos/twilio-status?messageId=${messageId}`,
    );
    await call.run;

    expect(mocks.validateRequest).toHaveBeenCalledWith(
      "server-only-twilio-secret",
      "valid-signature",
      `https://sos.example.test/api/sos/twilio-status?messageId=${messageId}`,
      body,
    );
    expect(mocks.rpc).toHaveBeenCalledWith("update_emergency_sos_message", {
      p_message_id: messageId,
      p_twilio_sid: body.MessageSid,
      p_status: "delivered",
      p_error_code: null,
      p_source: "callback",
    });
    expect(call.result.statusCode).toBe(204);

    mocks.validateRequest.mockReturnValue(false);
    const invalidSignature = makeRequestCall(
      statusHandler,
      body,
      {},
      `/api/sos/twilio-status?messageId=${messageId}`,
    );
    await invalidSignature.run;
    expect(invalidSignature.result.statusCode).toBe(403);
  });
});

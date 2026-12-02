import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  signInAnonymously: vi.fn(),
}));

vi.mock("./supabase", () => ({
  getPublicSupabaseClient: () => ({
    auth: {
      getSession: mocks.getSession,
      signInAnonymously: mocks.signInAnonymously,
    },
  }),
}));

import { ensurePublicAccessToken } from "./publicSos";

describe("public SOS anonymous registration", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mocks.getSession.mockReset().mockResolvedValue({
      data: { session: null },
      error: null,
    });
    mocks.signInAnonymously.mockReset().mockResolvedValue({
      data: { session: { access_token: "anonymous-access-token" } },
      error: null,
    });
    fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("checks server-side country eligibility before creating an anonymous session", async () => {
    await expect(ensurePublicAccessToken("turnstile-token")).resolves.toBe("anonymous-access-token");

    expect(fetchMock).toHaveBeenCalledWith("/api/sos/registration", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
    });
    expect(mocks.signInAnonymously).toHaveBeenCalledWith({
      options: { captchaToken: "turnstile-token" },
    });
    expect(fetchMock.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.signInAnonymously.mock.invocationCallOrder[0] ?? Number.POSITIVE_INFINITY,
    );
  });

  it("does not create an anonymous session when the server country check fails", async () => {
    fetchMock = vi.fn().mockResolvedValue({ ok: false });
    vi.stubGlobal("fetch", fetchMock);

    await expect(ensurePublicAccessToken("turnstile-token")).rejects.toThrow("public_registration_unavailable");
    expect(mocks.signInAnonymously).not.toHaveBeenCalled();
  });
});

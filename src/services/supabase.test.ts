import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ createClient: vi.fn() }));

vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));

describe("Supabase browser client", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("VITE_SUPABASE_URL", "https://demo-project.supabase.co");
    vi.stubEnv("VITE_SUPABASE_ANON_KEY", "public-anon-key");
    mocks.createClient.mockReset().mockReturnValue({ auth: {} });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("initializes on application module load to process OAuth callbacks and persist sessions", async () => {
    const { getSupabaseClient } = await import("./supabase");

    expect(mocks.createClient).toHaveBeenCalledWith(
      "https://demo-project.supabase.co",
      "public-anon-key",
      {
        auth: {
          autoRefreshToken: true,
          persistSession: true,
          detectSessionInUrl: true,
          flowType: "pkce",
        },
      },
    );
    expect(getSupabaseClient()).toBe(mocks.createClient.mock.results[0]?.value);
  });

  it("keeps public anonymous ownership in a separate persistent auth storage key", async () => {
    const { getPublicSupabaseClient } = await import("./supabase");

    expect(mocks.createClient).toHaveBeenCalledTimes(2);
    expect(mocks.createClient).toHaveBeenNthCalledWith(
      2,
      "https://demo-project.supabase.co",
      "public-anon-key",
      {
        auth: {
          autoRefreshToken: true,
          persistSession: true,
          detectSessionInUrl: false,
          storageKey: "emergency-sos:public-anonymous-session",
        },
      },
    );
    expect(getPublicSupabaseClient()).toBe(mocks.createClient.mock.results[1]?.value);
  });

  it("remembers and clears the test-SMS screen across the OAuth redirect", async () => {
    const { clearOAuthReturnToActions, prepareOAuthReturnToActions, shouldReturnToActionsAfterOAuth } =
      await import("./supabase");

    expect(shouldReturnToActionsAfterOAuth()).toBe(false);
    prepareOAuthReturnToActions();
    expect(shouldReturnToActionsAfterOAuth()).toBe(true);
    clearOAuthReturnToActions();
    expect(shouldReturnToActionsAfterOAuth()).toBe(false);
  });
});

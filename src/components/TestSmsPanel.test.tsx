import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { TestSmsPanel } from "./TestSmsPanel";

const mocks = vi.hoisted(() => {
  const adminSession = {
    access_token: "mock-admin-access-token",
    user: { email: "admin@example.com" },
  };
  const getSession = vi.fn(async () => ({
    data: { session: null as null | typeof adminSession },
    error: null as Error | null,
  }));
  const signInWithOAuth = vi.fn(async () => ({ data: { provider: "google", url: null }, error: null }));
  const signOut = vi.fn(async () => ({ error: null }));
  const shouldReturnToActionsAfterOAuth = vi.fn(() => false);
  const authListeners: Array<(event: string, session: typeof adminSession | null) => void> = [];
  const onAuthStateChange = vi.fn((callback: (event: string, session: typeof adminSession | null) => void) => {
    authListeners.push(callback);
    return { data: { subscription: { unsubscribe: vi.fn() } } };
  });
  return {
    adminSession,
    authListeners,
    getSession,
    onAuthStateChange,
    shouldReturnToActionsAfterOAuth,
    signInWithOAuth,
    signOut,
    supabaseClient: {
      auth: {
        getSession,
        signInWithOAuth,
        signOut,
        onAuthStateChange,
      },
    },
  };
});

vi.mock("../services/supabase", () => ({
  clearOAuthReturnToActions: vi.fn(),
  getSupabaseClient: () => mocks.supabaseClient,
  prepareOAuthReturnToActions: vi.fn(),
  shouldReturnToActionsAfterOAuth: mocks.shouldReturnToActionsAfterOAuth,
}));

const fetchMock = vi.fn<typeof fetch>();

describe("test SMS UI", () => {
  beforeEach(() => {
    mocks.authListeners.length = 0;
    mocks.onAuthStateChange.mockClear();
    mocks.shouldReturnToActionsAfterOAuth.mockReset().mockReturnValue(false);
    mocks.getSession.mockReset().mockResolvedValue({ data: { session: mocks.adminSession }, error: null });
    mocks.signInWithOAuth.mockReset().mockResolvedValue({ data: { provider: "google", url: null }, error: null });
    mocks.signOut.mockReset().mockResolvedValue({ error: null });
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({
      status: 202,
      json: async () => ({ status: "accepted" }),
    } as Response);
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("does not send on mount or SOS activation; sends only after review and explicit confirmation", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole("button", { name: "Activate SOS" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Confirm SOS" }));
    expect(fetchMock).not.toHaveBeenCalled();

    render(<TestSmsPanel />);
    expect(fetchMock).not.toHaveBeenCalled();
    await user.type(await screen.findByLabelText(/Alert ID from local history/), "sos-123456");
    await user.click(screen.getByRole("button", { name: "Review test SMS" }));
    expect(fetchMock).not.toHaveBeenCalled();

    const confirmation = within(screen.getByRole("dialog"));
    expect(confirmation.getByText(/server-configured test number/i)).toBeInTheDocument();
    await user.click(confirmation.getByRole("button", { name: "Confirm test SMS" }));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith("/api/sos/test-sms", expect.objectContaining({
      method: "POST",
      credentials: "same-origin",
      headers: expect.objectContaining({ Authorization: "Bearer mock-admin-access-token" }),
    }));
    const requestBody = JSON.parse(fetchMock.mock.calls[0][1]?.body as string) as Record<string, unknown>;
    expect(requestBody).toEqual({
      alertId: "sos-123456",
      message: "SOS TEST ONLY: This is a test message, not an emergency alert.",
    });
    expect(requestBody).not.toHaveProperty("to");
    expect(await screen.findByRole("status")).toHaveTextContent("Twilio accepted the test request. Delivery is not confirmed.");
  });

  it("requires a well-formed alert ID before opening the confirmation", async () => {
    const user = userEvent.setup();
    render(<TestSmsPanel />);

    const reviewButton = await screen.findByRole("button", { name: "Review test SMS" });
    expect(reviewButton).toBeDisabled();
    await user.type(screen.getByLabelText(/Alert ID from local history/), "invalid-id");
    expect(reviewButton).toBeDisabled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("does not send when the user cancels the confirmation", async () => {
    const user = userEvent.setup();
    render(<TestSmsPanel />);
    await user.type(await screen.findByLabelText(/Alert ID from local history/), "sos-123456");
    await user.click(await screen.findByRole("button", { name: "Review test SMS" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shows Google sign-in when there is no saved session", async () => {
    const user = userEvent.setup();
    mocks.getSession.mockResolvedValueOnce({ data: { session: null }, error: null });
    render(<TestSmsPanel />);

    await user.click(await screen.findByRole("button", { name: "Sign in with Google" }));
    expect(mocks.signInWithOAuth).toHaveBeenCalledWith({
      provider: "google",
      options: { redirectTo: window.location.origin },
    });
    expect(screen.queryByLabelText(/Alert ID from local history/)).not.toBeInTheDocument();
  });

  it("updates the test-SMS panel when Supabase reports the OAuth callback session", async () => {
    mocks.getSession.mockResolvedValueOnce({ data: { session: null }, error: null });
    render(<TestSmsPanel />);

    expect(await screen.findByRole("button", { name: "Sign in with Google" })).toBeInTheDocument();
    act(() => {
      mocks.authListeners[0]?.("SIGNED_IN", mocks.adminSession);
    });
    expect(await screen.findByText(/Signed in as/)).toBeInTheDocument();
    expect(screen.getByText("admin@example.com")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Sign in with Google" })).not.toBeInTheDocument();
  });

  it("returns to Emergency Actions after OAuth so the restored user is visible", async () => {
    mocks.shouldReturnToActionsAfterOAuth.mockReturnValueOnce(true);
    render(<App />);

    expect(await screen.findByText("admin@example.com")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Test SMS integration" })).toBeInTheDocument();
  });

  it("does not let an early empty INITIAL_SESSION event override a restored OAuth session", async () => {
    let finishRestore!: (value: Awaited<ReturnType<typeof mocks.getSession>>) => void;
    mocks.getSession.mockImplementationOnce(() => new Promise((resolve) => {
      finishRestore = resolve;
    }));
    render(<TestSmsPanel />);

    await screen.findByRole("status");
    act(() => {
      mocks.authListeners[0]?.("INITIAL_SESSION", null);
    });
    expect(await screen.findByRole("button", { name: "Sign in with Google" })).toBeInTheDocument();

    await act(async () => {
      finishRestore({ data: { session: mocks.adminSession }, error: null });
    });
    expect(await screen.findByText("admin@example.com")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Sign in with Google" })).not.toBeInTheDocument();
  });

  it("signs out only the current browser session", async () => {
    const user = userEvent.setup();
    render(<TestSmsPanel />);

    await user.click(await screen.findByRole("button", { name: "Sign out" }));
    expect(mocks.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(await screen.findByRole("button", { name: "Sign in with Google" })).toBeInTheDocument();
    expect(screen.queryByLabelText(/Alert ID from local history/)).not.toBeInTheDocument();
  });
});

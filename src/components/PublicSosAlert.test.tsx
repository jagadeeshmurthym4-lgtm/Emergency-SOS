import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  ensurePublicAccessToken: vi.fn(),
  getPublicAccessToken: vi.fn(),
  publicSosRequest: vi.fn(),
}));

vi.mock("../services/publicSos", () => mocks);
vi.mock("./TurnstileChallenge", () => ({
  TurnstileChallenge: ({ onToken }: { onToken: (token: string) => void }) => (
    <button onClick={() => onToken("mock-turnstile-token")} type="button">Complete security check</button>
  ),
}));

import { PublicSosAlert } from "./PublicSosAlert";
import type { AlertRecord } from "../types";

const alert: AlertRecord = {
  id: "sos-123e4567-e89b-12d3-a456-426614174000",
  activatedAt: "2026-12-01T10:00:00.000Z",
  status: "ACTIVE",
  location: null,
  locationState: "idle",
  locationError: null,
  events: [],
};

describe("Public SOS SMS confirmation", () => {
  beforeEach(() => {
    mocks.ensurePublicAccessToken.mockReset().mockResolvedValue("anonymous-access-token");
    mocks.getPublicAccessToken.mockReset().mockResolvedValue("anonymous-access-token");
    mocks.publicSosRequest.mockReset().mockResolvedValue({ recipients: [] });
  });

  it("does not fetch recipients or send SMS merely because a local SOS became active", async () => {
    render(
      <PublicSosAlert
        alert={alert}
        isRequestingLocation={false}
        onNavigateToContacts={vi.fn()}
        onRequestLocation={vi.fn()}
      />,
    );

    await waitFor(() => expect(mocks.getPublicAccessToken).toHaveBeenCalled());
    expect(mocks.publicSosRequest).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Confirm and send SMS" })).not.toBeInTheDocument();
  });

  it("requires session setup, recipient review, CAPTCHA, and explicit send confirmation", async () => {
    const user = userEvent.setup();
    mocks.getPublicAccessToken.mockRejectedValueOnce(new Error("no_public_session"));
    mocks.publicSosRequest.mockImplementation(async (path: string, method: string) => {
      if (path === "/api/sos/contacts" && method === "GET") {
        return {
          recipients: [{
            id: "223e4567-e89b-12d3-a456-426614174000",
            name: "Trusted contact",
            phone: "•••• 3210",
            status: "active",
          }],
        };
      }
      if (path === "/api/sos/send" && method === "POST") {
        return {
          alertId: alert.id,
          status: "accepted",
          message: "Twilio accepted the listed messages; delivery is not confirmed.",
          messages: [{
            name: "Trusted contact",
            phone: "•••• 3210",
            status: "accepted",
            delivery: "queued",
            trackingAvailable: true,
          }],
        };
      }
      throw new Error("unexpected_request");
    });

    render(
      <PublicSosAlert
        alert={alert}
        isRequestingLocation={false}
        onNavigateToContacts={vi.fn()}
        onRequestLocation={vi.fn()}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Prepare secure messaging" }));
    const setupDialog = screen.getByRole("dialog");
    await user.click(within(setupDialog).getByRole("button", { name: "Complete security check" }));
    await user.click(within(setupDialog).getByRole("button", { name: "Continue" }));

    await user.click(await screen.findByRole("button", { name: "Review SMS to 1 saved contact" }));
    const reviewDialog = screen.getByRole("dialog");
    expect(mocks.publicSosRequest).not.toHaveBeenCalledWith(
      "/api/sos/send",
      "POST",
      expect.anything(),
    );

    await user.click(within(reviewDialog).getByRole("button", { name: "Complete security check" }));
    fireEvent.click(within(reviewDialog).getByRole("checkbox", {
      name: /I understand this will send an emergency SMS now/,
    }));
    await user.click(within(reviewDialog).getByRole("button", { name: "Confirm and send SMS" }));

    await waitFor(() => expect(mocks.publicSosRequest).toHaveBeenCalledWith(
      "/api/sos/send",
      "POST",
      expect.objectContaining({
        alertId: alert.id,
        confirmed: true,
        includeLocation: false,
        location: null,
        captchaToken: "mock-turnstile-token",
      }),
    ));
    expect(screen.getByText("Queued by Twilio")).toBeInTheDocument();
    expect(screen.getByText(/does not confirm delivery/i)).toBeInTheDocument();
  });
});

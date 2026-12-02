import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  ensurePublicAccessToken: vi.fn(),
  getPublicAccessToken: vi.fn(),
  publicSosRequest: vi.fn(),
}));

vi.mock("../services/publicSos", () => ({
  ...mocks,
  PUBLIC_SOS_ATTESTATION_VERSION: "sender-attestation-v1",
}));
vi.mock("./TurnstileChallenge", () => ({
  TurnstileChallenge: ({ onToken }: { onToken: (token: string) => void }) => (
    <button onClick={() => onToken("mock-turnstile-token")} type="button">Complete security check</button>
  ),
}));

import { PublicSmsContacts } from "./PublicSmsContacts";

describe("public SMS contact setup", () => {
  beforeEach(() => {
    let attested = false;
    const savedRecipients: Array<{ id: string; name: string; phone: string; status: "active" }> = [];
    mocks.ensurePublicAccessToken.mockReset().mockResolvedValue("anonymous-access-token");
    mocks.getPublicAccessToken.mockReset().mockResolvedValue("anonymous-access-token");
    mocks.publicSosRequest.mockReset().mockImplementation(async (path: string, method: string, body?: Record<string, unknown>) => {
      if (path === "/api/sos/contacts" && method === "GET") {
        return {
          recipients: [...savedRecipients],
          attested,
          attestationVersion: "sender-attestation-v1",
        };
      }
      if (path === "/api/sos/attest" && method === "POST") {
        attested = true;
        return { attested: true, attestationVersion: "sender-attestation-v1" };
      }
      if (path === "/api/sos/contacts" && method === "POST") {
        const recipient = {
          id: `recipient-${savedRecipients.length + 1}`,
          name: String(body?.name),
          phone: `•••• ${String(body?.phone).slice(-4)}`,
          status: "active" as const,
        };
        savedRecipients.push(recipient);
        return { recipient, message: "Contact saved. No SMS was sent during setup." };
      }
      throw new Error("unexpected_request");
    });
  });

  it("records sender attestation once, then adds contacts without per-contact attestations", async () => {
    const user = userEvent.setup();
    render(<PublicSmsContacts />);

    await user.type(await screen.findByLabelText("Contact name"), "Family contact");
    await user.type(screen.getByLabelText("Indian mobile number (+91 E.164)"), "+919876543210");
    await user.click(screen.getByRole("button", { name: "Add contact" }));

    const attestation = within(screen.getByRole("dialog"));
    expect(attestation.getByRole("heading", { name: "Confirm sender attestation" })).toBeInTheDocument();
    await user.click(attestation.getByRole("checkbox"));
    await user.click(attestation.getByRole("button", { name: "Complete security check" }));
    await user.click(attestation.getByRole("button", { name: "Confirm once" }));

    await waitFor(() => expect(mocks.publicSosRequest).toHaveBeenCalledWith(
      "/api/sos/attest",
      "POST",
      expect.objectContaining({
        confirmed: true,
        version: "sender-attestation-v1",
        captchaToken: "mock-turnstile-token",
      }),
    ));
    expect(screen.getByRole("heading", { name: "Save emergency contact?" })).toBeInTheDocument();
    const saveDialog = within(screen.getByRole("dialog"));
    expect(saveDialog.queryByRole("checkbox")).not.toBeInTheDocument();
    await user.click(saveDialog.getByRole("button", { name: "Complete security check" }));
    await user.click(saveDialog.getByRole("button", { name: "Save contact" }));

    expect(await screen.findByText("Family contact")).toBeInTheDocument();
    expect(mocks.publicSosRequest).toHaveBeenCalledWith("/api/sos/contacts", "POST", expect.any(Object));

    await user.clear(screen.getByLabelText("Contact name"));
    await user.type(screen.getByLabelText("Contact name"), "Another contact");
    await user.type(screen.getByLabelText("Indian mobile number (+91 E.164)"), "+919876543211");
    await user.click(screen.getByRole("button", { name: "Add contact" }));

    const secondSaveDialog = within(screen.getByRole("dialog"));
    expect(secondSaveDialog.getByRole("heading", { name: "Save emergency contact?" })).toBeInTheDocument();
    expect(secondSaveDialog.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(mocks.publicSosRequest.mock.calls.filter(([path]) => path === "/api/sos/attest")).toHaveLength(1);
  });
});

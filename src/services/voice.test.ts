import { describe, expect, it } from "vitest";
import { normalizeVoiceCommand } from "./voice";

describe("voice command normalization", () => {
  it("normalizes punctuation and spacing without changing command words", () => {
    expect(normalizeVoiceCommand("  Confirm SOS! ")).toBe("confirm sos");
    expect(normalizeVoiceCommand("Help   Someone")).toBe("help someone");
  });
});

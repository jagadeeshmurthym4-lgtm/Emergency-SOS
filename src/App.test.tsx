import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { transitionAlertStatus } from "./services/alerts";
import type { AlertRecord } from "./types";

const styles = readFileSync("src/styles.css", "utf8");
const getCurrentPosition = vi.fn<Geolocation["getCurrentPosition"]>();
const watchPosition = vi.fn<Geolocation["watchPosition"]>();
const clearWatch = vi.fn<Geolocation["clearWatch"]>();

function installGeolocation() {
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: { getCurrentPosition, watchPosition, clearWatch },
  });
}

async function activateSos(user: ReturnType<typeof userEvent.setup>) {
  void user;
  pressAndHold(screen.getByRole("button", { name: "Activate SOS" }));
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(screen.getByRole("region", { name: "Active emergency" })).toBeInTheDocument();
}

function pressAndHold(button: HTMLElement, key?: " " | "Enter") {
  const alreadyUsingFakeTimers = vi.isFakeTimers();
  if (!alreadyUsingFakeTimers) vi.useFakeTimers();
  if (key) fireEvent.keyDown(button, { key });
  else fireEvent.pointerDown(button, { button: 0 });
  act(() => vi.advanceTimersByTime(2_000));
  if (key) fireEvent.keyUp(button, { key });
  else fireEvent.pointerUp(button, { button: 0 });
  if (!alreadyUsingFakeTimers) vi.useRealTimers();
}

async function openContacts(user: ReturnType<typeof userEvent.setup>) {
  const mainNavigation = within(screen.getByRole("navigation", { name: "Main navigation" }));
  await user.click(mainNavigation.getByRole("button", { name: "Trusted contacts" }));
}

async function addContact(
  user: ReturnType<typeof userEvent.setup>,
  name = "Sam Taylor",
  phone = "+91 90000 12345",
) {
  await user.click(screen.getByRole("button", { name: "Add contact" }));
  await user.type(screen.getByLabelText("Full name"), name);
  await user.type(screen.getByLabelText("Relationship"), "Friend");
  await user.type(screen.getByLabelText("Indian mobile number"), phone);
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Add contact" }));
}

function seedTrustedContact() {
  localStorage.setItem("emergency-sos.contacts.v1", JSON.stringify({
    version: 1,
    contacts: [{
      id: "trusted-contact-1",
      name: "Riya Sharma",
      relationship: "Sister",
      phone: "+91 98765 43210",
      isEmergencyContact: false,
      selectedForAlerts: false,
    }],
  }));
}

function successfulPosition(latitude = 37.7749, longitude = -122.4194, accuracy = 17.2): GeolocationPosition {
  return {
    coords: {
      latitude,
      longitude,
      accuracy,
      altitude: null,
      altitudeAccuracy: null,
      heading: null,
      speed: null,
      toJSON: () => ({ latitude, longitude, accuracy }),
    },
    timestamp: Date.now(),
    toJSON: () => ({ timestamp: Date.now() }),
  };
}

describe("Emergency SOS UI", () => {
  beforeEach(() => {
    localStorage.clear();
    window.history.replaceState(null, "", window.location.pathname);
    getCurrentPosition.mockReset();
    watchPosition.mockReset();
    watchPosition.mockReturnValue(1);
    clearWatch.mockReset();
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
    installGeolocation();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("navigates between the requested screens and marks the active destination", async () => {
    const user = userEvent.setup();
    render(<App />);

    expect(screen.getByRole("heading", { name: /your safety space/i })).toBeInTheDocument();

    const mainNavigation = within(screen.getByRole("navigation", { name: "Main navigation" }));
    await user.click(mainNavigation.getByRole("button", { name: "Trusted contacts" }));
    expect(screen.getByRole("heading", { name: "Trusted contacts" })).toBeInTheDocument();
    expect(window.location.hash).toBe("#/contacts");
    expect(mainNavigation.getByRole("button", { name: "Trusted contacts" })).toHaveAttribute("aria-current", "page");

    await user.click(mainNavigation.getByRole("button", { name: "Alert history" }));
    expect(screen.getByRole("heading", { name: "Alert history" })).toBeInTheDocument();
    await user.click(mainNavigation.getByRole("button", { name: "Nearby services" }));
    expect(screen.getByRole("heading", { name: "Nearby emergency services" })).toBeInTheDocument();
    expect(getCurrentPosition).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Return to SOS" }));
    expect(screen.getByRole("heading", { name: /your safety space/i })).toBeInTheDocument();
    await user.click(mainNavigation.getByRole("button", { name: "Emergency actions" }));
    expect(screen.getByRole("heading", { name: "Emergency actions" })).toBeInTheDocument();
    await user.click(mainNavigation.getByRole("button", { name: "Settings" }));
    expect(screen.getByRole("heading", { name: "Settings" })).toBeInTheDocument();
    expect(window.location.hash).toBe("#/settings");
  });

  it("opens a deep-linked section and follows browser history route changes", () => {
    window.history.replaceState(null, "", "#/settings");
    render(<App />);
    expect(screen.getByRole("heading", { name: "Settings" })).toBeInTheDocument();

    act(() => {
      window.history.pushState(null, "", "#/help-someone");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(screen.getByRole("heading", { name: "Help someone" })).toBeInTheDocument();
  });

  it("supports mobile profile editing without storing personal data", async () => {
    const user = userEvent.setup();
    render(<App />);
    const mobileNavigation = within(screen.getByRole("navigation", { name: "Mobile navigation", hidden: true }));
    await user.click(mobileNavigation.getByRole("button", { name: "Profile", hidden: true }));
    await user.type(screen.getByLabelText("Your name"), "Sam Taylor");
    await user.type(screen.getByLabelText("Phone number 1"), "+91 98765 43210");
    await user.click(screen.getByRole("button", { name: "Save profile" }));
    expect(screen.getByText("Profile saved for this session.")).toBeInTheDocument();
    expect(localStorage.getItem("emergency-sos.profile.v1")).toBeNull();

    await user.click(mobileNavigation.getByRole("button", { name: "Settings", hidden: true }));
    expect(screen.getByRole("heading", { name: "Settings" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Learn more" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("GPS is requested only after you choose to use your location or activate SOS.");
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Understood" }));

    await user.click(mobileNavigation.getByRole("button", { name: "Emergency actions", hidden: true }));
    expect(mobileNavigation.getByRole("button", { name: "Emergency actions", hidden: true })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("heading", { name: "Emergency actions" })).toBeInTheDocument();
  });

  it("keeps the A+ and A− accessibility controls usable", async () => {
    const user = userEvent.setup();
    const { container } = render(<App />);
    const app = container.querySelector(".app-shell");

    await user.click(screen.getByRole("button", { name: "Increase text size" }));
    expect(app).toHaveStyle({ "--text-zoom": "1.1" });
    expect(screen.getByText("110%")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Decrease text size" }));
    expect(app).toHaveStyle({ "--text-zoom": "1" });
    expect(screen.getByText("100%")).toBeInTheDocument();
  });

  it("switches between English, Hindi, and Kannada and persists the selection", async () => {
    const user = userEvent.setup();
    const view = render(<App />);
    const language = screen.getByRole("combobox", { name: "Language" });

    await user.selectOptions(language, "hi");
    expect(screen.getByRole("heading", { name: "मदद पास ही है।" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Main navigation" })).toHaveTextContent("अवलोकन");
    expect(screen.getByRole("link", { name: "112 · राष्ट्रीय आपातकाल" })).toHaveAttribute("href", "tel:112");
    expect(localStorage.getItem("emergency-sos.language.v1")).toBe("hi");

    await user.selectOptions(screen.getByRole("combobox", { name: "भाषा" }), "kn");
    expect(screen.getByRole("heading", { name: "ಸಹಾಯ ಹತ್ತಿರದಲ್ಲಿದೆ." })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "ಭಾಷೆ" })).toHaveValue("kn");
    expect(localStorage.getItem("emergency-sos.language.v1")).toBe("kn");

    view.unmount();
    render(<App />);
    expect(screen.getByRole("heading", { name: "ಸಹಾಯ ಹತ್ತಿರದಲ್ಲಿದೆ." })).toBeInTheDocument();
  });

  it("shows user-activated one-tap helpline links on the overview", () => {
    render(<App />);
    expect(screen.getByRole("link", { name: "112 · National Emergency" })).toHaveAttribute("href", "tel:112");
    expect(screen.getByRole("link", { name: "181 · Women Helpline" })).toHaveAttribute("href", "tel:181");
    expect(screen.getByRole("link", { name: "1098 · Childline" })).toHaveAttribute("href", "tel:1098");
  });

  it("shows a real map without requesting GPS on application startup", () => {
    render(<App />);
    expect(screen.getByRole("application", { name: /interactive openstreetmap/i })).toBeInTheDocument();
    expect(screen.getByText("Allow location access to show your real position.")).toBeInTheDocument();
    expect(screen.queryByLabelText(/GPS location snapshot/)).not.toBeInTheDocument();
    expect(getCurrentPosition).not.toHaveBeenCalled();
    expect(watchPosition).not.toHaveBeenCalled();
  });

  it("does not expose authentication or messaging status UI on any screen", async () => {
    const user = userEvent.setup();
    render(<App />);
    const expectNoMessagingUi = () => {
      expect(screen.queryByRole("button", { name: /sign in|sign up|send.*message/i })).not.toBeInTheDocument();
      expect(screen.queryByText("Prepare secure messaging")).not.toBeInTheDocument();
      expect(screen.queryByText(/SMS|text message|messaging status/i)).not.toBeInTheDocument();
    };
    const mainNavigation = within(screen.getByRole("navigation", { name: "Main navigation" }));

    expectNoMessagingUi();
    for (const screenName of ["Trusted contacts", "Alert history", "Emergency actions", "Settings", "Help someone"]) {
      await user.click(mainNavigation.getByRole("button", { name: screenName }));
      expectNoMessagingUi();
    }

    const mobileNavigation = within(screen.getByRole("navigation", { name: "Mobile navigation", hidden: true }));
    await user.click(mobileNavigation.getByRole("button", { name: "Profile", hidden: true }));
    expectNoMessagingUi();
  });

  it("limits the network indicator to ONLINE or OFFLINE", () => {
    const { container } = render(<App />);
    const indicator = () => container.querySelector(".network-banner");

    expect(indicator()?.textContent?.trim()).toBe("ONLINE");
    expect(indicator()?.querySelector("p, span")).toBeNull();

    act(() => {
      Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
      window.dispatchEvent(new Event("offline"));
    });

    expect(indicator()?.textContent?.trim()).toBe("OFFLINE");
    expect(indicator()?.querySelector("p, span")).toBeNull();
  });

  it("keeps pending local records separate from online connectivity status", async () => {
    const user = userEvent.setup();
    const { container } = render(<App />);
    await activateSos(user);

    expect(screen.getByText("ONLINE")).toBeInTheDocument();
    expect(screen.queryByText("OFFLINE")).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: /Pending local records/ })).toHaveTextContent("PENDING · LOCAL ONLY");
    expect(screen.getByRole("region", { name: /Pending local records/ })).toHaveTextContent("Local only; no sync endpoint configured.");
    const quickActions = container.querySelector(".quick-actions-row");
    const pendingRecords = container.querySelector(".pending-records");
    expect(quickActions).not.toBeNull();
    expect(pendingRecords).not.toBeNull();
    expect(quickActions!.compareDocumentPosition(pendingRecords!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("uses browser connectivity rather than an offline event or pending local records", async () => {
    render(<App />);
    await activateSos(userEvent.setup());

    act(() => {
      window.dispatchEvent(new Event("offline"));
    });

    expect(navigator.onLine).toBe(true);
    expect(screen.getByText("ONLINE")).toBeInTheDocument();
    expect(screen.queryByText("OFFLINE")).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: /Pending local records/ })).toHaveTextContent("PENDING · LOCAL ONLY");
  });

  it("shows the short-hold helper and uses the configured hold duration", async () => {
    vi.useFakeTimers();
    try {
      render(<App />);
      const button = screen.getByRole("button", { name: "Activate SOS" });
      fireEvent.pointerDown(button, { button: 0 });
      act(() => vi.advanceTimersByTime(1_999));
      fireEvent.pointerUp(button, { button: 0 });

      expect(screen.getByText("Hold for 2 seconds to trigger SOS")).toHaveAttribute("role", "status");
      expect(screen.queryByRole("region", { name: "Active emergency" })).not.toBeInTheDocument();

      fireEvent.keyDown(button, { key: " " });
      act(() => vi.advanceTimersByTime(1_999));
      fireEvent.keyUp(button, { key: " " });
      expect(screen.getByText("Hold for 2 seconds to trigger SOS")).toHaveAttribute("role", "status");
      expect(screen.queryByRole("region", { name: "Active emergency" })).not.toBeInTheDocument();

      fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("button", { name: "Settings" }));
      fireEvent.change(screen.getByLabelText("SOS hold duration"), { target: { value: "3" } });
      fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("button", { name: "Overview" }));
      fireEvent.pointerDown(screen.getByRole("button", { name: "Activate SOS" }), { button: 0 });
      act(() => vi.advanceTimersByTime(1_000));
      fireEvent.pointerUp(screen.getByRole("button", { name: "Activate SOS" }), { button: 0 });

      expect(screen.getByText("Hold for 3 seconds to trigger SOS")).toHaveAttribute("role", "status");
      expect(screen.queryByRole("region", { name: "Active emergency" })).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("updates the map marker from GPS requested by an explicit SOS action", async () => {
    getCurrentPosition.mockImplementation((success) => success(successfulPosition()));
    const user = userEvent.setup();
    render(<App />);
    await activateSos(user);
    expect(screen.getByRole("img", { name: /GPS location snapshot, accuracy 17 metres/ })).toBeInTheDocument();
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
  });

  it("activates a local SOS record after a hold", async () => {
    const user = userEvent.setup();
    render(<App />);

    expect(screen.getByText("ONLINE")).toBeInTheDocument();
    await activateSos(user);
    expect(screen.getByRole("region", { name: "Active emergency" })).toBeInTheDocument();
    const savedAlerts = JSON.parse(localStorage.getItem("emergency-sos.alerts.v1") ?? "null").alerts;
    expect(savedAlerts).toHaveLength(1);
    expect(savedAlerts[0].events.some((event: { type: string }) => event.type === "offline_queued")).toBe(false);
    expect(JSON.parse(localStorage.getItem("emergency-sos.offline-queue.v1") ?? "null").items).toHaveLength(1);
    expect(screen.getByRole("region", { name: /Pending local records/ })).toHaveTextContent("PENDING · LOCAL ONLY");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("cancels a short press and accepts keyboard activation only after the hold", () => {
    vi.useFakeTimers();
    try {
      render(<App />);
      const button = screen.getByRole("button", { name: "Activate SOS" });
      fireEvent.pointerDown(button, { button: 0 });
      act(() => vi.advanceTimersByTime(1_999));
      expect(screen.queryByRole("region", { name: "Active emergency" })).not.toBeInTheDocument();
      fireEvent.pointerUp(button, { button: 0 });
      act(() => vi.advanceTimersByTime(2_000));
      expect(screen.queryByRole("region", { name: "Active emergency" })).not.toBeInTheDocument();

      pressAndHold(button, "Enter");
      expect(screen.getByRole("region", { name: "Active emergency" })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows hold progress and announces SOS hold, cancellation, and creation", () => {
    vi.useFakeTimers();
    try {
      render(<App />);
      const button = screen.getByRole("button", { name: "Activate SOS" });
      const announcement = document.querySelector('[aria-live="polite"].sr-only');
      expect(announcement).not.toBeNull();
      fireEvent.pointerDown(button, { button: 0 });
      expect(document.querySelector(".sos-progress-ring")).toHaveClass("sos-progress-ring--active");
      expect(announcement).toHaveTextContent("Holding SOS...");
      fireEvent.pointerUp(button, { button: 0 });
      expect(document.querySelector(".sos-progress-ring")).not.toHaveClass("sos-progress-ring--active");
      expect(announcement).toHaveTextContent("SOS cancelled");

      fireEvent.keyDown(button, { key: " " });
      act(() => vi.advanceTimersByTime(2_000));
      expect(announcement).toHaveTextContent("SOS record created");
      fireEvent.keyUp(button, { key: " " });
      expect(screen.getByRole("region", { name: "Active emergency" })).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Cancel active alert" }));
      fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Confirm cancellation" }));
      expect(announcement).toHaveTextContent("SOS cancelled");
    } finally {
      vi.useRealTimers();
    }
  });

  it("rejects invalid Indian profile phone numbers without saving", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("button", { name: "Profile" }));
    await user.type(screen.getByLabelText("Phone number 1"), "+1 415 555 0100");
    await user.click(screen.getByLabelText(/opt in to save my profile/i));
    await user.click(screen.getByRole("button", { name: "Save profile" }));

    expect(screen.getByRole("alert")).toHaveTextContent("Enter a valid 10-digit Indian mobile number (+91).");
    expect(screen.getByLabelText("Phone number 1")).toHaveAttribute("aria-invalid", "true");
    expect(localStorage.getItem("emergency-sos.profile.v1")).toBeNull();
  });

  it("persists profile and Medical ID only after explicit opt-in", async () => {
    const user = userEvent.setup();
    render(<App />);
    const mobileNavigation = within(screen.getByRole("navigation", { name: "Mobile navigation", hidden: true }));
    await user.click(mobileNavigation.getByRole("button", { name: "Profile", hidden: true }));
    await user.type(screen.getByLabelText("Your name"), "Riya Sharma");
    await user.click(screen.getByLabelText(/opt in to save my profile/i));
    await user.selectOptions(screen.getByLabelText("Blood group"), "B+");
    await user.type(screen.getByLabelText("Allergies"), "Penicillin");
    await user.click(screen.getByRole("button", { name: "Save profile" }));

    const stored = JSON.parse(localStorage.getItem("emergency-sos.profile.v1") ?? "null");
    expect(stored).toMatchObject({
      optIn: true,
      profile: { name: "Riya Sharma" },
      medicalId: { bloodGroup: "B+", allergies: "Penicillin" },
    });
  });

  it("stores app preferences while keeping emergency numbers region-specific", async () => {
    const user = userEvent.setup();
    render(<App />);
    const navigation = within(screen.getByRole("navigation", { name: "Main navigation" }));
    await user.click(navigation.getByRole("button", { name: "Settings" }));
    await user.selectOptions(screen.getByLabelText("SOS hold duration"), "3");
    await user.selectOptions(screen.getByLabelText("Country or region"), "US");
    await user.click(navigation.getByRole("button", { name: "Emergency actions" }));

    expect(screen.getByText("No unverified numbers")).toBeInTheDocument();
    expect(screen.queryByText("112")).not.toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem("emergency-sos.preferences.v1") ?? "null")).toMatchObject({
      holdSeconds: 3,
      region: "US",
    });
  });

  it("keeps an offline SOS record pending locally after reconnect without an endpoint", async () => {
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    getCurrentPosition.mockImplementation((success) => success(successfulPosition(37.775, -122.419, 8)));
    const user = userEvent.setup();
    render(<App />);

    expect(screen.getByText("OFFLINE")).toBeInTheDocument();
    await activateSos(user);
    await screen.findByText("37.77500");
    const queued = JSON.parse(localStorage.getItem("emergency-sos.offline-queue.v1") ?? "null");
    expect(queued.items).toHaveLength(1);
    expect(queued.items[0].alert.events.some((event: { type: string }) => event.type === "offline_queued")).toBe(true);
    expect(queued.items[0].alert.location).toMatchObject({ latitude: 37.775, longitude: -122.419, accuracy: 8 });
    expect(screen.getByRole("region", { name: "Active emergency" })).toHaveTextContent("Local record · no emergency dispatch.");

    act(() => {
      Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
      window.dispatchEvent(new Event("online"));
    });

    expect(JSON.parse(localStorage.getItem("emergency-sos.offline-queue.v1") ?? "null").items).toHaveLength(1);
    const pendingRegion = screen.getByRole("region", { name: /Pending local records/ });
    expect(within(pendingRegion).getByText("Local only; no sync endpoint configured.")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Active emergency" })).toHaveTextContent("Offline record reconciled locally");
  });

  it("queues the active record and latest GPS snapshot when connectivity is interrupted", async () => {
    getCurrentPosition.mockImplementation((success) => success(successfulPosition()));
    const user = userEvent.setup();
    render(<App />);
    await activateSos(user);
    await screen.findByText("37.77490");

    act(() => {
      Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
      window.dispatchEvent(new Event("offline"));
    });

    const queued = JSON.parse(localStorage.getItem("emergency-sos.offline-queue.v1") ?? "null");
    expect(queued.items).toHaveLength(1);
    expect(queued.items[0].alert.location).toMatchObject({ latitude: 37.7749, longitude: -122.4194 });
    expect(queued.items[0].alert.events.some((event: { type: string }) => event.type === "offline_queued")).toBe(true);
    expect(screen.getByText("OFFLINE")).toBeInTheDocument();
  });

  it("reports an offline queue write failure without claiming successful queuing", async () => {
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    const originalSetItem = Storage.prototype.setItem;
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation((key, value) => {
      if (key === "emergency-sos.offline-queue.v1") throw new DOMException("Quota exceeded", "QuotaExceededError");
      originalSetItem.call(localStorage, key, value);
    });
    const user = userEvent.setup();
    render(<App />);
    try {
      await activateSos(user);

      expect(screen.getByText(/pending queue copy could not be saved; no sync request was made/i)).toBeInTheDocument();
      const savedAlerts = JSON.parse(localStorage.getItem("emergency-sos.alerts.v1") ?? "null").alerts;
      expect(savedAlerts).toHaveLength(1);
      expect(savedAlerts[0].events.some((event: { type: string }) => event.type === "offline_queued")).toBe(false);
      expect(localStorage.getItem("emergency-sos.offline-queue.v1")).toBeNull();
    } finally {
      setItem.mockRestore();
    }
  });

  it("shows simulated responder tracking only after GPS and a local SOS are available", async () => {
    getCurrentPosition.mockImplementation((success) => success(successfulPosition()));
    const user = userEvent.setup();
    render(<App />);
    await activateSos(user);
    await user.click(screen.getByRole("button", { name: "Start simulated response" }));

    expect(screen.getByRole("region", { name: "Simulated responder tracking" })).toHaveTextContent("Assigned");
    expect(screen.getByRole("img", { name: /Simulated responder location, assigned, demo only/ })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Restart simulation" }));
    expect(screen.getByRole("region", { name: "Simulated responder tracking" })).toHaveTextContent("Assigned");
    await user.click(screen.getByRole("button", { name: "Stop simulation" }));
    expect(screen.getByRole("region", { name: "Simulated responder tracking" })).toHaveTextContent("Not started");
    expect(screen.queryByRole("img", { name: /Simulated responder location/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Start simulated response" }));
    await user.click(screen.getByRole("button", { name: "Cancel active alert" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Confirm cancellation" }));
    expect(screen.getByRole("region", { name: "Simulated responder tracking" })).toHaveTextContent("Not started");
  });

  it("captures and saves a bystander incident without contacting anyone", async () => {
    getCurrentPosition.mockImplementation((success) => success(successfulPosition()));
    const user = userEvent.setup();
    render(<App />);
    const navigation = within(screen.getByRole("navigation", { name: "Main navigation" }));
    await user.click(navigation.getByRole("button", { name: "Help someone" }));
    await user.selectOptions(screen.getByLabelText("What happened?"), "medical");
    await user.type(screen.getByLabelText(/Incident notes/), "Person needs first aid");
    await user.click(screen.getByRole("button", { name: "Capture incident location" }));
    expect(await screen.findByText(/37\.77490, -122\.41940/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save incident" }));

    const stored = JSON.parse(localStorage.getItem("emergency-sos.alerts.v1") ?? "null");
    expect(stored.alerts[0]).toMatchObject({
      origin: "bystander",
      incidentType: "medical",
      incidentNotes: "Person needs first aid",
      location: { latitude: 37.7749, longitude: -122.4194 },
    });

    expect(screen.getByRole("region", { name: "Active emergency" })).toHaveTextContent("BYSTANDER REPORT");
    expect(screen.getByRole("region", { name: "Active emergency" })).toHaveTextContent("Local record · no emergency dispatch.");
    await user.click(navigation.getByRole("button", { name: "Alert history" }));
    expect(screen.getByText("Bystander incident")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: `View details for alert ${stored.alerts[0].id}` }));
    expect(within(screen.getByRole("dialog")).getByText("Person needs first aid")).toBeInTheDocument();
  });

  it("requires both incident notes and a location before saving a bystander report", async () => {
    getCurrentPosition.mockImplementation((success) => success(successfulPosition()));
    const user = userEvent.setup();
    render(<App />);
    await user.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("button", { name: "Help someone" }));
    await user.type(screen.getByLabelText(/Incident notes/), "Needs assistance");
    await user.click(screen.getByRole("button", { name: "Save incident" }));

    expect(screen.getByRole("alert")).toHaveTextContent("Enter incident notes and capture or select a location before saving.");
    expect(localStorage.getItem("emergency-sos.alerts.v1")).toBeNull();

    await user.clear(screen.getByLabelText(/Incident notes/));
    await user.click(screen.getByRole("button", { name: "Capture incident location" }));
    await screen.findByText(/37\.77490, -122\.41940/);
    await user.click(screen.getByRole("button", { name: "Save incident" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Enter incident notes and capture or select a location before saving.");
    expect(localStorage.getItem("emergency-sos.alerts.v1")).toBeNull();
  });

  it("keeps the active alert and cancel dialog opaque and high contrast", async () => {
    const stylesheet = document.createElement("style");
    stylesheet.textContent = styles;
    document.head.append(stylesheet);
    const user = userEvent.setup();
    const { container } = render(<App />);
    try {
      await activateSos(user);
      const activeAlert = screen.getByRole("region", { name: "Active emergency" });
      expect(getComputedStyle(activeAlert).backgroundColor).toBe("rgb(255, 255, 255)");
      await user.click(screen.getByRole("button", { name: "Cancel active alert" }));
      const dialog = screen.getByRole("dialog");
      expect(getComputedStyle(dialog).backgroundColor).toBe("rgb(255, 255, 255)");

      fireEvent.click(screen.getByRole("button", { name: "Toggle high contrast" }));
      expect(container.querySelector(".app-shell")).toHaveClass("app-shell--high-contrast");
      expect(getComputedStyle(activeAlert).backgroundColor).toBe("rgb(255, 255, 255)");
      expect(getComputedStyle(dialog).color).toBe("rgb(0, 0, 0)");
      expect(getComputedStyle(within(dialog).getByRole("button", { name: "Confirm cancellation" })).backgroundColor).toBe("rgb(143, 21, 27)");
    } finally {
      stylesheet.remove();
    }
  });

  it("increases and decreases the text zoom above its readable default", async () => {
    const stylesheet = document.createElement("style");
    stylesheet.textContent = styles;
    document.head.append(stylesheet);
    const user = userEvent.setup();
    const { container } = render(<App />);
    const appShell = container.querySelector(".app-shell");
    try {
      const decreaseButton = screen.getByRole("button", { name: "Decrease text size" });
      const increaseButton = screen.getByRole("button", { name: "Increase text size" });

      expect(appShell).toHaveStyle({ "--text-zoom": "1" });
      expect(decreaseButton).toBeDisabled();
      await user.click(increaseButton);
      expect(appShell).toHaveClass("app-shell--large-text");
      expect(appShell).toHaveStyle({ "--text-zoom": "1.1" });
      expect(screen.getByText("110%")).toBeInTheDocument();
      await user.click(increaseButton);
      expect(appShell).toHaveStyle({ "--text-zoom": "1.2" });
      const topbar = container.querySelector(".topbar")!;
      const topbarActions = container.querySelector(".topbar-actions")!;
      const headerControls = [
        screen.getByRole("button", { name: "About Emergency SOS" }),
        container.querySelector(".topbar-profile")!,
        screen.getByRole("button", { name: "Increase text size" }),
        screen.getByRole("button", { name: "Toggle high contrast" }),
      ];
      expect(getComputedStyle(topbar).flexWrap).toBe("wrap");
      expect(getComputedStyle(topbarActions).flexWrap).toBe("wrap");
      expect(getComputedStyle(topbarActions).gap).toBe("8px");
      for (const control of headerControls) {
        expect(getComputedStyle(control).flexShrink).toBe("0");
      }
      await user.click(decreaseButton);
      expect(appShell).toHaveStyle({ "--text-zoom": "1.1" });
      await user.click(decreaseButton);
      expect(appShell).not.toHaveClass("app-shell--large-text");
      expect(appShell).toHaveStyle({ "--text-zoom": "1" });
      expect(screen.getByText("100%")).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "Toggle high contrast" }));

      expect(appShell).toHaveClass("app-shell--high-contrast");
      expect(screen.getByRole("button", { name: "Toggle high contrast" })).toHaveAttribute("aria-pressed", "true");
      expect(getComputedStyle(screen.getByText(/Hold the SOS button for/)).color).toBe("rgb(226, 232, 240)");
      expect(getComputedStyle(screen.getByText("HOLD 2 SEC")).whiteSpace).toBe("nowrap");
      expect(getComputedStyle(container.querySelector(".topbar-help + .topbar-profile")!).marginLeft).toBe("0px");
    } finally {
      stylesheet.remove();
    }
  });

  it("uses the requested breadcrumb labels and singular trusted-circle count", async () => {
    seedTrustedContact();
    const user = userEvent.setup();
    render(<App />);

    expect(screen.getByText("1 person")).toBeInTheDocument();

    const navigation = within(screen.getByRole("navigation", { name: "Main navigation" }));
    await user.click(navigation.getByRole("button", { name: "Help someone" }));
    expect(screen.getByText("Help someone", { selector: ".topbar-context strong" })).toBeInTheDocument();
    await user.click(navigation.getByRole("button", { name: "Nearby services" }));
    expect(screen.getByText("Nearby services", { selector: ".topbar-context strong" })).toBeInTheDocument();
  });

  it("pluralizes trusted-circle counts", () => {
    seedTrustedContact();
    const storedContacts = JSON.parse(localStorage.getItem("emergency-sos.contacts.v1") ?? "null");
    storedContacts.contacts.push({
      ...storedContacts.contacts[0],
      id: "trusted-contact-2",
      name: "Arun Sharma",
      phone: "+91 98765 43211",
    });
    localStorage.setItem("emergency-sos.contacts.v1", JSON.stringify(storedContacts));
    render(<App />);

    expect(screen.getByText("2 people")).toBeInTheDocument();
  });

  it("traps keyboard focus in dialogs and restores it when closed", async () => {
    const user = userEvent.setup();
    render(<App />);
    const trigger = screen.getByRole("button", { name: "About Emergency SOS" });
    await user.click(trigger);
    const dialog = screen.getByRole("dialog");
    const focusable = dialog.querySelectorAll<HTMLElement>("button, a[href]");

    expect(dialog.contains(document.activeElement)).toBe(true);
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(focusable[focusable.length - 1]);
    await user.tab();
    expect(document.activeElement).toBe(focusable[0]);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(document.activeElement).toBe(trigger);
  });

  it("activates a timestamped unique local alert with one tap", async () => {
    const user = userEvent.setup();
    render(<App />);

    await activateSos(user);

    const activeEmergency = within(screen.getByRole("region", { name: "Active emergency" }));
    expect(activeEmergency.getByText("ACTIVE")).toBeInTheDocument();
    expect(activeEmergency.getByText("SOS initiated")).toBeInTheDocument();
    const stored = JSON.parse(localStorage.getItem("emergency-sos.alerts.v1") ?? "null");
    const alert = stored.alerts[0];
    expect(alert.status).toBe("ACTIVE");
    expect(alert.id).toMatch(/^sos-/);
    expect(Number.isNaN(Date.parse(alert.activatedAt))).toBe(false);
    expect(alert.events[0].timestamp).toBe(alert.activatedAt);
    expect(alert.events[0].type).toBe("sos_initiated");
    expect(screen.getByText("Local record · no emergency dispatch.")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Recent alert history" })).toHaveTextContent("ACTIVE");
  });

  it("requires confirmation to cancel and records the actual cancellation event", async () => {
    const user = userEvent.setup();
    render(<App />);
    await activateSos(user);

    await user.click(screen.getByRole("button", { name: "Cancel active alert" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("Cancel this local alert?");
    expect(screen.getByRole("region", { name: "Active emergency" })).toHaveTextContent("ACTIVE");
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Confirm cancellation" }));

    expect(screen.queryByRole("region", { name: "Active emergency" })).not.toBeInTheDocument();
    expect(screen.getByText("Alert cancelled")).toBeInTheDocument();
    const stored = JSON.parse(localStorage.getItem("emergency-sos.alerts.v1") ?? "null");
    expect(stored.alerts[0].status).toBe("CANCELLED");
    expect(stored.alerts[0].events.at(-1).type).toBe("alert_cancelled");
    expect(Number.isNaN(Date.parse(stored.alerts[0].events.at(-1).timestamp))).toBe(false);
    expect(JSON.parse(localStorage.getItem("emergency-sos.offline-queue.v1") ?? "null").items).toHaveLength(0);
    expect(screen.queryByRole("region", { name: /Pending local records/ })).not.toBeInTheDocument();
    expect(screen.getByText("1 local record")).toBeInTheDocument();
    expect(screen.getByText("Saved alert records").nextElementSibling).toHaveTextContent("1");
    expect(screen.getByRole("region", { name: "Recent alert history" })).toHaveTextContent("CANCELLED");

    await user.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("button", { name: "Alert history" }));
    expect(screen.getByText("CANCELLED")).toBeInTheDocument();
    expect(screen.getByText("1", { selector: ".heading-count-number" })).toBeInTheDocument();
  });

  it("removes legacy cancelled queue entries without losing their alert history", async () => {
    const timestamp = new Date().toISOString();
    const cancelledAlert: AlertRecord = {
      id: "sos-legacy-cancelled",
      activatedAt: timestamp,
      status: "CANCELLED",
      location: null,
      locationState: "idle",
      locationError: null,
      events: [{
        id: "sos-legacy-cancelled-event",
        type: "alert_cancelled",
        timestamp,
        message: "The local SOS record was cancelled.",
      }],
    };
    localStorage.setItem("emergency-sos.alerts.v1", JSON.stringify({ version: 1, alerts: [cancelledAlert] }));
    localStorage.setItem("emergency-sos.offline-queue.v1", JSON.stringify({
      version: 1,
      items: [{
        alert: cancelledAlert,
        updatedAt: timestamp,
        attempts: 0,
        lastAttemptAt: null,
        lastError: null,
      }],
    }));

    const user = userEvent.setup();
    render(<App />);

    expect(screen.queryByRole("region", { name: /Pending local records/ })).not.toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem("emergency-sos.offline-queue.v1") ?? "null").items).toHaveLength(0);
    expect(JSON.parse(localStorage.getItem("emergency-sos.alerts.v1") ?? "null").alerts)
      .toContainEqual(expect.objectContaining({ id: cancelledAlert.id, status: "CANCELLED" }));
    await user.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("button", { name: "Alert history" }));
    expect(screen.getByText("CANCELLED")).toBeInTheDocument();
  });

  it("requires confirmation to resolve and persists the resolved status and timestamp", async () => {
    const user = userEvent.setup();
    const view = render(<App />);
    await activateSos(user);

    await user.click(screen.getByRole("button", { name: "Mark resolved" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("Resolve this local alert?");
    expect(screen.getByRole("region", { name: "Active emergency" })).toHaveTextContent("ACTIVE");
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Confirm resolved" }));

    const stored = JSON.parse(localStorage.getItem("emergency-sos.alerts.v1") ?? "null");
    const alertId = stored.alerts[0].id;
    expect(stored.alerts[0].status).toBe("RESOLVED");
    expect(stored.alerts[0].events.at(-1).type).toBe("alert_resolved");
    expect(Number.isNaN(Date.parse(stored.alerts[0].events.at(-1).timestamp))).toBe(false);
    expect(JSON.parse(localStorage.getItem("emergency-sos.offline-queue.v1") ?? "null").items).toHaveLength(0);
    expect(screen.queryByRole("region", { name: /Pending local records/ })).not.toBeInTheDocument();
    view.unmount();
    render(<App />);
    await user.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("button", { name: "Alert history" }));
    expect(screen.getByText("RESOLVED")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: `View details for alert ${alertId}` }));
    expect(within(screen.getByRole("dialog")).getByText("Alert resolved")).toBeInTheDocument();
  });

  it("rejects terminal and mismatched alert status transitions", () => {
    const timestamp = new Date().toISOString();
    const cancelledAlert: AlertRecord = {
      id: "sos-cancelled",
      activatedAt: timestamp,
      status: "CANCELLED",
      location: null,
      locationState: "idle",
      locationError: null,
      events: [],
    };
    const resolvedEvent = {
      id: "event-resolved",
      type: "alert_resolved" as const,
      timestamp,
      message: "Resolved",
    };
    const cancelledEvent = {
      ...resolvedEvent,
      id: "event-cancelled",
      type: "alert_cancelled" as const,
    };

    expect(transitionAlertStatus(cancelledAlert, "RESOLVED", resolvedEvent)).toBe(cancelledAlert);
    expect(transitionAlertStatus({ ...cancelledAlert, status: "ACTIVE" }, "RESOLVED", cancelledEvent)).toEqual({
      ...cancelledAlert,
      status: "ACTIVE",
    });
  });

  it("prevents duplicate SOS activation while an alert is active", async () => {
    const user = userEvent.setup();
    render(<App />);
    await activateSos(user);

    const sosButton = screen.getByRole("button", { name: "SOS alert is already active" });
    expect(sosButton).toBeDisabled();
    expect(JSON.parse(localStorage.getItem("emergency-sos.alerts.v1") ?? "null").alerts.filter((alert: { status: string }) => alert.status === "ACTIVE")).toHaveLength(1);
  });

  it("enforces a cooldown after an SOS is cancelled", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
    try {
      render(<App />);
      pressAndHold(screen.getByRole("button", { name: "Activate SOS" }));
      fireEvent.click(screen.getByRole("button", { name: "Cancel active alert" }));
      fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Confirm cancellation" }));

      expect(screen.getByRole("button", { name: "Activate SOS" })).toBeDisabled();
      act(() => vi.advanceTimersByTime(30_000));
      expect(screen.getByRole("button", { name: "Activate SOS" })).toBeEnabled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("reports localStorage write failures without crashing the active SOS flow", async () => {
    const user = userEvent.setup();
    const originalSetItem = Storage.prototype.setItem;
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation((key, value) => {
      if (key === "emergency-sos.alerts.v1") throw new DOMException("Quota exceeded", "QuotaExceededError");
      originalSetItem.call(localStorage, key, value);
    });
    render(<App />);
    await activateSos(user);

    expect(screen.getByRole("alert")).toHaveTextContent("Alert history could not be saved on this device.");
    expect(screen.getByRole("region", { name: "Active emergency" })).toHaveTextContent("ACTIVE");
    setItem.mockRestore();
  });

  it("generates a different alert ID for each confirmed activation", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
    try {
      render(<App />);
      pressAndHold(screen.getByRole("button", { name: "Activate SOS" }));
      const firstId = JSON.parse(localStorage.getItem("emergency-sos.alerts.v1") ?? "null").alerts[0].id;

      fireEvent.click(screen.getByRole("button", { name: "Cancel active alert" }));
      fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Confirm cancellation" }));
      act(() => vi.advanceTimersByTime(30_000));
      pressAndHold(screen.getByRole("button", { name: "Activate SOS" }));
      const stored = JSON.parse(localStorage.getItem("emergency-sos.alerts.v1") ?? "null");
      expect(stored.alerts[1].id).not.toBe(firstId);
    } finally {
      vi.useRealTimers();
    }
  });

  it("requests and stores real browser coordinates only after the user asks", async () => {
    getCurrentPosition.mockImplementation((success) => success(successfulPosition()));
    const user = userEvent.setup();
    render(<App />);
    await activateSos(user);

    expect(getCurrentPosition).toHaveBeenCalledWith(
      expect.any(Function),
      expect.any(Function),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 },
    );
    expect(screen.getByText("37.77490")).toBeInTheDocument();
    expect(screen.getByText("-122.41940")).toBeInTheDocument();
    expect(screen.getByText("±17 m")).toBeInTheDocument();
    expect(screen.getByText("Available")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /open in google maps/i })).toHaveAttribute(
      "href",
      "https://www.google.com/maps/search/?api=1&query=37.7749%2C-122.4194",
    );
    const activeEmergency = within(screen.getByRole("region", { name: "Active emergency" }));
    expect(activeEmergency.getByText("Location permission requested")).toBeInTheDocument();
    expect(activeEmergency.getByText("Location captured")).toBeInTheDocument();
  });

  it("requests a fresh SOS location instead of reusing Nearby Services coordinates", async () => {
    getCurrentPosition
      .mockImplementationOnce((success) => success(successfulPosition(37.7749, -122.4194)))
      .mockImplementationOnce((success) => success(successfulPosition(37.8, -122.4)));
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ elements: [] })));
    const user = userEvent.setup();
    render(<App />);
    const mainNavigation = within(screen.getByRole("navigation", { name: "Main navigation" }));
    await user.click(mainNavigation.getByRole("button", { name: "Nearby services" }));
    await user.click(screen.getByRole("button", { name: "Use my location" }));
    await screen.findByRole("button", { name: "Refresh my location" });
    await user.click(screen.getByRole("button", { name: "Return to SOS" }));
    await activateSos(user);

    expect(getCurrentPosition).toHaveBeenCalledTimes(2);
    expect(screen.getByText("37.80000")).toBeInTheDocument();
    const savedAlerts = JSON.parse(localStorage.getItem("emergency-sos.alerts.v1") ?? "null").alerts;
    expect(savedAlerts[0].location).toMatchObject({ latitude: 37.8, longitude: -122.4 });
  });

  it("shows a clear denied-permission state without inventing coordinates", async () => {
    getCurrentPosition.mockImplementation((_success, error) => {
      error?.({ code: 1, message: "Permission denied" } as GeolocationPositionError);
    });
    const user = userEvent.setup();
    render(<App />);
    await activateSos(user);

    const currentLocation = within(screen.getByRole("region", { name: "Current location" }));
    expect(currentLocation.getByText(/Location permission was denied/)).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Active emergency" })).getByText("Location unavailable")).toBeInTheDocument();
    expect(screen.queryByText("Latitude")).not.toBeInTheDocument();
  });

  it("reports a location timeout as an error state", async () => {
    getCurrentPosition.mockImplementation((_success, error) => {
      error?.({ code: 3, message: "Timed out" } as GeolocationPositionError);
    });
    const user = userEvent.setup();
    render(<App />);
    await activateSos(user);

    expect(within(screen.getByRole("region", { name: "Current location" })).getByText(/Location lookup timed out/)).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Active emergency" })).getByText("Location unavailable")).toBeInTheDocument();
  });

  it("handles browsers without geolocation and does not create coordinates", async () => {
    Object.defineProperty(navigator, "geolocation", { configurable: true, value: undefined });
    const user = userEvent.setup();
    render(<App />);
    await activateSos(user);

    expect(within(screen.getByRole("region", { name: "Current location" })).getByText(/does not support location access/)).toBeInTheDocument();
    expect(getCurrentPosition).not.toHaveBeenCalled();
    expect(screen.queryByText("Latitude")).not.toBeInTheDocument();
  });

  it("restores active alerts and their timeline from local storage after remount", async () => {
    getCurrentPosition.mockImplementation((success) => success(successfulPosition()));
    const user = userEvent.setup();
    const view = render(<App />);
    await activateSos(user);
    const stored = JSON.parse(localStorage.getItem("emergency-sos.alerts.v1") ?? "null");
    const alertId = stored.alerts[0].id;
    view.unmount();

    render(<App />);

    const activeEmergency = within(screen.getByRole("region", { name: "Active emergency" }));
    expect(activeEmergency.getByText(alertId)).toBeInTheDocument();
    expect(activeEmergency.getByText("ACTIVE")).toBeInTheDocument();
    expect(activeEmergency.getByText("SOS initiated")).toBeInTheDocument();
    expect(activeEmergency.getByText("Location captured")).toBeInTheDocument();
    expect(activeEmergency.getByText("37.77490")).toBeInTheDocument();
  });

  it("ignores malformed saved data and reports the storage issue", () => {
    localStorage.setItem("emergency-sos.alerts.v1", JSON.stringify({ version: 1, alerts: [{ id: "invalid" }] }));

    render(<App />);

    expect(screen.getByRole("alert")).toHaveTextContent("Saved alert history was invalid and has been ignored.");
    expect(screen.queryByRole("region", { name: "Active emergency" })).not.toBeInTheDocument();
  });

  it("rejects stored coordinates outside valid latitude and longitude ranges", () => {
    const timestamp = new Date().toISOString();
    localStorage.setItem("emergency-sos.alerts.v1", JSON.stringify({
      version: 1,
      alerts: [{
        id: "sos-invalid-location",
        activatedAt: timestamp,
        status: "ACTIVE",
        location: { latitude: 120, longitude: 25, accuracy: 10, capturedAt: timestamp },
        locationState: "captured",
        locationError: null,
        events: [{ id: "event-1", type: "sos_initiated", timestamp, message: "Invalid stored record" }],
      }],
    }));

    render(<App />);

    expect(screen.getByRole("alert")).toHaveTextContent("Saved alert history was invalid and has been ignored.");
    expect(screen.queryByText("sos-invalid-location")).not.toBeInTheDocument();
  });

  it("adds a contact and stores the normalized Indian phone number", async () => {
    const user = userEvent.setup();
    render(<App />);
    await openContacts(user);
    await addContact(user);

    expect(screen.getByText("Sam Taylor")).toBeInTheDocument();
    expect(screen.getByText("+91 90000 12345")).toBeInTheDocument();
    const stored = JSON.parse(localStorage.getItem("emergency-sos.contacts.v1") ?? "null");
    expect(stored.contacts.some((contact: { name: string }) => contact.name === "Sam Taylor")).toBe(true);
    expect(localStorage.getItem("emergency-sos.alerts.v1")).toBeNull();
  });

  it("edits contacts and allows emergency contact marking", async () => {
    seedTrustedContact();
    const user = userEvent.setup();
    render(<App />);
    await openContacts(user);
    await user.click(screen.getByRole("button", { name: "Edit Riya Sharma" }));
    const dialog = within(screen.getByRole("dialog"));
    await user.clear(screen.getByLabelText("Full name"));
    await user.type(screen.getByLabelText("Full name"), "Riya Kapoor");
    await user.clear(screen.getByLabelText("Indian mobile number"));
    await user.type(screen.getByLabelText("Indian mobile number"), "9123456789");
    await user.click(screen.getByLabelText("Mark as an emergency contact"));
    await user.click(dialog.getByRole("button", { name: "Save changes" }));

    expect(screen.getByText("Riya Kapoor")).toBeInTheDocument();
    expect(screen.getByText("+91 91234 56789")).toBeInTheDocument();
    expect(screen.getByText("Emergency contact")).toBeInTheDocument();
    const stored = JSON.parse(localStorage.getItem("emergency-sos.contacts.v1") ?? "null");
    expect(stored.contacts.find((contact: { name: string }) => contact.name === "Riya Kapoor").isEmergencyContact).toBe(true);
  });

  it("rejects invalid Indian numbers and duplicate normalized phone numbers", async () => {
    seedTrustedContact();
    const user = userEvent.setup();
    render(<App />);
    await openContacts(user);
    await user.click(screen.getByRole("button", { name: "Add contact" }));
    await user.type(screen.getByLabelText("Full name"), "Sam Taylor");
    const phoneInput = screen.getByLabelText("Indian mobile number");
    await user.type(phoneInput, "1234567890");
    const dialog = within(screen.getByRole("dialog"));
    await user.click(dialog.getByRole("button", { name: "Add contact" }));
    expect(dialog.getByRole("alert")).toHaveTextContent(/valid 10-digit Indian mobile number/i);

    await user.clear(phoneInput);
    await user.type(phoneInput, "9876543210");
    await user.click(dialog.getByRole("button", { name: "Add contact" }));
    expect(dialog.getByRole("alert")).toHaveTextContent("That phone number is already saved to another contact.");
    expect(screen.queryByText("Sam Taylor")).not.toBeInTheDocument();
  });

  it("selects alert recipients, shows them on the dashboard, and restores selection after remount", async () => {
    seedTrustedContact();
    const user = userEvent.setup();
    const view = render(<App />);
    await openContacts(user);
    const selection = screen.getByRole("checkbox", { name: "Select Riya Sharma for future emergency alerts" });
    await user.click(selection);
    expect(selection).toBeChecked();

    const stored = JSON.parse(localStorage.getItem("emergency-sos.contacts.v1") ?? "null");
    expect(stored.contacts.find((contact: { name: string }) => contact.name === "Riya Sharma").selectedForAlerts).toBe(true);
    await user.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("button", { name: "Overview" }));
    expect(screen.getByText("Riya Sharma")).toBeInTheDocument();
    expect(screen.getByText("Selected contacts")).toBeInTheDocument();

    view.unmount();
    render(<App />);
    expect(screen.getByText("Riya Sharma")).toBeInTheDocument();
    expect(screen.getByText("Selected contacts")).toBeInTheDocument();
  });

  it("deletes a contact only after confirmation and preserves alert history", async () => {
    seedTrustedContact();
    const user = userEvent.setup();
    render(<App />);
    await activateSos(user);
    await openContacts(user);
    await user.click(screen.getByRole("checkbox", { name: "Select Riya Sharma for future emergency alerts" }));
    await user.click(screen.getByRole("button", { name: "Delete Riya Sharma" }));
    const confirmation = within(screen.getByRole("dialog"));
    expect(screen.getByRole("dialog")).toHaveTextContent("Existing SOS records and alert history will remain unchanged.");
    await user.click(confirmation.getByRole("button", { name: "Remove contact" }));

    expect(screen.queryByText("Riya Sharma")).not.toBeInTheDocument();
    const storedContacts = JSON.parse(localStorage.getItem("emergency-sos.contacts.v1") ?? "null");
    expect(storedContacts.contacts.some((contact: { name: string }) => contact.name === "Riya Sharma")).toBe(false);
    const storedAlerts = JSON.parse(localStorage.getItem("emergency-sos.alerts.v1") ?? "null");
    expect(storedAlerts.alerts).toHaveLength(1);
    expect(storedAlerts.alerts[0].status).toBe("ACTIVE");
  });

  it("shows a real alert history record and its timeline details", async () => {
    getCurrentPosition.mockImplementation((success) => success(successfulPosition()));
    const user = userEvent.setup();
    render(<App />);
    await activateSos(user);
    await user.click(screen.getByRole("button", { name: "Cancel active alert" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Confirm cancellation" }));
    const alertId = JSON.parse(localStorage.getItem("emergency-sos.alerts.v1") ?? "null").alerts[0].id;
    await user.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("button", { name: "Alert history" }));

    expect(screen.getByText(`Local record · ${alertId}`)).toBeInTheDocument();
    expect(screen.getByText("CANCELLED")).toBeInTheDocument();
    expect(screen.getByText("37.77490, -122.41940")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: `View details for alert ${alertId}` }));

    const details = within(screen.getByRole("dialog"));
    expect(details.getByText(alertId)).toBeInTheDocument();
    expect(within(details.getByRole("list", { name: "Emergency timeline" })).getByText("SOS initiated")).toBeInTheDocument();
    expect(within(details.getByRole("list", { name: "Emergency timeline" })).getByText("Location permission requested")).toBeInTheDocument();
    expect(within(details.getByRole("list", { name: "Emergency timeline" })).getByText("Location captured")).toBeInTheDocument();
    expect(within(details.getByRole("list", { name: "Emergency timeline" })).getByText("Alert cancelled")).toBeInTheDocument();
    expect(details.getByRole("link", { name: /open in google maps/i })).toBeInTheDocument();
    const timelineLabels = within(details.getByRole("list", { name: "Emergency timeline" }))
      .getAllByRole("listitem")
      .map((item) => item.textContent ?? "");
    expect(timelineLabels.findIndex((label) => label.includes("SOS initiated"))).toBeLessThan(
      timelineLabels.findIndex((label) => label.includes("Location permission requested")),
    );
    expect(timelineLabels.findIndex((label) => label.includes("Location permission requested"))).toBeLessThan(
      timelineLabels.findIndex((label) => label.includes("Location captured")),
    );
    expect(timelineLabels.findIndex((label) => label.includes("Location captured"))).toBeLessThan(
      timelineLabels.findIndex((label) => label.includes("Alert cancelled")),
    );
  });

  it("confirms all India emergency call shortcuts before exposing tel links", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("button", { name: "Emergency actions" }));

    const primaryCall = screen.getByRole("button", { name: "Call India emergency number 112" });
    await user.click(primaryCall);
    expect(screen.getByRole("dialog")).toHaveTextContent("Call Police?");
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Not now" }));

    for (const [service, number] of [["Police", "112"], ["Ambulance", "112"], ["Women Helpline", "181"], ["Child Helpline", "1098"]]) {
      const callButton = screen.getByRole("button", { name: `Call ${service} ${number}` });
      expect(screen.queryByRole("link", { name: "Open calling interface" })).not.toBeInTheDocument();
      await user.click(callButton);
      expect(screen.getByRole("dialog")).toHaveTextContent(`Call ${service}?`);
      expect(screen.getByRole("dialog")).toHaveTextContent("Confirm the call there.");
      expect(screen.getByRole("link", { name: "Open calling interface" })).toHaveAttribute("href", `tel:${number}`);
      await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Not now" }));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    }
  });

  it("ignores malformed contact data without overwriting it or altering alert history", () => {
    const malformedContacts = JSON.stringify({
      version: 1,
      contacts: [
        { id: "duplicate", name: "Sam Taylor", relationship: "Friend", phone: "+91 98765 43210", isEmergencyContact: false, selectedForAlerts: false, isSample: false },
        { id: "duplicate", name: "Lee Taylor", relationship: "Friend", phone: "+91 87654 32109", isEmergencyContact: false, selectedForAlerts: false, isSample: false },
      ],
    });
    const existingAlerts = JSON.stringify({ version: 1, alerts: [] });
    localStorage.setItem("emergency-sos.contacts.v1", malformedContacts);
    localStorage.setItem("emergency-sos.alerts.v1", existingAlerts);

    render(<App />);

    expect(screen.getByRole("alert")).toHaveTextContent("Saved contacts were invalid and have been ignored.");
    expect(localStorage.getItem("emergency-sos.contacts.v1")).toBe(malformedContacts);
    expect(localStorage.getItem("emergency-sos.alerts.v1")).toBe(existingAlerts);
  });

  it("shows the contacts empty state when no contact records are saved", async () => {
    localStorage.setItem("emergency-sos.contacts.v1", JSON.stringify({ version: 1, contacts: [] }));
    const user = userEvent.setup();
    render(<App />);
    await openContacts(user);

    expect(screen.getByRole("heading", { name: "Your circle starts here" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add your first contact" })).toBeInTheDocument();
  });

  it("removes previously saved fictional starter contacts", async () => {
    localStorage.setItem("emergency-sos.contacts.v1", JSON.stringify({
      version: 1,
      contacts: [{
        id: "contact-1",
        name: "Riya Sharma",
        relationship: "Sister",
        phone: "+91 98765 43210",
        isEmergencyContact: false,
        selectedForAlerts: false,
        isSample: true,
      }],
    }));
    const user = userEvent.setup();
    render(<App />);
    await openContacts(user);
    expect(screen.queryByText("Riya Sharma")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Your circle starts here" })).toBeInTheDocument();
  });
});

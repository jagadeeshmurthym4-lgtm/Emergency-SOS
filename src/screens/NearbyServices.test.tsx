import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NearbyServices } from "./NearbyServices";

const getCurrentPosition = vi.fn<Geolocation["getCurrentPosition"]>();

function installGeolocation() {
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: { getCurrentPosition },
  });
}

function position(latitude = 37.7749): GeolocationPosition {
  return {
    coords: {
      latitude,
      longitude: -122.4194,
      accuracy: 10,
      altitude: null,
      altitudeAccuracy: null,
      heading: null,
      speed: null,
      toJSON: () => ({}),
    },
    timestamp: Date.now(),
    toJSON: () => ({}),
  };
}

describe("Nearby Services screen", () => {
  beforeEach(() => {
    getCurrentPosition.mockReset();
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
    installGeolocation();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("requests browser location only after the user chooses and reports permission denial", async () => {
    getCurrentPosition.mockImplementation((_success, error) => {
      error?.({ code: 1, message: "Permission denied" } as GeolocationPositionError);
    });
    const user = userEvent.setup();
    render(<NearbyServices onLocation={vi.fn()} onNavigate={vi.fn()} />);

    expect(getCurrentPosition).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Use my location" }));

    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole("alert")).toHaveTextContent(/permission was denied/i);
    expect(screen.queryByText(/Latitude/)).not.toBeInTheDocument();
  });

  it("shows the nearby offline blocker only while the browser is offline", () => {
    render(<NearbyServices onLocation={vi.fn()} onNavigate={vi.fn()} />);

    expect(screen.queryByText(/You are offline/)).not.toBeInTheDocument();
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    expect(screen.queryByText(/You are offline/)).not.toBeInTheDocument();

    act(() => {
      Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
      window.dispatchEvent(new Event("offline"));
    });
    expect(screen.getByRole("status")).toHaveTextContent("You are offline.");

    act(() => {
      Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
      window.dispatchEvent(new Event("online"));
    });
    expect(screen.queryByText(/You are offline/)).not.toBeInTheDocument();
  });

  it("shows a real selected place and reports an OSRM route failure", async () => {
    getCurrentPosition.mockImplementation((success) => success(position()));
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("overpass-api.de")) {
        return new Response(JSON.stringify({
          elements: [{
            type: "node",
            id: 501,
            lat: 37.775,
            lon: -122.419,
            tags: {
              amenity: "hospital",
              name: "Harbor Medical Center",
              "addr:place": "Market Street",
              "addr:housenumber": "42",
              "addr:county": "San Francisco County",
            },
          }],
        }));
      }
      return new Response(JSON.stringify({ code: "NoRoute", routes: [] }));
    });
    const user = userEvent.setup();
    render(<NearbyServices onLocation={vi.fn()} onNavigate={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Use my location" }));
    const place = await screen.findByRole("button", { name: /Harbor Medical Center/ }, { timeout: 5_000 });
    await user.click(place);

    const details = screen.getByRole("region", { name: "Selected service details" });
    expect(within(details).getByText("Market Street 42, San Francisco County")).toBeInTheDocument();
    expect(within(details).getByRole("link", { name: "Google Maps navigation" })).toHaveAttribute(
      "href",
      "https://www.google.com/maps/dir/?api=1&destination=37.775%2C-122.419",
    );
    await user.click(within(details).getByRole("button", { name: "Get driving route" }));
    expect(await within(details).findByRole("alert", {}, { timeout: 5_000 })).toHaveTextContent(/No route was returned/);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("switches real result categories and renders provider results without misclassification", async () => {
    getCurrentPosition.mockImplementation((success) => success(position(38)));
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
      const query = new URLSearchParams(String(init?.body)).get("data") ?? "";
      const category = query.includes('["amenity"="pharmacy"]') ? "pharmacy" : "hospital";
      return new Response(JSON.stringify({
        elements: [{
          type: "node",
          id: category === "pharmacy" ? 702 : 701,
          lat: 37.775,
          lon: -122.419,
          tags: { amenity: category, name: category === "pharmacy" ? "Civic Pharmacy" : "Civic Hospital" },
        }],
      }));
    });
    const user = userEvent.setup();
    render(<NearbyServices onLocation={vi.fn()} onNavigate={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Use my location" }));
    expect(await screen.findByRole("button", { name: /Civic Hospital/ }, { timeout: 5_000 })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Pharmacies" }));
    expect(await screen.findByRole("button", { name: /Civic Pharmacy/ }, { timeout: 5_000 })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Civic Hospital/ })).not.toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(2);
  }, 15_000);
});

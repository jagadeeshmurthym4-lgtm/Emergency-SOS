import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fetchNearbyServices,
  fetchRoute,
  formatRouteDistance,
  formatRouteDuration,
  type NearbyCategory,
} from "./nearbyServices";

function response(data: unknown, status = 200, headers?: HeadersInit): Response {
  return new Response(JSON.stringify(data), { status, headers });
}

describe("Nearby Services providers", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("parses real place results and retains extended address fields", async () => {
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(response({
      elements: [
        {
          type: "node",
          id: 21,
          lat: 10,
          lon: 20,
          tags: {
            amenity: "hospital",
            name: "Central Hospital",
            "addr:place": "Old Town",
            "addr:housenumber": "7",
            "addr:district": "North District",
            "addr:county": "Example County",
            "addr:city": "Example City",
            "addr:postcode": "12345",
          },
        },
        { type: "node", id: 22, lat: 10.1, lon: 20.1, tags: { amenity: "pharmacy", name: "Not a hospital" } },
        { type: "node", id: 23, lat: 10.1, lon: 20.1, tags: { amenity: "hospital" } },
      ],
    }));

    const results = await fetchNearbyServices("hospital", { latitude: 10, longitude: 20 });

    expect(results).toEqual([{
      id: "node/21",
      name: "Central Hospital",
      category: "hospital",
      latitude: 10,
      longitude: 20,
      address: "Old Town 7, North District, Example County, Example City, 12345",
    }]);
    expect(fetch).toHaveBeenCalledWith(
      "https://overpass-api.de/api/interpreter",
      expect.objectContaining({ method: "POST" }),
    );
    const query = new URLSearchParams(String(fetch.mock.calls[0]?.[1]?.body)).get("data") ?? "";
    expect(query).toContain('["amenity"="hospital"]');
    expect(query).toContain("around:5000,10,20");
  });

  it("recognizes clinics from the supported OSM clinic tags", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(response({
      elements: [
        { type: "way", id: 31, center: { lat: 10, lon: 20 }, tags: { healthcare: "clinic", name: "Community Clinic" } },
        { type: "node", id: 32, lat: 10, lon: 20, tags: { amenity: "doctors", name: "Doctor office" } },
      ],
    }));
    const category: NearbyCategory = "clinic";

    await expect(fetchNearbyServices(category, { latitude: 11, longitude: 21 })).resolves.toMatchObject([
      { id: "way/31", name: "Community Clinic", category: "clinic" },
    ]);
  });

  it("retries Overpass rate limits and uses the supplied Retry-After delay", async () => {
    const timer = vi.spyOn(window, "setTimeout");
    const fetch = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(response({}, 429, { "Retry-After": "2" }))
      .mockResolvedValueOnce(response({ elements: [] }));

    await expect(fetchNearbyServices("police", { latitude: 31.25, longitude: 44.75 })).resolves.toEqual([]);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(timer).toHaveBeenCalledWith(expect.any(Function), 2_000);
  });

  it("reuses a recent result for the same category and approximate location", async () => {
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(response({
      elements: [{ type: "node", id: 45, lat: 52, lon: 4, tags: { amenity: "pharmacy", name: "Canal Pharmacy" } }],
    }));
    const location = { latitude: 52, longitude: 4 };

    await fetchNearbyServices("pharmacy", location);
    await fetchNearbyServices("pharmacy", location);

    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("returns only route geometry and metrics supplied by OSRM and reports failures", async () => {
    const fetch = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(response({
        code: "Ok",
        routes: [{
          distance: 1_250,
          duration: 540,
          geometry: { coordinates: [[20, 10], [20.1, 10.1]] },
        }],
      }))
      .mockResolvedValueOnce(response({ code: "NoRoute", routes: [] }));
    const origin = { latitude: 10, longitude: 20 };
    const destination = { latitude: 10.1, longitude: 20.1 };

    await expect(fetchRoute(origin, destination)).resolves.toEqual({
      coordinates: [[10, 20], [10.1, 20.1]],
      distanceMetres: 1_250,
      durationSeconds: 540,
    });
    await expect(fetchRoute(origin, destination)).rejects.toThrow("No route was returned");
    expect(String(fetch.mock.calls[0]?.[0])).toContain("/20,10;20.1,10.1?");
    expect(formatRouteDistance(1_250)).toBe("1.3 km");
    expect(formatRouteDuration(3_900)).toBe("1 hr 5 min");
  });
});

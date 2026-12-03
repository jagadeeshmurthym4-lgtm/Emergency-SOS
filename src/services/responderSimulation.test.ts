import { describe, expect, it } from "vitest";
import { advanceResponderSimulation, createResponderSimulation } from "./responderSimulation";
import type { AlertLocation } from "../types";

const destination: AlertLocation = {
  latitude: 37.7749,
  longitude: -122.4194,
  accuracy: 8,
  capturedAt: new Date(0).toISOString(),
  mapsUrl: "https://example.test/map",
};

describe("simulated responder route", () => {
  it("creates an explicitly local route ending at the user's GPS location", () => {
    const simulation = createResponderSimulation(destination, 1_000);

    expect(simulation.stage).toBe("assigned");
    expect(simulation.route).toHaveLength(3);
    expect(simulation.route.at(-1)).toEqual(destination);
    expect(simulation.position).not.toEqual(destination);
  });

  it("advances through assigned, on-the-way, and arrived stages without external dispatch", () => {
    const simulation = createResponderSimulation(destination, 1_000);

    expect(advanceResponderSimulation(simulation, 3_000).stage).toBe("on-the-way");
    const arrived = advanceResponderSimulation(simulation, 16_000);
    expect(arrived.stage).toBe("arrived");
    expect(arrived.position.latitude).toBe(destination.latitude);
    expect(arrived.position.longitude).toBe(destination.longitude);
    expect(arrived.etaSeconds).toBe(0);
  });
});

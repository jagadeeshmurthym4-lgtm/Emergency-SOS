import { createMapsUrl } from "./alerts";
import type { AlertLocation } from "../types";

export type ResponderStage = "assigned" | "on-the-way" | "arrived";

export type ResponderSimulation = {
  stage: ResponderStage;
  route: AlertLocation[];
  position: AlertLocation;
  progress: number;
  etaSeconds: number;
  startedAt: number;
};

const SIMULATION_DURATION_MS = 15_000;

export function createResponderSimulation(destination: AlertLocation, startedAt = Date.now()): ResponderSimulation {
  const longitudeOffset = 0.0025 / Math.max(Math.abs(Math.cos((destination.latitude * Math.PI) / 180)), 0.25);
  const route = [
    createPoint(destination.latitude + 0.0025, destination.longitude - longitudeOffset),
    createPoint(destination.latitude + 0.0012, destination.longitude - longitudeOffset / 2),
    destination,
  ];

  return {
    stage: "assigned",
    route,
    position: route[0],
    progress: 0,
    etaSeconds: Math.ceil(SIMULATION_DURATION_MS / 1_000),
    startedAt,
  };
}

export function advanceResponderSimulation(
  simulation: ResponderSimulation,
  now = Date.now(),
): ResponderSimulation {
  const elapsed = Math.max(0, now - simulation.startedAt);
  const progress = Math.min(1, elapsed / SIMULATION_DURATION_MS);
  const segmentCount = simulation.route.length - 1;
  const routeProgress = progress * segmentCount;
  const segment = Math.min(segmentCount - 1, Math.floor(routeProgress));
  const segmentProgress = progress === 1 ? 1 : routeProgress - segment;
  const from = simulation.route[segment];
  const to = simulation.route[segment + 1];
  const position = interpolate(from, to, segmentProgress);

  return {
    ...simulation,
    stage: progress === 1 ? "arrived" : progress >= 0.1 ? "on-the-way" : "assigned",
    position,
    progress,
    etaSeconds: Math.ceil((SIMULATION_DURATION_MS * (1 - progress)) / 1_000),
  };
}

function interpolate(from: AlertLocation, to: AlertLocation, amount: number): AlertLocation {
  const latitude = from.latitude + (to.latitude - from.latitude) * amount;
  const longitude = from.longitude + (to.longitude - from.longitude) * amount;
  return {
    latitude,
    longitude,
    accuracy: Math.max(from.accuracy, to.accuracy),
    capturedAt: new Date().toISOString(),
    mapsUrl: createMapsUrl(latitude, longitude),
  };
}

function createPoint(latitude: number, longitude: number): AlertLocation {
  const boundedLatitude = Math.max(-85, Math.min(85, latitude));
  const boundedLongitude = ((longitude + 180) % 360 + 360) % 360 - 180;
  return {
    latitude: boundedLatitude,
    longitude: boundedLongitude,
    accuracy: 0,
    capturedAt: new Date().toISOString(),
    mapsUrl: createMapsUrl(boundedLatitude, boundedLongitude),
  };
}

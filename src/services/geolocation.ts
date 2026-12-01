import { createMapsUrl } from "./alerts";
import type { AlertLocation } from "../types";

export type LocationResult =
  | { kind: "success"; location: AlertLocation }
  | { kind: "denied" | "error" | "unsupported"; message: string };

const locationOptions: PositionOptions = {
  enableHighAccuracy: true,
  timeout: 15_000,
  maximumAge: 0,
};

export function requestCurrentLocation(): Promise<LocationResult> {
  if (typeof navigator === "undefined" || !navigator.geolocation?.getCurrentPosition) {
    return Promise.resolve({
      kind: "unsupported",
      message: "This browser does not support location access.",
    });
  }

  return new Promise((resolve) => {
    try {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const { latitude, longitude, accuracy } = position.coords;
          if (
            !Number.isFinite(latitude) ||
            latitude < -90 ||
            latitude > 90 ||
            !Number.isFinite(longitude) ||
            longitude < -180 ||
            longitude > 180 ||
            !Number.isFinite(accuracy) ||
            accuracy < 0
          ) {
            resolve({ kind: "error", message: "The browser returned invalid location data. Try again." });
            return;
          }

          const capturedAt = new Date().toISOString();
          resolve({
            kind: "success",
            location: {
              latitude,
              longitude,
              accuracy,
              capturedAt,
              mapsUrl: createMapsUrl(latitude, longitude),
            },
          });
        },
        (error) => {
          if (error.code === 1) {
            resolve({
              kind: "denied",
              message: "Location permission was denied. Allow it in your browser settings if you want to try again.",
            });
          } else if (error.code === 3) {
            resolve({ kind: "error", message: "Location lookup timed out. Check your connection to GPS and try again." });
          } else {
            resolve({ kind: "error", message: "Your location could not be determined. Try again when you have a clear signal." });
          }
        },
        locationOptions,
      );
    } catch {
      resolve({ kind: "error", message: "The location request could not be started. Try again." });
    }
  });
}

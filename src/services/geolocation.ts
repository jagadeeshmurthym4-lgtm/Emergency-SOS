import { createMapsUrl } from "./alerts";
import type { AlertLocation } from "../types";

export type LocationResult =
  | { kind: "success"; location: AlertLocation }
  | { kind: "denied" | "error" | "unsupported"; message: string };

export type LiveLocationStatus = "idle" | "requesting" | "available" | "denied" | "error" | "unsupported";

const locationOptions: PositionOptions = {
  enableHighAccuracy: true,
  timeout: 15_000,
  maximumAge: 0,
};

function locationFromPosition(position: GeolocationPosition): AlertLocation | null {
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
    return null;
  }

  return {
    latitude,
    longitude,
    accuracy,
    capturedAt: new Date().toISOString(),
    mapsUrl: createMapsUrl(latitude, longitude),
  };
}

export function watchCurrentLocation(
  onLocation: (location: AlertLocation) => void,
  onStatus: (status: LiveLocationStatus, message?: string) => void,
): () => void {
  if (typeof navigator === "undefined" || !navigator.geolocation?.watchPosition) {
    onStatus("unsupported", "This browser does not support live location tracking.");
    return () => {};
  }

  onStatus("requesting");
  let watchId: number | undefined;
  try {
    watchId = navigator.geolocation.watchPosition(
      (position) => {
        const location = locationFromPosition(position);
        if (!location) {
          onStatus("error", "The browser returned invalid location data.");
          return;
        }
        onLocation(location);
        onStatus("available");
      },
      (error) => {
        if (error.code === 1) {
          onStatus("denied", "Location permission was denied. Allow it in your browser settings to show your position.");
        } else {
          onStatus("error", "Live location is temporarily unavailable. Check your GPS signal and try again.");
        }
      },
      locationOptions,
    );
  } catch {
    onStatus("error", "The live location request could not be started.");
    return () => {};
  }

  return () => {
    if (watchId !== undefined) navigator.geolocation?.clearWatch(watchId);
  };
}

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
          const location = locationFromPosition(position);
          if (!location) {
            resolve({ kind: "error", message: "The browser returned invalid location data. Try again." });
            return;
          }

          resolve({
            kind: "success",
            location,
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

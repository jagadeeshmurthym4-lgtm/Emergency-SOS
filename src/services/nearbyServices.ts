import type { AlertLocation } from "../types";

export type NearbyCategory = "hospital" | "clinic" | "pharmacy" | "police";

export type NearbyService = {
  id: string;
  name: string;
  category: NearbyCategory;
  latitude: number;
  longitude: number;
  address: string | null;
};

export type RouteResult = {
  coordinates: [number, number][];
  distanceMetres: number;
  durationSeconds: number;
};

type OverpassElement = {
  id: number;
  type: string;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
};

type OverpassResponse = { elements?: OverpassElement[] };
type OsmTags = Record<string, string>;

const OVERPASS_URL = "https://overpass-api.de/api/interpreter";
const OSRM_URL = "https://router.project-osrm.org/route/v1/driving";
const SEARCH_RADIUS_METRES = 5_000;
const REQUEST_INTERVAL_MS = 1_200;
const CACHE_DURATION_MS = 60_000;
const MAX_RETRIES = 2;
const resultCache = new Map<string, { expiresAt: number; results: NearbyService[] }>();
let lastRequestStartedAt = 0;
let requestQueue: Promise<void> = Promise.resolve();

const categoryFilters: Record<NearbyCategory, string> = {
  hospital: '["amenity"="hospital"],["healthcare"="hospital"]',
  clinic: '["amenity"="clinic"],["healthcare"="clinic"]',
  pharmacy: '["amenity"="pharmacy"],["healthcare"="pharmacy"]',
  police: '["amenity"="police"]',
};

function isValidLocation(location: Pick<AlertLocation, "latitude" | "longitude">) {
  return Number.isFinite(location.latitude)
    && location.latitude >= -90
    && location.latitude <= 90
    && Number.isFinite(location.longitude)
    && location.longitude >= -180
    && location.longitude <= 180;
}

function abortError() {
  return new DOMException("The request was cancelled.", "AbortError");
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw abortError();
}

function wait(milliseconds: number, signal?: AbortSignal): Promise<void> {
  throwIfAborted(signal);
  if (milliseconds <= 0) return Promise.resolve();

  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, milliseconds);
    const onAbort = () => {
      window.clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      reject(abortError());
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function retryAfterMilliseconds(value: string | null): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1_000;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : null;
}

async function throttledFetch(url: string, init: RequestInit, signal?: AbortSignal): Promise<Response> {
  const previous = requestQueue;
  let release: () => void = () => {};
  requestQueue = new Promise<void>((resolve) => { release = resolve; });
  await previous;

  try {
    const delay = Math.max(0, lastRequestStartedAt + REQUEST_INTERVAL_MS - Date.now());
    await wait(delay, signal);
    throwIfAborted(signal);
    lastRequestStartedAt = Date.now();
    return await fetch(url, { ...init, signal });
  } finally {
    release();
  }
}

function categoryFor(tags: OsmTags): NearbyCategory | null {
  if (tags.amenity) {
    if (tags.amenity === "hospital") return "hospital";
    if (tags.amenity === "clinic") return "clinic";
    if (tags.amenity === "pharmacy") return "pharmacy";
    if (tags.amenity === "police") return "police";
    return null;
  }
  if (tags.healthcare === "hospital") return "hospital";
  if (tags.healthcare === "clinic") return "clinic";
  if (tags.healthcare === "pharmacy") return "pharmacy";
  return null;
}

function formatAddress(tags: OsmTags): string | null {
  const street = tags["addr:street"] ?? tags["addr:place"];
  const streetLine = [street, tags["addr:housenumber"]].filter(Boolean).join(" ");
  const parts = [
    streetLine,
    tags["addr:suburb"],
    tags["addr:district"],
    tags["addr:county"],
    tags["addr:city"] ?? tags["addr:town"] ?? tags["addr:village"],
    tags["addr:state"],
    tags["addr:postcode"],
    tags["addr:country"],
  ].filter((part): part is string => Boolean(part?.trim()));
  const uniqueParts = parts.filter((part, index) => parts.findIndex((value) => value.toLocaleLowerCase() === part.toLocaleLowerCase()) === index);
  return uniqueParts.length > 0 ? uniqueParts.join(", ") : null;
}

function parseElements(elements: OverpassElement[], expectedCategory: NearbyCategory): NearbyService[] {
  const services = new Map<string, NearbyService>();
  for (const element of elements) {
    const tags = element.tags ?? {};
    const category = categoryFor(tags);
    const name = tags.name?.trim();
    const latitude = element.lat ?? element.center?.lat;
    const longitude = element.lon ?? element.center?.lon;
    if (category !== expectedCategory || !name || latitude === undefined || longitude === undefined) continue;
    if (!isValidLocation({ latitude, longitude })) continue;

    const id = `${element.type}/${element.id}`;
    services.set(id, {
      id,
      name,
      category,
      latitude,
      longitude,
      address: formatAddress(tags),
    });
  }
  return [...services.values()];
}

function queryFor(category: NearbyCategory, location: Pick<AlertLocation, "latitude" | "longitude">): string {
  const selectors = categoryFilters[category].split(",").map((filter) => {
    const tagFilter = filter.trim();
    return `node${tagFilter}(around:${SEARCH_RADIUS_METRES},${location.latitude},${location.longitude});way${tagFilter}(around:${SEARCH_RADIUS_METRES},${location.latitude},${location.longitude});relation${tagFilter}(around:${SEARCH_RADIUS_METRES},${location.latitude},${location.longitude});`;
  }).join("");
  return `[out:json][timeout:25];(${selectors});out center tags;`;
}

function cacheKey(category: NearbyCategory, location: Pick<AlertLocation, "latitude" | "longitude">) {
  return `${category}:${location.latitude.toFixed(4)}:${location.longitude.toFixed(4)}`;
}

export async function fetchNearbyServices(
  category: NearbyCategory,
  location: Pick<AlertLocation, "latitude" | "longitude">,
  signal?: AbortSignal,
): Promise<NearbyService[]> {
  if (!isValidLocation(location)) throw new Error("A valid GPS location is required to search nearby services.");
  throwIfAborted(signal);
  const key = cacheKey(category, location);
  const cached = resultCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.results;
  for (const [cacheKey, entry] of resultCache) {
    if (entry.expiresAt <= Date.now()) resultCache.delete(cacheKey);
  }

  const body = queryFor(category, location);
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    throwIfAborted(signal);
    let response: Response;
    try {
      response = await throttledFetch(OVERPASS_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
        body: new URLSearchParams({ data: body }),
      }, signal);
    } catch (error) {
      if (signal?.aborted || (error instanceof DOMException && error.name === "AbortError")) throw error;
      if (attempt === MAX_RETRIES) throw new Error("Nearby services could not be reached. Check your connection and try again.", { cause: error });
      await wait(1_000 * (attempt + 1), signal);
      continue;
    }

    if (response.status === 429 || response.status >= 500) {
      if (attempt === MAX_RETRIES) {
        throw new Error(response.status === 429
          ? "The map service is rate limiting requests. Please wait a moment before trying again."
          : `The map service returned HTTP ${response.status}. Please try again later.`);
      }
      const retryAfter = response.status === 429 ? retryAfterMilliseconds(response.headers.get("Retry-After")) : null;
      await wait(retryAfter ?? 1_000 * (attempt + 1), signal);
      continue;
    }
    if (!response.ok) throw new Error(`The map service returned HTTP ${response.status}.`);

    let data: OverpassResponse;
    try {
      data = await response.json() as OverpassResponse;
    } catch (error) {
      throw new Error("The map service returned an unreadable response.", { cause: error });
    }
    const results = parseElements(data.elements ?? [], category);
    if (resultCache.size >= 32) {
      const oldest = resultCache.keys().next();
      if (!oldest.done) resultCache.delete(oldest.value);
    }
    resultCache.set(key, { expiresAt: Date.now() + CACHE_DURATION_MS, results });
    return results;
  }
  throw new Error("Nearby services could not be loaded.");
}

export async function fetchRoute(
  origin: Pick<AlertLocation, "latitude" | "longitude">,
  destination: Pick<NearbyService, "latitude" | "longitude">,
  signal?: AbortSignal,
): Promise<RouteResult> {
  if (!isValidLocation(origin) || !isValidLocation(destination)) throw new Error("A valid origin and destination are required.");
  const url = `${OSRM_URL}/${origin.longitude},${origin.latitude};${destination.longitude},${destination.latitude}?overview=full&geometries=geojson&steps=false`;
  let response: Response;
  try {
    response = await throttledFetch(url, { method: "GET" }, signal);
  } catch (error) {
    if (signal?.aborted || (error instanceof DOMException && error.name === "AbortError")) throw error;
    throw new Error("A route could not be reached. Check your connection and try again.", { cause: error });
  }
  if (!response.ok) throw new Error(`The route service returned HTTP ${response.status}.`);

  let data: {
    code?: string;
    routes?: { distance?: number; duration?: number; geometry?: { coordinates?: [number, number][] } }[];
  };
  try {
    data = await response.json() as typeof data;
  } catch (error) {
    throw new Error("The route service returned an unreadable response.", { cause: error });
  }
  const route = data.routes?.[0];
  const coordinates = route?.geometry?.coordinates;
  const distanceMetres = route?.distance;
  const durationSeconds = route?.duration;
  if (
    data.code !== "Ok"
    || !route
    || typeof distanceMetres !== "number"
    || !Number.isFinite(distanceMetres)
    || typeof durationSeconds !== "number"
    || !Number.isFinite(durationSeconds)
    || !coordinates
    || coordinates.length < 2
  ) {
    throw new Error("No route was returned for this location.");
  }
  return {
    coordinates: coordinates.map(([longitude, latitude]) => [latitude, longitude]),
    distanceMetres,
    durationSeconds,
  };
}

export function formatRouteDistance(metres: number): string {
  return metres >= 1_000 ? `${(metres / 1_000).toFixed(1)} km` : `${Math.round(metres)} m`;
}

export function formatRouteDuration(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return remainingMinutes === 0 ? `${hours} hr` : `${hours} hr ${remainingMinutes} min`;
}

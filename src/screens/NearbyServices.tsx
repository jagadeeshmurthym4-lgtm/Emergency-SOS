import { useEffect, useRef, useState } from "react";
import { ArrowLeft, LocateFixed, MapPin, Navigation2 } from "lucide-react";
import L, { type LayerGroup, type Map as LeafletMap, type Polyline } from "leaflet";
import "leaflet/dist/leaflet.css";
import { requestCurrentLocation, type LocationResult } from "../services/geolocation";
import {
  fetchNearbyServices,
  fetchRoute,
  formatRouteDistance,
  formatRouteDuration,
  type NearbyCategory,
  type NearbyService,
  type RouteResult,
} from "../services/nearbyServices";
import type { AlertLocation, Screen } from "../types";

const categories: { id: NearbyCategory; label: string }[] = [
  { id: "hospital", label: "Hospitals" },
  { id: "clinic", label: "Medical clinics" },
  { id: "pharmacy", label: "Pharmacies" },
  { id: "police", label: "Police stations" },
];

const serviceColors: Record<NearbyCategory, string> = {
  hospital: "#d93d43",
  clinic: "#6958bd",
  pharmacy: "#268768",
  police: "#3764ad",
};

function mapsUrl(service: NearbyService) {
  const coordinates = `${service.latitude},${service.longitude}`;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(coordinates)}`;
}

function NearbyMap({
  location,
  services,
  selectedService,
  route,
  onSelect,
}: {
  location: AlertLocation | null;
  services: NearbyService[];
  selectedService: NearbyService | null;
  route: RouteResult | null;
  onSelect: (service: NearbyService) => void;
}) {
  const elementRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const markersRef = useRef<LayerGroup | null>(null);
  const routeRef = useRef<Polyline | null>(null);
  const onSelectRef = useRef(onSelect);

  useEffect(() => {
    if (!elementRef.current) return;
    const map = L.map(elementRef.current, { zoomControl: true }).setView([0, 0], 2);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
      maxZoom: 19,
    }).addTo(map);
    markersRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      markersRef.current = null;
      routeRef.current = null;
    };
  }, []);

  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);

  useEffect(() => {
    const map = mapRef.current;
    const markers = markersRef.current;
    if (!map || !markers) return;
    markers.clearLayers();
    if (location) {
      L.circleMarker([location.latitude, location.longitude], {
        radius: 8,
        color: "#fff",
        weight: 3,
        fillColor: "#2768b5",
        fillOpacity: 1,
      }).bindTooltip("Your current location").addTo(markers);
      map.setView([location.latitude, location.longitude], Math.max(map.getZoom(), 14));
    }

    for (const service of services) {
      const marker = L.circleMarker([service.latitude, service.longitude], {
        radius: selectedService?.id === service.id ? 9 : 7,
        color: "#fff",
        weight: 2,
        fillColor: serviceColors[service.category],
        fillOpacity: 1,
      });
      marker.bindTooltip(service.name);
      marker.on("click", () => onSelectRef.current(service));
      marker.addTo(markers);
    }
  }, [location, selectedService, services]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    routeRef.current?.remove();
    routeRef.current = null;
    if (route) {
      routeRef.current = L.polyline(route.coordinates, { color: "#285ca8", weight: 5, opacity: 0.85 }).addTo(map);
      map.fitBounds(routeRef.current.getBounds(), { padding: [28, 28] });
    }
  }, [route]);

  return (
    <div
      aria-label="Nearby services OpenStreetMap"
      className="nearby-map"
      ref={elementRef}
      role="application"
    />
  );
}

export function NearbyServices({
  onNavigate,
  onLocation,
}: {
  onNavigate: (screen: Screen) => void;
  onLocation: (location: AlertLocation) => void;
}) {
  const [category, setCategory] = useState<NearbyCategory>("hospital");
  const [location, setLocation] = useState<AlertLocation | null>(null);
  const [locationStatus, setLocationStatus] = useState<"idle" | "requesting" | "denied" | "error">("idle");
  const [locationError, setLocationError] = useState<string | null>(null);
  const [services, setServices] = useState<NearbyService[]>([]);
  const [loadingServices, setLoadingServices] = useState(false);
  const [serviceError, setServiceError] = useState<string | null>(null);
  const [selectedService, setSelectedService] = useState<NearbyService | null>(null);
  const [route, setRoute] = useState<RouteResult | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [loadingRoute, setLoadingRoute] = useState(false);
  const [online, setOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine);
  const serviceAbortRef = useRef<AbortController | null>(null);
  const routeAbortRef = useRef<AbortController | null>(null);
  const categoryLabel = categories.find((item) => item.id === category)?.label ?? "Nearby services";

  useEffect(() => {
    const updateOnline = () => setOnline(navigator.onLine);
    window.addEventListener("online", updateOnline);
    window.addEventListener("offline", updateOnline);
    return () => {
      window.removeEventListener("online", updateOnline);
      window.removeEventListener("offline", updateOnline);
    };
  }, []);

  function loadServices(nextCategory: NearbyCategory, nextLocation: AlertLocation) {
    serviceAbortRef.current?.abort();
    const controller = new AbortController();
    serviceAbortRef.current = controller;
    setLoadingServices(true);
    setServiceError(null);
    setServices([]);
    setSelectedService(null);
    setRoute(null);
    routeAbortRef.current?.abort();
    setLoadingRoute(false);
    void fetchNearbyServices(nextCategory, nextLocation, controller.signal)
      .then(setServices)
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setServiceError(error instanceof Error ? error.message : "Nearby services could not be loaded.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingServices(false);
      });
  }

  useEffect(() => () => {
    serviceAbortRef.current?.abort();
    routeAbortRef.current?.abort();
  }, []);

  async function requestLocation() {
    if (locationStatus === "requesting") return;
    setLocationStatus("requesting");
    setLocationError(null);
    const result: LocationResult = await requestCurrentLocation();
    if (result.kind === "success") {
      setLocation(result.location);
      onLocation(result.location);
      setLocationStatus("idle");
      loadServices(category, result.location);
      return;
    }
    setLocationStatus(result.kind === "denied" ? "denied" : "error");
    setLocationError(result.message);
  }

  function selectService(service: NearbyService) {
    routeAbortRef.current?.abort();
    setSelectedService(service);
    setRoute(null);
    setRouteError(null);
    setLoadingRoute(false);
  }

  async function showRoute() {
    if (!location || !selectedService || loadingRoute) return;
    const controller = new AbortController();
    routeAbortRef.current?.abort();
    routeAbortRef.current = controller;
    setLoadingRoute(true);
    setRouteError(null);
    setRoute(null);
    try {
      setRoute(await fetchRoute(location, selectedService, controller.signal));
    } catch (error) {
      if (!controller.signal.aborted) setRouteError(error instanceof Error ? error.message : "The route could not be loaded.");
    } finally {
      if (!controller.signal.aborted) setLoadingRoute(false);
    }
  }

  return (
    <div className="screen-stack nearby-services-screen">
      <header className="page-heading">
        <div>
          <div className="eyebrow">OPENSTREETMAP DIRECTORY</div>
          <h1>Nearby emergency services</h1>
          <p>Find real nearby services. GPS is requested only when you choose to use your location.</p>
        </div>
        <button className="secondary-button nearby-back-button" onClick={() => onNavigate("Overview")} type="button">
          <ArrowLeft size={16} /> Return to SOS
        </button>
      </header>

      <section aria-label="Find nearby emergency services" className="surface-card nearby-search-card">
        <div className="nearby-category-row" aria-label="Service category" role="group">
          {categories.map((item) => (
            <button
              aria-pressed={category === item.id}
              className={`nearby-category-button${category === item.id ? " is-active" : ""}`}
              key={item.id}
              onClick={() => {
                setCategory(item.id);
                if (location) loadServices(item.id, location);
              }}
              type="button"
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="nearby-location-row">
          <button className="primary-button nearby-location-button" disabled={locationStatus === "requesting"} onClick={() => { void requestLocation(); }} type="button">
            <LocateFixed size={16} /> {locationStatus === "requesting" ? "Requesting location…" : location ? "Refresh my location" : "Use my location"}
          </button>
          <span>Location is kept in memory only for this screen and the current app session.</span>
        </div>
        {locationError && <p className="nearby-error" role="alert">{locationError}</p>}
        {!online && <p className="nearby-offline" role="status">You are offline. Nearby results, map tiles and route lookup need an internet connection.</p>}
      </section>

      <div className="nearby-content-grid">
        <section aria-label="Nearby map" className="surface-card nearby-map-card">
          <div className="nearby-section-heading">
            <div><span className="card-overline">REAL MAP DATA</span><h2>{categoryLabel}</h2></div>
            <span className="nearby-result-count">{services.length} {services.length === 1 ? "place" : "places"}</span>
          </div>
          <NearbyMap
            location={location}
            onSelect={selectService}
            route={route}
            selectedService={selectedService}
            services={services}
          />
          <p className="nearby-attribution">Map © OpenStreetMap contributors · Places from OpenStreetMap via Overpass API</p>
        </section>

        <section aria-label={`${categoryLabel} results`} className="surface-card nearby-results-card">
          <div className="nearby-section-heading">
            <div><span className="card-overline">WITHIN 5 KM</span><h2>Service results</h2></div>
          </div>
          {!location && (
            <div className="nearby-empty-state">
              <MapPin size={22} />
              <p>Choose “Use my location” to request GPS permission and search nearby.</p>
            </div>
          )}
          {location && loadingServices && <p aria-live="polite" className="nearby-result-state">Searching OpenStreetMap…</p>}
          {location && serviceError && <div className="nearby-result-state nearby-error" role="alert">{serviceError}</div>}
          {location && !loadingServices && !serviceError && services.length === 0 && (
            <p className="nearby-result-state">No mapped {categoryLabel.toLowerCase()} were found within 5 km. Try another category or refresh your location.</p>
          )}
          {services.length > 0 && (
            <ul className="nearby-service-list">
              {services.map((service) => (
                <li key={service.id}>
                  <button
                    aria-pressed={selectedService?.id === service.id}
                    className={`nearby-service-item${selectedService?.id === service.id ? " is-selected" : ""}`}
                    onClick={() => selectService(service)}
                    type="button"
                  >
                    <span className="nearby-service-marker" style={{ backgroundColor: serviceColors[service.category] }} />
                    <span className="nearby-service-copy"><strong>{service.name}</strong><span>{service.address ?? "Address not available in OpenStreetMap"}</span></span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {selectedService && (
            <div aria-label="Selected service details" className="nearby-selection" role="region">
              <span className="card-overline">SELECTED PLACE</span>
              <h3>{selectedService.name}</h3>
              <p>{selectedService.address ?? "Address not available in OpenStreetMap"}</p>
              <div className="nearby-selection-actions">
                <button className="secondary-button secondary-button--small" disabled={!location || loadingRoute} onClick={() => { void showRoute(); }} type="button">
                  <Navigation2 size={14} /> {loadingRoute ? "Getting route…" : "Get driving route"}
                </button>
                <a className="nearby-directions-link" href={mapsUrl(selectedService)} rel="noreferrer" target="_blank">Google Maps navigation</a>
              </div>
              {routeError && <p className="nearby-error" role="alert">{routeError}</p>}
              {route && <p aria-live="polite" className="nearby-route-summary">OSRM driving route · {formatRouteDistance(route.distanceMetres)} · {formatRouteDuration(route.durationSeconds)}</p>}
            </div>
          )}
          <p className="nearby-provider-note">Places and driving routes depend on public OpenStreetMap-based services. Coverage and availability vary.</p>
        </section>
      </div>
      <p className="nearby-privacy-note">Using GPS sends your coordinates to Overpass to find places. A route request sends your origin and selected destination coordinates to OSRM. See Settings for provider privacy details.</p>
    </div>
  );
}

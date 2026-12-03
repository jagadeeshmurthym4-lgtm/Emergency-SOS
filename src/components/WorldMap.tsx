import { useEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent } from "react";
import { LocateFixed, Minus, Plus } from "lucide-react";
import type { AlertLocation } from "../types";
import type { LiveLocationStatus } from "../services/geolocation";
import type { ResponderSimulation } from "../services/responderSimulation";

type WorldMapProps = {
  location: AlertLocation | null;
  status: LiveLocationStatus;
  statusMessage: string | null;
  simulation: ResponderSimulation | null;
};

type Point = { x: number; y: number };
type DragState = { x: number; y: number; center: Point };

const TILE_SIZE = 256;
const INITIAL_ZOOM = 2;
const MAX_LATITUDE = 85.05112878;

function project(latitude: number, longitude: number, zoom: number): Point {
  const scale = TILE_SIZE * 2 ** zoom;
  const boundedLatitude = Math.max(-MAX_LATITUDE, Math.min(MAX_LATITUDE, latitude));
  const radians = (boundedLatitude * Math.PI) / 180;
  return {
    x: ((longitude + 180) / 360) * scale,
    y: ((1 - Math.log(Math.tan(radians) + 1 / Math.cos(radians)) / Math.PI) / 2) * scale,
  };
}

export function WorldMap({ location, status, statusMessage, simulation }: WorldMapProps) {
  const mapRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const hasCenteredOnLocation = useRef(false);
  const [dimensions, setDimensions] = useState({ width: 900, height: 360 });
  const [zoom, setZoom] = useState(INITIAL_ZOOM);
  const [center, setCenter] = useState(() => project(0, 0, INITIAL_ZOOM));

  useEffect(() => {
    const element = mapRef.current;
    if (!element) return;
    const updateSize = () => {
      if (element.clientWidth > 0 && element.clientHeight > 0) {
        setDimensions({ width: element.clientWidth, height: element.clientHeight });
      }
    };
    updateSize();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(updateSize);
    observer?.observe(element);
    window.addEventListener("resize", updateSize);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", updateSize);
    };
  }, []);

  useEffect(() => {
    if (!location || hasCenteredOnLocation.current) return;
    const initialZoom = 14;
    setZoom(initialZoom);
    setCenter(project(location.latitude, location.longitude, initialZoom));
    hasCenteredOnLocation.current = true;
  }, [location]);

  const worldSize = TILE_SIZE * 2 ** zoom;
  const tiles = useMemo(() => {
    const left = center.x - dimensions.width / 2;
    const top = center.y - dimensions.height / 2;
    const minTileX = Math.floor(left / TILE_SIZE);
    const maxTileX = Math.floor((left + dimensions.width) / TILE_SIZE);
    const minTileY = Math.max(0, Math.floor(top / TILE_SIZE));
    const maxTileY = Math.min(2 ** zoom - 1, Math.floor((top + dimensions.height) / TILE_SIZE));
    const result: { key: string; url: string; left: number; top: number }[] = [];

    for (let tileY = minTileY; tileY <= maxTileY; tileY += 1) {
      for (let tileX = minTileX; tileX <= maxTileX; tileX += 1) {
        const wrappedX = ((tileX % 2 ** zoom) + 2 ** zoom) % 2 ** zoom;
        result.push({
          key: `${zoom}/${tileX}/${tileY}`,
          url: `https://tile.openstreetmap.org/${zoom}/${wrappedX}/${tileY}.png`,
          left: tileX * TILE_SIZE - left,
          top: tileY * TILE_SIZE - top,
        });
      }
    }
    return result;
  }, [center, dimensions.height, dimensions.width, zoom]);

  const marker = location ? project(location.latitude, location.longitude, zoom) : null;
  let markerX = marker ? marker.x - (center.x - dimensions.width / 2) : 0;
  if (marker && Math.abs(markerX - dimensions.width / 2) > worldSize / 2) {
    markerX += markerX < dimensions.width / 2 ? worldSize : -worldSize;
  }
  const markerY = marker ? marker.y - (center.y - dimensions.height / 2) : 0;
  const toScreenPoint = (point: AlertLocation) => {
    const projected = project(point.latitude, point.longitude, zoom);
    let x = projected.x - (center.x - dimensions.width / 2);
    if (Math.abs(x - dimensions.width / 2) > worldSize / 2) {
      x += x < dimensions.width / 2 ? worldSize : -worldSize;
    }
    return { x, y: projected.y - (center.y - dimensions.height / 2) };
  };
  const simulatedRoute = simulation?.route.map(toScreenPoint) ?? [];
  const simulatedPosition = simulation ? toScreenPoint(simulation.position) : null;

  function changeZoom(nextZoom: number) {
    const boundedZoom = Math.max(2, Math.min(18, nextZoom));
    if (boundedZoom === zoom) return;
    const factor = 2 ** (boundedZoom - zoom);
    setCenter({ x: center.x * factor, y: center.y * factor });
    setZoom(boundedZoom);
  }

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest("button")) return;
    dragRef.current = { x: event.clientX, y: event.clientY, center };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    setCenter({
      x: drag.center.x - (event.clientX - drag.x),
      y: Math.max(0, Math.min(worldSize, drag.center.y - (event.clientY - drag.y))),
    });
  }

  return (
    <section aria-label="Live location map" className="world-map-card">
      <div className="world-map-heading">
        <div>
          <span className="card-overline">LIVE GPS LOCATION</span>
          <h2>Explore the map</h2>
        </div>
        <div className={`map-location-status map-location-status--${status}`} role="status">
          <span />{status === "available" ? "Live location active" : status === "requesting" ? "Requesting GPS permission" : "GPS unavailable"}
        </div>
      </div>
      {statusMessage && status !== "available" && <p className="map-status-message">{statusMessage}</p>}
      <div
        aria-label="Interactive OpenStreetMap. Drag to pan and use plus or minus to zoom."
        className="world-map"
        onLostPointerCapture={() => { dragRef.current = null; }}
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={() => { dragRef.current = null; }}
        ref={mapRef}
        role="application"
      >
        {tiles.map((tile) => (
          <img
            alt=""
            className="world-map-tile"
            draggable={false}
            key={tile.key}
            src={tile.url}
            style={{ left: tile.left, top: tile.top }}
          />
        ))}
        {simulatedRoute.length > 1 && (
          <svg aria-hidden="true" className="world-map-route-layer" height={dimensions.height} width={dimensions.width}>
            <polyline
              className="world-map-simulated-route"
              points={simulatedRoute.map((point) => `${point.x},${point.y}`).join(" ")}
            />
          </svg>
        )}
        {location && marker && markerX >= -24 && markerX <= dimensions.width + 24 && markerY >= -24 && markerY <= dimensions.height + 24 && (
          <div
            aria-label={`${status === "available" ? "Your current GPS location" : "Last known GPS location"}, accuracy ${Math.round(location.accuracy)} metres`}
            className="world-map-marker"
            role="img"
            style={{ left: markerX, top: markerY }}
            title={`GPS accuracy ±${Math.round(location.accuracy)} m`}
          >
            <span />
          </div>
        )}
        {simulation && simulatedPosition && simulatedPosition.x >= -24 && simulatedPosition.x <= dimensions.width + 24 && simulatedPosition.y >= -24 && simulatedPosition.y <= dimensions.height + 24 && (
          <div
            aria-label={`Simulated responder location, ${simulation.stage}, demo only`}
            className="world-map-marker world-map-marker--responder"
            role="img"
            style={{ left: simulatedPosition.x, top: simulatedPosition.y }}
            title="Simulated responder · demo only"
          >
            <span />
          </div>
        )}
        <div className="world-map-controls">
          <button aria-label="Zoom in" disabled={zoom >= 18} onClick={() => changeZoom(zoom + 1)} type="button"><Plus size={18} /></button>
          <button aria-label="Zoom out" disabled={zoom <= 2} onClick={() => changeZoom(zoom - 1)} type="button"><Minus size={18} /></button>
          <button aria-label="Center map on my location" disabled={!location} onClick={() => {
            if (location) setCenter(project(location.latitude, location.longitude, zoom));
          }} type="button"><LocateFixed size={17} /></button>
        </div>
        <div className="world-map-attribution">© OpenStreetMap contributors</div>
      </div>
      <div className="world-map-caption">
        {location
          ? <>{status === "available" ? "Live location" : "Last known location"} · accuracy ±{Math.round(location.accuracy)} m · updated {new Intl.DateTimeFormat(undefined, { timeStyle: "medium" }).format(new Date(location.capturedAt))}</>
          : "Allow location access to show your real position. No sample marker is displayed."}
      </div>
    </section>
  );
}

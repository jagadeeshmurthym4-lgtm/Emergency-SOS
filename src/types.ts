export type Screen =
  | "Overview"
  | "Trusted contacts"
  | "Alert history"
  | "Emergency actions"
  | "Settings";

export type Contact = {
  id: string;
  name: string;
  relationship: string;
  phone: string;
  isEmergencyContact: boolean;
  selectedForAlerts: boolean;
  isSample: boolean;
};

export type AlertRecord = {
  id: string;
  activatedAt: string;
  status: "ACTIVE" | "CANCELLED" | "RESOLVED";
  location: AlertLocation | null;
  locationState: LocationState;
  locationError: string | null;
  events: AlertEvent[];
};

export type LocationState =
  | "idle"
  | "captured"
  | "denied"
  | "error"
  | "unsupported";

export type AlertLocation = {
  latitude: number;
  longitude: number;
  accuracy: number;
  capturedAt: string;
  mapsUrl: string;
};

export type AlertEventType =
  | "sos_initiated"
  | "location_permission_requested"
  | "location_captured"
  | "location_unavailable"
  | "alert_cancelled"
  | "alert_resolved";

export type AlertEvent = {
  id: string;
  type: AlertEventType;
  timestamp: string;
  message: string;
};

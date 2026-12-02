import type { IncomingMessage, ServerResponse } from "node:http";
import {
  authenticateOwner,
  createServiceClient,
  isIndiaRequest,
  readPublicSosConfig,
  respondError,
  type PublicSosRequest,
  type PublicSosResponse,
} from "../_lib/public-sos";

type Request = PublicSosRequest & { method?: string };
type Response = PublicSosResponse & { setHeader(name: string, value: string): void };

export default async function handler(request: Request, response: Response): Promise<void> {
  if (request.method !== "GET") {
    response.setHeader("Allow", "GET");
    respondError(response, 405, "Method not allowed.");
    return;
  }

  const config = readPublicSosConfig();
  if (!config) {
    respondError(response, 503, "Emergency alert history is unavailable.");
    return;
  }
  if (!isIndiaRequest(request)) {
    respondError(response, 403, "Public SOS history is available only in India.");
    return;
  }

  const owner = await authenticateOwner(request, config);
  if (!owner.ok) {
    respondError(
      response,
      owner.status,
      owner.status === 401 ? "Authentication is required." : "Emergency alert history is unavailable.",
    );
    return;
  }

  try {
    const supabase = createServiceClient(config);
    const { data, error } = await supabase
      .from("emergency_sos_alerts")
      .select("local_alert_id,created_at,include_location,emergency_sos_messages(recipient_name,recipient_phone_last4,status,updated_at)")
      .eq("owner_id", owner.userId)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error || !data) {
      respondError(response, 503, "Emergency alert history is temporarily unavailable.");
      return;
    }

    response.status(200).json({
      alerts: data.map((alert) => ({
        alertId: alert.local_alert_id,
        createdAt: alert.created_at,
        includedLocation: alert.include_location,
        messages: alert.emergency_sos_messages.map((message) => ({
          name: message.recipient_name,
          phone: `•••• ${message.recipient_phone_last4}`,
          status: message.status,
          updatedAt: message.updated_at,
        })),
      })),
    });
  } catch {
    respondError(response, 503, "Emergency alert history is temporarily unavailable.");
  }
}

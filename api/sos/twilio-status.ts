import type { IncomingMessage, ServerResponse } from "node:http";
import twilio from "twilio";
import {
  createServiceClient,
  isValidUuid,
  readPublicSosSmsConfig,
  respondError,
  safeStringParams,
  type PublicSosRequest,
  type PublicSosResponse,
} from "../_lib/public-sos";

type Request = PublicSosRequest & { method?: string };
type Response = PublicSosResponse & { end(): void; setHeader(name: string, value: string): void };

function getCallbackMessageId(request: Request, appUrl: string): string | null {
  try {
    const url = new URL(request.url ?? "", appUrl);
    const ids = url.searchParams.getAll("messageId");
    return ids.length === 1 && isValidUuid(ids[0]) ? ids[0] : null;
  } catch {
    return null;
  }
}

export default async function handler(request: Request, response: Response): Promise<void> {
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");
    respondError(response, 405, "Method not allowed.");
    return;
  }

  const config = readPublicSosSmsConfig();
  if (!config) {
    respondError(response, 503, "Delivery status updates are unavailable.");
    return;
  }
  const messageId = getCallbackMessageId(request, config.appUrl);
  const signature = request.headers["x-twilio-signature"];
  const params = safeStringParams(request.body);
  if (!messageId || typeof signature !== "string" || !params) {
    respondError(response, 400, "Invalid status callback.");
    return;
  }

  const callbackUrl = `${config.appUrl}/api/sos/twilio-status?messageId=${encodeURIComponent(messageId)}`;
  if (!twilio.validateRequest(config.authToken, signature, callbackUrl, params)) {
    respondError(response, 403, "Invalid status callback signature.");
    return;
  }

  const sid = params.MessageSid;
  const providerStatus = params.MessageStatus;
  if (
    !sid ||
    !/^SM[0-9a-fA-F]{32}$/.test(sid) ||
    !providerStatus ||
    !["queued", "accepted", "sending", "sent", "delivered", "failed", "undelivered", "canceled"].includes(providerStatus)
  ) {
    respondError(response, 400, "Invalid status callback.");
    return;
  }

  const status = providerStatus === "delivered"
    ? "delivered"
    : ["failed", "undelivered", "canceled"].includes(providerStatus)
      ? "failed"
      : "accepted";
  const errorCode = params.ErrorCode && /^[0-9]{1,6}$/.test(params.ErrorCode)
    ? params.ErrorCode
    : null;

  try {
    const supabase = createServiceClient(config);
    const { data, error } = await supabase.rpc("update_emergency_sos_message", {
      p_message_id: messageId,
      p_twilio_sid: sid,
      p_status: status,
      p_error_code: errorCode,
      p_source: "callback",
    });
    if (error) {
      respondError(response, 503, "Delivery status could not be recorded.");
      return;
    }
    if (typeof data !== "string" || !["sending", "accepted", "delivered", "failed", "uncertain"].includes(data)) {
      respondError(response, 404, "Message not found.");
      return;
    }
    response.status(204).end();
  } catch {
    respondError(response, 503, "Delivery status could not be recorded.");
  }
}

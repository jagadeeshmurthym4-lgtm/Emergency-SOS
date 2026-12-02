import type { IncomingMessage, ServerResponse } from "node:http";
import twilio from "twilio";
import {
  createServiceClient,
  hashIdentifier,
  isValidE164,
  readPublicSosSmsConfig,
  respondError,
  safeStringParams,
  type PublicSosRequest,
  type PublicSosResponse,
} from "../_lib/public-sos";

type Request = PublicSosRequest & { method?: string };
type Response = PublicSosResponse & { end(body?: string): void; setHeader(name: string, value: string): void };

const optOutWords = new Set(["STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT"]);

export default async function handler(request: Request, response: Response): Promise<void> {
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");
    respondError(response, 405, "Method not allowed.");
    return;
  }

  const config = readPublicSosSmsConfig();
  if (!config) {
    respondError(response, 503, "Opt-out processing is unavailable.");
    return;
  }
  const signature = request.headers["x-twilio-signature"];
  const params = safeStringParams(request.body);
  if (typeof signature !== "string" || !params) {
    respondError(response, 400, "Invalid inbound message.");
    return;
  }

  const callbackUrl = `${config.appUrl}/api/sos/twilio-inbound`;
  if (!twilio.validateRequest(config.authToken, signature, callbackUrl, params)) {
    respondError(response, 403, "Invalid inbound message signature.");
    return;
  }
  if (!isValidE164(params.From)) {
    respondError(response, 400, "Invalid inbound sender.");
    return;
  }

  const stopWord = (params.Body ?? "").trim().toUpperCase();
  const isOptOut = optOutWords.has(stopWord) || params.OptOutType?.toUpperCase() === "STOP";
  if (isOptOut) {
    try {
      const supabase = createServiceClient(config);
      const { error } = await supabase.rpc("revoke_emergency_sos_recipients_by_phone_hash", {
        p_phone_hash: hashIdentifier(params.From, config.hashSecret),
      });
      if (error) {
        respondError(response, 503, "Opt-out could not be recorded.");
        return;
      }
    } catch {
      respondError(response, 503, "Opt-out could not be recorded.");
      return;
    }
  }

  response.setHeader("Content-Type", "text/xml; charset=utf-8");
  response.status(200).end("<Response/>");
}

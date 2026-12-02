import type { IncomingMessage, ServerResponse } from "node:http";
import {
  allowRate,
  authenticateOwner,
  createRedis,
  createServiceClient,
  getClientAddress,
  getRequestBody,
  hashIdentifier,
  isIndiaRequest,
  isJsonRequest,
  isRecordValue,
  isSameOrigin,
  PUBLIC_SOS_ATTESTATION_VERSION,
  readPublicSosConfig,
  respondError,
  verifyTurnstile,
  type PublicSosRequest,
  type PublicSosResponse,
} from "../_lib/public-sos";

type Request = PublicSosRequest & { method?: string };
type Response = PublicSosResponse & { setHeader(name: string, value: string): void };

export default async function handler(request: Request, response: Response): Promise<void> {
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");
    respondError(response, 405, "Method not allowed.");
    return;
  }

  const config = readPublicSosConfig();
  if (!config) {
    respondError(response, 503, "Sender attestation is unavailable.");
    return;
  }
  if (!isSameOrigin(request, config)) {
    respondError(response, 403, "Request origin is not allowed.");
    return;
  }
  if (!isIndiaRequest(request)) {
    respondError(response, 403, "Public SOS registration is available only in India.");
    return;
  }
  if (!isJsonRequest(request) || !isRecordValue(getRequestBody(request))) {
    respondError(response, 400, "Invalid request body.");
    return;
  }

  const body = getRequestBody(request) as Record<string, unknown>;
  if (
    Object.keys(body).some((key) => !["confirmed", "version", "captchaToken"].includes(key)) ||
    body.confirmed !== true ||
    body.version !== PUBLIC_SOS_ATTESTATION_VERSION ||
    typeof body.captchaToken !== "string"
  ) {
    respondError(response, 400, "Confirm the current sender attestation to continue.");
    return;
  }

  const owner = await authenticateOwner(request, config);
  if (!owner.ok) {
    respondError(
      response,
      owner.status,
      owner.status === 401
        ? "An anonymous public session is required."
        : owner.status === 403
          ? "Only an anonymous public session can record this attestation."
          : "Sender attestation is unavailable.",
    );
    return;
  }
  if (!await verifyTurnstile(config, body.captchaToken, "sender_attestation", request)) {
    respondError(response, 403, "Please complete the security check and try again.");
    return;
  }

  try {
    const redis = createRedis(config);
    if (!await allowRate(
      redis,
      config,
      "sender-attestation-ip",
      getClientAddress(request) || "unknown",
      3,
      60 * 60,
    )) {
      respondError(response, 429, "The sender attestation limit has been reached.");
      return;
    }

    const userAgent = request.headers["user-agent"];
    const supabase = createServiceClient(config);
    const { data, error } = await supabase.rpc("record_emergency_sos_sender_attestation", {
      p_owner_id: owner.userId,
      p_attestation_version: PUBLIC_SOS_ATTESTATION_VERSION,
      p_request_ip_hash: hashIdentifier(getClientAddress(request) || "unknown", config.hashSecret),
      p_user_agent_hash: hashIdentifier(
        typeof userAgent === "string" ? userAgent.slice(0, 512) : "unknown",
        config.hashSecret,
      ),
    });
    if (error || data !== true) {
      respondError(response, 503, "Sender attestation could not be recorded.");
      return;
    }
    response.status(200).json({
      attested: true,
      attestationVersion: PUBLIC_SOS_ATTESTATION_VERSION,
    });
  } catch {
    respondError(response, 503, "Sender attestation could not be recorded.");
  }
}

import type { IncomingMessage, ServerResponse } from "node:http";
import {
  allowRate,
  authenticateOwner,
  createRedis,
  createServiceClient,
  encryptPhone,
  getClientAddress,
  getRequestBody,
  isIndiaRequest,
  isJsonRequest,
  isRecordValue,
  isSameOrigin,
  isIndianMobileE164,
  maskPhone,
  PUBLIC_SOS_ATTESTATION_VERSION,
  readPublicSosConfig,
  respondError,
  verifyTurnstile,
  type PublicSosRequest,
  type PublicSosResponse,
} from "../_lib/public-sos";

type Request = PublicSosRequest & { method?: string };
type Response = PublicSosResponse & { setHeader(name: string, value: string): void };

function isAllowedBody(body: Record<string, unknown>, allowedKeys: string[]): boolean {
  return Object.keys(body).every((key) => allowedKeys.includes(key));
}

function validDisplayName(value: unknown): value is string {
  return typeof value === "string" &&
    value.trim().length >= 1 &&
    value.trim().length <= 80 &&
    !/[\u0000-\u001f\u007f-\u009f]/.test(value);
}

export default async function handler(request: Request, response: Response): Promise<void> {
  const config = readPublicSosConfig();
  if (!config) {
    respondError(response, 503, "Emergency contact management is unavailable.");
    return;
  }

  if (request.method !== "GET" && request.method !== "POST" && request.method !== "DELETE") {
    response.setHeader("Allow", "GET, POST, DELETE");
    respondError(response, 405, "Method not allowed.");
    return;
  }

  if (!isIndiaRequest(request)) {
    respondError(response, 403, "Public SOS contact registration is available only in India.");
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
          ? "Only an anonymous public session can manage these contacts."
          : "Emergency contact management is unavailable.",
    );
    return;
  }

  const supabase = createServiceClient(config);
  if (request.method === "GET") {
    try {
      const [contactResult, attestationResult] = await Promise.all([
        supabase
          .from("emergency_sos_recipients")
          .select("id,display_name,phone_last4,status,created_at")
          .eq("owner_id", owner.userId)
          .eq("status", "active")
          .order("created_at", { ascending: true })
          .limit(5),
        supabase
          .from("emergency_sos_sender_attestations")
          .select("attestation_version")
          .eq("owner_id", owner.userId)
          .eq("attestation_version", PUBLIC_SOS_ATTESTATION_VERSION)
          .limit(1),
      ]);
      if (contactResult.error || !contactResult.data || attestationResult.error || !attestationResult.data) {
        respondError(response, 503, "Emergency contacts are temporarily unavailable.");
        return;
      }

      response.status(200).json({
        attested: attestationResult.data.length === 1,
        attestationVersion: PUBLIC_SOS_ATTESTATION_VERSION,
        recipients: contactResult.data.map((recipient) => ({
          id: recipient.id,
          name: recipient.display_name,
          phone: `•••• ${recipient.phone_last4}`,
          status: recipient.status,
          createdAt: recipient.created_at,
        })),
      });
    } catch {
      respondError(response, 503, "Emergency contacts are temporarily unavailable.");
    }
    return;
  }

  if (!isSameOrigin(request, config)) {
    respondError(response, 403, "Request origin is not allowed.");
    return;
  }
  if (!isJsonRequest(request) || !isRecordValue(getRequestBody(request))) {
    respondError(response, 400, "Invalid request body.");
    return;
  }

  const body = getRequestBody(request) as Record<string, unknown>;
  const action = request.method === "POST" ? "contact_add" : "contact_manage";
  const allowedKeys = request.method === "POST"
    ? ["name", "phone", "captchaToken"]
    : ["id", "captchaToken"];
  if (!isAllowedBody(body, allowedKeys) || typeof body.captchaToken !== "string") {
    respondError(response, 400, "Invalid request body.");
    return;
  }

  if (request.method === "POST") {
    if (!validDisplayName(body.name) || !isIndianMobileE164(body.phone)) {
      respondError(response, 400, "Enter a contact name and an Indian mobile number in +91 E.164 format.");
      return;
    }
    if (!await verifyTurnstile(config, body.captchaToken, action, request)) {
      respondError(response, 403, "Please complete the security check and try again.");
      return;
    }

    try {
      const attestationResult = await supabase
        .from("emergency_sos_sender_attestations")
        .select("owner_id")
        .eq("owner_id", owner.userId)
        .eq("attestation_version", PUBLIC_SOS_ATTESTATION_VERSION)
        .limit(1);
      if (attestationResult.error) {
        respondError(response, 503, "Sender attestation could not be checked.");
        return;
      }
      if (!attestationResult.data?.length) {
        respondError(response, 409, "Complete the one-time sender attestation before adding contacts.");
        return;
      }

      const redis = createRedis(config);
      const address = getClientAddress(request) || "unknown";
      const encryptedPhone = encryptPhone(body.phone, owner.userId, config.hashSecret);
      const withinIpLimit = await allowRate(redis, config, "contact-ip", address, 3, 60 * 60);
      const withinPhoneLimit = await allowRate(
        redis,
        config,
        "contact-phone",
        encryptedPhone.phone_hash,
        2,
        24 * 60 * 60,
      );
      if (!withinIpLimit || !withinPhoneLimit) {
        respondError(response, 429, "The contact management limit has been reached.");
        return;
      }

      const { data: recipientId, error } = await supabase.rpc("create_emergency_sos_recipient", {
        p_owner_id: owner.userId,
        p_attestation_version: PUBLIC_SOS_ATTESTATION_VERSION,
        p_display_name: body.name.trim(),
        p_phone_ciphertext: encryptedPhone.phone_ciphertext,
        p_phone_iv: encryptedPhone.phone_iv,
        p_phone_tag: encryptedPhone.phone_tag,
        p_phone_hash: encryptedPhone.phone_hash,
        p_phone_last4: encryptedPhone.phone_last4,
      });
      if (error || typeof recipientId !== "string") {
        const code = isRecordValue(error) ? error.code : undefined;
        if (code === "P0001") {
          respondError(response, 409, "Up to five active emergency contacts are allowed.");
        } else if (code === "23505") {
          respondError(response, 409, "This number is already on your active contact list.");
        } else {
          respondError(response, 503, "Emergency contact management is temporarily unavailable.");
        }
        return;
      }

      response.status(201).json({
        recipient: {
          id: recipientId,
          name: body.name.trim(),
          phone: maskPhone(body.phone),
          status: "active",
        },
        message: "Contact saved. No SMS was sent during setup.",
      });
      return;
    } catch {
      respondError(response, 503, "Emergency contact management is temporarily unavailable.");
      return;
    }
  }

  if (typeof body.id !== "string" || !/^[0-9a-f-]{36}$/i.test(body.id)) {
    respondError(response, 400, "Invalid contact identifier.");
    return;
  }
  if (!await verifyTurnstile(config, body.captchaToken, action, request)) {
    respondError(response, 403, "Please complete the security check and try again.");
    return;
  }

  try {
    const redis = createRedis(config);
    if (!await allowRate(redis, config, "contact-manage-ip", getClientAddress(request) || "unknown", 12, 60 * 60)) {
      respondError(response, 429, "The contact management limit has been reached.");
      return;
    }
    const { data, error } = await supabase.rpc("revoke_emergency_sos_recipient", {
      p_owner_id: owner.userId,
      p_recipient_id: body.id,
    });
    if (error) {
      respondError(response, 503, "The contact could not be removed.");
      return;
    }
    if (data !== true) {
      respondError(response, 404, "Contact not found.");
      return;
    }
    response.status(200).json({ removed: true });
  } catch {
    respondError(response, 503, "The contact could not be removed.");
  }
}

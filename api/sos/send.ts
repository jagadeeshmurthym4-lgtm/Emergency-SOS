import type { IncomingMessage, ServerResponse } from "node:http";
import twilio from "twilio";
import {
  allowRate,
  authenticateOwner,
  createRedis,
  createServiceClient,
  decryptPhone,
  getClientAddress,
  getRequestBody,
  isIndiaRequest,
  isIndianMobileE164,
  isJsonRequest,
  isPublicSosSmsEnabled,
  isRecordValue,
  isSameOrigin,
  PUBLIC_SOS_ATTESTATION_VERSION,
  readPublicSosSmsConfig,
  respondError,
  verifyTurnstile,
  type PublicSosRequest,
  type PublicSosResponse,
} from "../_lib/public-sos";

type Request = PublicSosRequest & { method?: string };
type Response = PublicSosResponse & { setHeader(name: string, value: string): void };

const alertIdPattern = /^sos-[A-Za-z0-9][A-Za-z0-9-]{5,119}$/;
const acceptedTwilioStatuses = new Set(["queued", "accepted", "sending", "sent"]);
const failedTwilioStatuses = new Set(["failed", "undelivered", "canceled"]);

type MessageStatus = "sending" | "accepted" | "delivered" | "failed" | "uncertain";

type LocationInput = {
  latitude: number;
  longitude: number;
  accuracy: number;
};

type ClaimedMessage = {
  message_id: string;
  recipient_id: string;
  recipient_name: string;
  phone_ciphertext: string | null;
  phone_iv: string | null;
  phone_tag: string | null;
  phone_hash: string | null;
  phone_last4: string | null;
  message_status: MessageStatus;
  is_new: boolean;
};

function isValidLocation(value: unknown): value is LocationInput {
  if (!isRecordValue(value) || Object.keys(value).some((key) => !["latitude", "longitude", "accuracy"].includes(key))) {
    return false;
  }
  return typeof value.latitude === "number" &&
    Number.isFinite(value.latitude) &&
    value.latitude >= -90 &&
    value.latitude <= 90 &&
    typeof value.longitude === "number" &&
    Number.isFinite(value.longitude) &&
    value.longitude >= -180 &&
    value.longitude <= 180 &&
    typeof value.accuracy === "number" &&
    Number.isFinite(value.accuracy) &&
    value.accuracy >= 0 &&
    value.accuracy <= 100000;
}

function safeProviderErrorCode(error: unknown): string | null {
  if (!isRecordValue(error)) return null;
  const code = error.code;
  return typeof code === "number" && Number.isSafeInteger(code) && code >= 0 && code <= 999999
    ? String(code)
    : null;
}

function isMessageStatus(status: unknown): status is MessageStatus {
  return typeof status === "string" &&
    ["sending", "accepted", "delivered", "failed", "uncertain"].includes(status);
}

function isClaimedMessages(value: unknown): value is ClaimedMessage[] {
  return Array.isArray(value) && value.every((message: unknown) =>
    isRecordValue(message) &&
    typeof message.message_id === "string" &&
    typeof message.recipient_id === "string" &&
    typeof message.recipient_name === "string" &&
    (message.phone_ciphertext === null || typeof message.phone_ciphertext === "string") &&
    (message.phone_iv === null || typeof message.phone_iv === "string") &&
    (message.phone_tag === null || typeof message.phone_tag === "string") &&
    (message.phone_hash === null || typeof message.phone_hash === "string") &&
    (message.phone_last4 === null || typeof message.phone_last4 === "string") &&
    isMessageStatus(message.message_status) &&
    typeof message.is_new === "boolean");
}

function classifyTwilioResponse(message: { sid?: unknown; status?: unknown }): {
  status: "accepted" | "delivered" | "failed" | "uncertain";
  sid: string | null;
} {
  const sid = typeof message.sid === "string" && /^SM[0-9a-fA-F]{32}$/.test(message.sid)
    ? message.sid
    : null;
  if (!sid || typeof message.status !== "string") return { status: "uncertain", sid };
  if (message.status === "delivered") return { status: "delivered", sid };
  if (failedTwilioStatuses.has(message.status)) return { status: "failed", sid };
  if (acceptedTwilioStatuses.has(message.status)) return { status: "accepted", sid };
  return { status: "uncertain", sid };
}

function classifyTwilioError(error: unknown): "failed" | "uncertain" {
  if (!isRecordValue(error)) return "uncertain";
  const status = typeof error.status === "number" ? error.status : error.statusCode;
  return typeof status === "number" && Number.isInteger(status) &&
    status >= 400 && status < 500 && status !== 408
    ? "failed"
    : "uncertain";
}

function summarizeAlert(
  messages: Array<{ status: MessageStatus }>,
  isExisting: boolean,
): { status: "accepted" | "failed" | "uncertain"; message: string } {
  const prefix = isExisting ? "The original alert was not resent. " : "";
  const hasUnknown = messages.some((item) => item.status === "sending" || item.status === "uncertain");
  if (hasUnknown) {
    return {
      status: "uncertain",
      message: `${prefix}One or more provider outcomes remain unconfirmed; the alert will not be automatically resent.`,
    };
  }

  const acceptedCount = messages.filter((item) => item.status === "accepted").length;
  const deliveredCount = messages.filter((item) => item.status === "delivered").length;
  const failedCount = messages.filter((item) => item.status === "failed").length;
  if (acceptedCount > 0) {
    return {
      status: "accepted",
      message: `${prefix}Twilio accepted ${acceptedCount} message(s); ${deliveredCount} report delivered and ${failedCount} failed. Accepted is not delivery confirmation.`,
    };
  }
  if (deliveredCount > 0) {
    return {
      status: "accepted",
      message: `${prefix}Twilio reports ${deliveredCount} message(s) delivered and ${failedCount} failed.`,
    };
  }
  return {
    status: "failed",
    message: `${prefix}No messages are queued or reported delivered; failed may mean rejection or a later delivery failure.`,
  };
}

async function markUnsentClaimsFailed(
  supabase: ReturnType<typeof createServiceClient>,
  value: unknown,
): Promise<boolean> {
  if (!Array.isArray(value)) return false;
  const unsentClaims = value.filter((message: unknown) =>
    isRecordValue(message) &&
    message.is_new === true &&
    typeof message.message_id === "string");

  let allUpdated = true;
  for (const claim of unsentClaims) {
    try {
      const { data, error } = await supabase.rpc("update_emergency_sos_message", {
        p_message_id: claim.message_id,
        p_twilio_sid: null,
        p_status: "failed",
        p_error_code: null,
        p_source: "api",
      });
      if (error || data !== "failed") allUpdated = false;
    } catch {
      allUpdated = false;
    }
  }
  return unsentClaims.length > 0 && allUpdated;
}

export default async function handler(request: Request, response: Response): Promise<void> {
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");
    respondError(response, 405, "Method not allowed.");
    return;
  }

  const config = readPublicSosSmsConfig();
  if (!config || !isPublicSosSmsEnabled()) {
    respondError(response, 503, "Public emergency messaging is unavailable.");
    return;
  }
  if (!isSameOrigin(request, config)) {
    respondError(response, 403, "Request origin is not allowed.");
    return;
  }
  if (!isIndiaRequest(request)) {
    respondError(response, 403, "Public SOS messaging is available only in India.");
    return;
  }
  if (!isJsonRequest(request) || !isRecordValue(getRequestBody(request))) {
    respondError(response, 400, "Invalid request body.");
    return;
  }

  const body = getRequestBody(request) as Record<string, unknown>;
  if (
    Object.keys(body).some((key) => !["alertId", "includeLocation", "location", "confirmed", "captchaToken"].includes(key)) ||
    typeof body.alertId !== "string" ||
    !alertIdPattern.test(body.alertId) ||
    body.confirmed !== true ||
    typeof body.includeLocation !== "boolean" ||
    typeof body.captchaToken !== "string" ||
    (body.includeLocation
      ? !isValidLocation(body.location)
      : body.location !== null)
  ) {
    respondError(response, 400, "Invalid emergency alert request.");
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
          ? "Only an anonymous public session can send public alerts."
          : "Emergency messaging is unavailable.",
    );
    return;
  }
  if (!await verifyTurnstile(config, body.captchaToken, "sos_send", request)) {
    respondError(response, 403, "Please complete the security check and try again.");
    return;
  }

  try {
    const redis = createRedis(config);
    const supabase = createServiceClient(config);
    const { data: attestations, error: attestationError } = await supabase
      .from("emergency_sos_sender_attestations")
      .select("owner_id")
      .eq("owner_id", owner.userId)
      .eq("attestation_version", PUBLIC_SOS_ATTESTATION_VERSION)
      .limit(1);
    if (attestationError || !attestations) {
      respondError(response, 503, "Sender attestation could not be checked.");
      return;
    }
    if (attestations.length === 0) {
      respondError(response, 409, "Complete the one-time sender attestation before sending an alert.");
      return;
    }

    const { data: recipients, error: recipientsError } = await supabase
      .from("emergency_sos_recipients")
      .select("id,display_name,phone_ciphertext,phone_iv,phone_tag,phone_hash,phone_last4")
      .eq("owner_id", owner.userId)
      .eq("status", "active")
      .order("created_at", { ascending: true })
      .limit(5);
    if (recipientsError || !recipients) {
      respondError(response, 503, "Emergency contacts are unavailable.");
      return;
    }

    const activeRecipients = recipients.map((recipient) => ({
      ...recipient,
      phone: decryptPhone(recipient, owner.userId, config.hashSecret),
    }));
    if (activeRecipients.some((recipient) => !isIndianMobileE164(recipient.phone))) {
      respondError(response, 409, "Remove and re-add contacts using Indian mobile numbers in +91 E.164 format.");
      return;
    }

    const withinGlobalLimit = await allowRate(
      redis,
      config,
      "send-global-24h",
      "all-public-sos-sends",
      50,
      24 * 60 * 60,
    );
    if (!withinGlobalLimit) {
      respondError(response, 429, "The emergency messaging limit has been reached.");
      return;
    }

    const withinOwnerLimit = await allowRate(
      redis,
      config,
      "send-owner-24h",
      owner.userId,
      5,
      24 * 60 * 60,
    );
    if (!withinOwnerLimit) {
      respondError(response, 429, "The emergency messaging limit has been reached.");
      return;
    }

    const withinIpLimit = await allowRate(
      redis,
      config,
      "send-ip",
      getClientAddress(request) || "unknown",
      3,
      60 * 60,
    );
    if (!withinIpLimit) {
      respondError(response, 429, "The emergency messaging limit has been reached.");
      return;
    }

    for (const recipient of activeRecipients) {
      if (!await allowRate(
        redis,
        config,
        "send-recipient",
        recipient.phone_hash,
        3,
        60 * 60,
      )) {
        respondError(response, 429, "An emergency contact message limit has been reached.");
        return;
      }
    }

    const client = twilio(config.accountSid, config.authToken);
    const location = body.includeLocation ? body.location as LocationInput : null;
    const { data: claimData, error: claimError } = await supabase.rpc("claim_emergency_sos_alert", {
      p_owner_id: owner.userId,
      p_attestation_version: PUBLIC_SOS_ATTESTATION_VERSION,
      p_local_alert_id: body.alertId,
      p_recipient_ids: recipients.map((recipient) => recipient.id),
      p_include_location: body.includeLocation,
      p_latitude: location?.latitude ?? null,
      p_longitude: location?.longitude ?? null,
      p_accuracy: location?.accuracy ?? null,
    });
    if (claimError) {
      const code = isRecordValue(claimError) ? claimError.code : undefined;
      if (code === "23505") {
        respondError(response, 409, "This alert is already being processed. Check its status before trying again.");
      } else if (code === "P0001") {
        respondError(response, 409, recipients.length === 0
          ? "Add at least one active emergency contact first."
          : "Active contacts changed; review your contact list and try again.");
      } else {
        respondError(response, 503, "Emergency messaging is temporarily unavailable.");
      }
      return;
    }
    if (!isClaimedMessages(claimData) || claimData.length < 1 || claimData.length > 5) {
      const statusFinalized = await markUnsentClaimsFailed(supabase, claimData);
      respondError(
        response,
        503,
        statusFinalized
          ? "The alert could not be prepared and was not sent."
          : "The alert was not sent, but its stored status could not be finalized; check the status before retrying.",
      );
      return;
    }

    const claimedMessages = claimData;
    const isNewClaim = claimedMessages[0].is_new === true;
    if (claimedMessages.some((message) => message.is_new !== isNewClaim)) {
      const statusFinalized = await markUnsentClaimsFailed(supabase, claimedMessages);
      respondError(
        response,
        503,
        statusFinalized
          ? "The alert could not be prepared and was not sent."
          : "The alert was not sent, but its stored status could not be finalized; check the status before retrying.",
      );
      return;
    }

    const messageResults: Array<{
      name: string;
      phone: string;
      status: MessageStatus;
      delivery: "queued" | "delivered" | "failed" | "uncertain";
      trackingAvailable: boolean;
    }> = [];

    if (!isNewClaim) {
      for (const existing of claimedMessages) {
        const status = isMessageStatus(existing.message_status) ? existing.message_status : "uncertain";
        messageResults.push({
          name: existing.recipient_name,
          phone: `•••• ${existing.phone_last4 ?? "----"}`,
          status,
          delivery: status === "accepted" ? "queued"
            : status === "delivered" ? "delivered"
              : status === "failed" ? "failed" : "uncertain",
          trackingAvailable: true,
        });
      }

      const summary = summarizeAlert(messageResults, true);
      response.status(200).json({
        alertId: body.alertId,
        ...summary,
        messages: messageResults,
      });
      return;
    }

    if (claimedMessages.length !== recipients.length || recipients.length === 0) {
      const statusFinalized = await markUnsentClaimsFailed(supabase, claimedMessages);
      respondError(
        response,
        503,
        statusFinalized
          ? "The alert could not be prepared and was not sent."
          : "The alert was not sent, but its stored status could not be finalized; check the status before retrying.",
      );
      return;
    }

    for (const claimed of claimedMessages) {
      let outcome: "accepted" | "delivered" | "failed" | "uncertain" = "uncertain";
      let twilioSid: string | null = null;
      let errorCode: string | null = null;
      const recipient = activeRecipients.find((item) => item.id === claimed.recipient_id);
      if (!recipient) {
        outcome = "failed";
      } else try {
        const bodyParts = [
          "Emergency SOS alert: the sender may need urgent help.",
          ...(body.includeLocation && location
            ? [
                `Location: ${location.latitude.toFixed(5)}, ${location.longitude.toFixed(5)}.`,
                `Map: https://maps.google.com/?q=${location.latitude},${location.longitude}`,
              ]
            : []),
        ];
        const message = await client.messages.create({
          from: config.fromNumber,
          to: recipient.phone,
          body: bodyParts.join(" "),
          statusCallback: `${config.appUrl}/api/sos/twilio-status?messageId=${claimed.message_id}`,
        });
        ({ status: outcome, sid: twilioSid } = classifyTwilioResponse(message));
        if (outcome === "failed") errorCode = safeProviderErrorCode(message);
      } catch (error) {
        outcome = classifyTwilioError(error);
        errorCode = safeProviderErrorCode(error);
      }

      const { data: trackedStatus, error: trackingError } = await supabase.rpc("update_emergency_sos_message", {
        p_message_id: claimed.message_id,
        p_twilio_sid: twilioSid,
        p_status: outcome,
        p_error_code: errorCode,
        p_source: "api",
      });
      const trackingAvailable = !trackingError && isMessageStatus(trackedStatus);
      const status = trackingAvailable
        ? trackedStatus
        : outcome === "failed" ? "failed" : "uncertain";

      messageResults.push({
        name: claimed.recipient_name,
        phone: `•••• ${claimed.phone_last4 ?? "----"}`,
        status,
        delivery: status === "accepted" ? "queued"
          : status === "delivered" ? "delivered"
            : status === "failed" ? "failed" : "uncertain",
        trackingAvailable,
      });
    }

    const summary = summarizeAlert(messageResults, false);
    response.status(202).json({
      alertId: body.alertId,
      ...summary,
      messages: messageResults,
    });
  } catch {
    respondError(response, 503, "Emergency messaging is temporarily unavailable.");
  }
}

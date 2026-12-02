import type { IncomingMessage, ServerResponse } from "node:http";
import {
  isIndiaRequest,
  isSameOrigin,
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
    respondError(response, 503, "Public SOS registration is unavailable.");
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

  response.setHeader("Cache-Control", "no-store");
  response.status(200).json({ eligible: true });
}

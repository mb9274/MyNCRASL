import "server-only";
import { normalizeInternationalPhone, normalizeLoginPhone } from "./validation";

export interface WhatsAppTemplateInput {
  to: string;
  applicantName: string;
  collectionLocation: string;
  collectionInstructions: string;
  applicationUrl: string;
}

export interface WhatsAppSendResult {
  ok: boolean;
  configured: boolean;
  providerMessageId?: string;
  error?: string;
  recipient?: string;
}

const DEFAULT_API_VERSION = "v21.0";
const DEFAULT_TEMPLATE_PARAMETERS = "name,location,instructions,link";

export function whatsappConfiguration() {
  return {
    accessToken: process.env.WHATSAPP_ACCESS_TOKEN?.trim() || "",
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() || "",
    apiVersion: process.env.WHATSAPP_API_VERSION?.trim() || DEFAULT_API_VERSION,
    graphApiUrl: (process.env.WHATSAPP_GRAPH_API_URL?.trim() || "https://graph.facebook.com").replace(/\/$/, ""),
    templateName: process.env.WHATSAPP_TEMPLATE_NAME?.trim() || "",
    templateLanguage: process.env.WHATSAPP_TEMPLATE_LANGUAGE?.trim() || "en",
    templateParameters: (process.env.WHATSAPP_TEMPLATE_PARAMETERS?.trim() || DEFAULT_TEMPLATE_PARAMETERS)
      .split(",")
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean),
  };
}

export function isWhatsAppConfigured(): boolean {
  const config = whatsappConfiguration();
  return Boolean(config.accessToken && config.phoneNumberId && config.templateName);
}

export function normalizeWhatsAppRecipient(phone: string): string | null {
  const trimmed = phone.trim();
  if (!trimmed) return null;
  const normalized = trimmed.startsWith("+") || trimmed.startsWith("00")
    ? normalizeInternationalPhone(trimmed)
    : normalizeLoginPhone(trimmed);
  // Meta's Cloud API expects the number in international format without the
  // leading plus sign (for example 23276123456).
  return normalized ? normalized.replace(/^\+/, "") : null;
}

function templateParameterValues(input: WhatsAppTemplateInput) {
  return {
    name: input.applicantName,
    location: input.collectionLocation,
    instructions: input.collectionInstructions,
    link: input.applicationUrl,
  } as const;
}

function safeErrorMessage(payload: unknown, fallback: string): string {
  if (payload && typeof payload === "object" && "error" in payload) {
    const error = (payload as { error?: { message?: unknown } }).error;
    if (error && typeof error.message === "string" && error.message.trim()) {
      return error.message.trim().slice(0, 500);
    }
  }
  return fallback.slice(0, 500);
}

/**
 * Send the approved "card ready for collection" template through the official
 * Meta WhatsApp Business Cloud API. Credentials are only read on the server.
 *
 * The template body parameter order is configurable with
 * WHATSAPP_TEMPLATE_PARAMETERS so it can match the exact approved template,
 * for example: name,location,instructions,link
 */
export async function sendWhatsAppTemplate(input: WhatsAppTemplateInput): Promise<WhatsAppSendResult> {
  const config = whatsappConfiguration();
  const recipient = normalizeWhatsAppRecipient(input.to);
  if (!recipient) {
    return { ok: false, configured: isWhatsAppConfigured(), error: "The applicant does not have a valid WhatsApp phone number." };
  }
  if (!isWhatsAppConfigured()) {
    return {
      ok: false,
      configured: false,
      recipient,
      error: "WhatsApp Business Cloud API is not configured. Set WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID and WHATSAPP_TEMPLATE_NAME.",
    };
  }

  const values = templateParameterValues(input);
  const allowedKeys = new Set(Object.keys(values));
  if (config.templateParameters.length === 0 || config.templateParameters.some((key) => !allowedKeys.has(key))) {
    return {
      ok: false,
      configured: true,
      recipient,
      error: "WHATSAPP_TEMPLATE_PARAMETERS is invalid. Use a comma-separated list of: name, location, instructions, link.",
    };
  }

  const payload = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: recipient,
    type: "template",
    template: {
      name: config.templateName,
      language: { code: config.templateLanguage },
      components: [
        {
          type: "body",
          parameters: config.templateParameters.map((key) => ({
            type: "text",
            text: values[key as keyof typeof values].slice(0, 900),
          })),
        },
      ],
    },
  };

  try {
    const response = await fetch(
      `${config.graphApiUrl}/${encodeURIComponent(config.apiVersion)}/${encodeURIComponent(config.phoneNumberId)}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
      },
    );
    const text = await response.text();
    let data: unknown = null;
    try { data = text ? JSON.parse(text) : null; } catch { /* provider returned non-JSON */ }

    if (!response.ok) {
      return {
        ok: false,
        configured: true,
        recipient,
        error: safeErrorMessage(data, `WhatsApp provider returned HTTP ${response.status}.`),
      };
    }

    const providerMessageId =
      data && typeof data === "object" && "messages" in data
        ? (data as { messages?: Array<{ id?: unknown }> }).messages?.[0]?.id
        : undefined;
    if (typeof providerMessageId !== "string" || !providerMessageId) {
      return { ok: false, configured: true, recipient, error: "WhatsApp provider accepted the request but did not return a message id." };
    }
    return { ok: true, configured: true, recipient, providerMessageId };
  } catch (error) {
    const message = error instanceof Error ? error.message : "WhatsApp request failed.";
    return { ok: false, configured: true, recipient, error: message.slice(0, 500) };
  }
}

export function buildWhatsAppPreview(input: WhatsAppTemplateInput): string {
  return `Hello ${input.applicantName}, your MyNCRA National ID card is ready for collection at ${input.collectionLocation}. ${input.collectionInstructions} View your application: ${input.applicationUrl}`.slice(0, 1200);
}

import "server-only";
import { applicantsName } from "./application-config";
import {
  addAuditLog,
  findOfficeById,
  findUserById,
  findWhatsappMessageForApplication,
  reserveWhatsappMessage,
  updateWhatsappMessageResult,
} from "./db";
import type { Application, WhatsappMessage } from "./types";
import { buildWhatsAppPreview, sendWhatsAppTemplate, whatsappConfiguration } from "./whatsapp";

export const CARD_READY_WHATSAPP_PURPOSE = "card_ready_for_collection";

export interface CardReadyNotificationResult {
  message: WhatsappMessage | null;
  sent: boolean;
  skipped: boolean;
  error?: string;
}

function collectionLocation(name: string, address: string): string {
  return `${name}, ${address}`;
}

/**
 * Called only after a status transition to ready_for_collection has committed.
 * The unique (application_id, purpose) record prevents duplicate provider sends
 * when the same status is saved again.
 */
export async function sendCardReadyWhatsApp(input: {
  application: Application;
  appUrl: string;
  actorId: string;
}): Promise<CardReadyNotificationResult> {
  const { application } = input;
  if (application.status !== "ready_for_collection" && application.status !== "completed") {
    return { message: null, sent: false, skipped: true, error: "The application is not ready for collection." };
  }

  const [user, office, existing] = await Promise.all([
    findUserById(application.userId),
    application.collectionOfficeId ? findOfficeById(application.collectionOfficeId) : Promise.resolve(null),
    findWhatsappMessageForApplication(application.id, CARD_READY_WHATSAPP_PURPOSE),
  ]);
  if (!user) return { message: null, sent: false, skipped: true, error: "Applicant account not found." };
  if (!office) return { message: null, sent: false, skipped: true, error: "No authorised collection location is set." };
  if (!application.collectionInstructions?.trim()) {
    return { message: null, sent: false, skipped: true, error: "No collection instructions are set." };
  }
  if (existing && existing.status !== "failed") {
    return { message: existing, sent: existing.status === "sent" || existing.status === "delivered", skipped: true };
  }

  const config = whatsappConfiguration();
  const applicantName = applicantsName(application.formData);
  const location = collectionLocation(office.name, office.address);
  const applicationUrl = `${input.appUrl.replace(/\/$/, "")}/applications/${application.id}`;
  const bodyPreview = buildWhatsAppPreview({
    to: user.phone,
    applicantName,
    collectionLocation: location,
    collectionInstructions: application.collectionInstructions,
    applicationUrl,
  });

  const reserved = await reserveWhatsappMessage({
    userId: user.id,
    applicationId: application.id,
    purpose: CARD_READY_WHATSAPP_PURPOSE,
    recipient: user.phone,
    templateName: config.templateName || "not-configured",
    templateLanguage: config.templateLanguage,
    bodyPreview,
  });
  if (!reserved.shouldSend) {
    return {
      message: reserved.message,
      sent: reserved.message.status === "sent" || reserved.message.status === "delivered",
      skipped: true,
    };
  }

  const result = await sendWhatsAppTemplate({
    to: user.phone,
    applicantName,
    collectionLocation: location,
    collectionInstructions: application.collectionInstructions,
    applicationUrl,
  });
  const message = await updateWhatsappMessageResult(reserved.message.id, {
    status: result.ok ? "sent" : "failed",
    providerMessageId: result.providerMessageId ?? null,
    error: result.ok ? null : result.error ?? "WhatsApp send failed.",
  });

  await addAuditLog({
    actorId: input.actorId,
    action: result.ok ? "application.whatsapp_card_ready_sent" : "application.whatsapp_card_ready_failed",
    targetType: "application",
    targetId: application.id,
    detail: result.ok
      ? `WhatsApp template ${config.templateName} accepted by provider; message=${result.providerMessageId}`
      : `WhatsApp template ${config.templateName || "not-configured"} failed: ${result.error}`,
  });

  return {
    message,
    sent: result.ok,
    skipped: false,
    error: result.ok ? undefined : result.error,
  };
}

export async function retryCardReadyWhatsApp(input: {
  application: Application;
  appUrl: string;
  actorId: string;
}): Promise<CardReadyNotificationResult> {
  const existing = await findWhatsappMessageForApplication(input.application.id, CARD_READY_WHATSAPP_PURPOSE);
  if (existing && (existing.status === "sent" || existing.status === "delivered")) {
    return { message: existing, sent: true, skipped: true };
  }
  if (input.application.status !== "ready_for_collection" && input.application.status !== "completed") {
    return { message: existing, sent: false, skipped: true, error: "WhatsApp retry is only available after the card is ready for collection." };
  }
  return sendCardReadyWhatsApp(input);
}

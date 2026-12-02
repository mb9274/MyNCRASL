import crypto from "node:crypto";
import { addAuditLog, updateWhatsappMessageByProviderId } from "@/lib/db";
import type { WhatsappMessageStatus } from "@/lib/types";
import { fail } from "@/lib/http";

export const runtime = "nodejs";

function verifySignature(rawBody: string, signature: string | null): boolean {
  const secret = process.env.WHATSAPP_APP_SECRET?.trim();
  if (!secret || !signature) return false;
  const expected = `sha256=${crypto.createHmac("sha256", secret).update(rawBody).digest("hex")}`;
  const expectedBuffer = Buffer.from(expected);
  const providedBuffer = Buffer.from(signature);
  return expectedBuffer.length === providedBuffer.length && crypto.timingSafeEqual(expectedBuffer, providedBuffer);
}

function providerStatus(value: unknown): WhatsappMessageStatus | null {
  if (value === "failed") return "failed";
  if (value === "sent") return "sent";
  if (value === "delivered" || value === "read") return "delivered";
  return null;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");
  const expected = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN?.trim();
  if (!expected) return fail("WhatsApp webhook verification is not configured.", 503);
  if (mode !== "subscribe" || token !== expected || !challenge) return fail("Webhook verification failed.", 403);
  return new Response(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
}

export async function POST(request: Request) {
  try {
    const rawBody = await request.text();
    if (!verifySignature(rawBody, request.headers.get("x-hub-signature-256"))) {
      return fail("Invalid WhatsApp webhook signature.", 401);
    }

    let data: unknown;
    try { data = JSON.parse(rawBody); } catch { return fail("Invalid JSON body.", 400); }
    const entries = data && typeof data === "object" && "entry" in data
      ? (data as { entry?: Array<{ changes?: Array<{ value?: { statuses?: Array<Record<string, unknown>> } }> }> }).entry ?? []
      : [];

    let updated = 0;
    for (const entry of entries) {
      for (const change of entry.changes ?? []) {
        for (const status of change.value?.statuses ?? []) {
          const providerMessageId = typeof status.id === "string" ? status.id : "";
          const nextStatus = providerStatus(status.status);
          if (!providerMessageId || !nextStatus) continue;
          const errors = Array.isArray(status.errors) ? status.errors : [];
          const error = errors[0] && typeof errors[0] === "object"
            ? String((errors[0] as { title?: unknown; message?: unknown }).title ?? (errors[0] as { message?: unknown }).message ?? "WhatsApp delivery failed.")
            : nextStatus === "failed" ? "WhatsApp delivery failed." : null;
          if (await updateWhatsappMessageByProviderId(providerMessageId, nextStatus, error)) {
            updated += 1;
            await addAuditLog({
              action: "application.whatsapp_delivery_status",
              targetType: "whatsapp_message",
              targetId: providerMessageId,
              detail: `${nextStatus}${error ? `: ${error}` : ""}`,
            });
          }
        }
      }
    }

    return Response.json({ ok: true, updated });
  } catch (error) {
    console.error("WhatsApp webhook error:", error);
    return fail("WhatsApp webhook could not be processed.", 500);
  }
}

import { requireRole } from "@/lib/auth";
import { findApplicationById } from "@/lib/db";
import { CARD_READY_WHATSAPP_PURPOSE, retryCardReadyWhatsApp } from "@/lib/id-card-notifications";
import { fail, handleError, ok } from "@/lib/http";

export const runtime = "nodejs";

type Context = { params: Promise<{ id: string }> };

function appBaseUrl(request: Request): string {
  return (process.env.MYNCRA_PUBLIC_URL?.trim() || new URL(request.url).origin).replace(/\/$/, "");
}

export async function POST(request: Request, context: Context) {
  try {
    const user = await requireRole(["staff", "admin"]);
    const { id } = await context.params;
    const application = await findApplicationById(id);
    if (!application) return fail("Application not found.", 404);
    if (application.status !== "ready_for_collection" && application.status !== "completed") {
      return fail("The card must be ready for collection before a WhatsApp notification can be retried.", 409);
    }

    const result = await retryCardReadyWhatsApp({
      application,
      appUrl: appBaseUrl(request),
      actorId: user.id,
    });
    if (!result.message) {
      return fail(result.error || "No WhatsApp notification record exists for this application.", 422);
    }
    return ok({
      purpose: CARD_READY_WHATSAPP_PURPOSE,
      message: result.message,
      sent: result.sent,
      error: result.error,
    });
  } catch (error) {
    return handleError(error);
  }
}

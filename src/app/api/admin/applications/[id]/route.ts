import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { APPLICATION_STATUSES } from "@/lib/types";
import { findApplicationById, findOfficeById, findWhatsappMessageForApplication, setApplicationStatusAsAdmin } from "@/lib/db";
import { allowedNextStatuses, canTransitionStatus } from "@/lib/id-card";
import { CARD_READY_WHATSAPP_PURPOSE, sendCardReadyWhatsApp } from "@/lib/id-card-notifications";
import { fail, handleError, ok } from "@/lib/http";

export const runtime = "nodejs";

const statusValues = APPLICATION_STATUSES;

const schema = z.object({
  status: z.enum(statusValues),
  note: z.string().trim().min(2, "Enter a short note for the applicant.").max(1000),
  collectionOfficeId: z.string().trim().max(100).nullable().optional(),
  collectionInstructions: z.string().trim().max(1000).nullable().optional(),
});

function appBaseUrl(request: Request): string {
  return (process.env.MYNCRA_PUBLIC_URL?.trim() || new URL(request.url).origin).replace(/\/$/, "");
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireRole(["staff", "admin"]);
    const { id } = await context.params;
    const input = schema.parse(await request.json());
    const current = await findApplicationById(id);
    if (!current) return fail("Application not found.", 404);

    if (!canTransitionStatus(current.status, input.status)) {
      return fail(
        `This status cannot be changed from ${current.status.replaceAll("_", " ")} to ${input.status.replaceAll("_", " ")}. Allowed next steps: ${allowedNextStatuses(current.status).map((status) => status.replaceAll("_", " ")).join(", ") || "none"}.`,
        409,
      );
    }

    if (input.status === "ready_for_collection") {
      if (!input.collectionOfficeId) return fail("Choose the authorised collection location.", 422);
      if (!input.collectionInstructions || input.collectionInstructions.length < 2) {
        return fail("Enter the approved collection instructions.", 422);
      }
      if (!(await findOfficeById(input.collectionOfficeId))) {
        return fail("The selected collection location is not an authorised NCRA office.", 422);
      }
    }

    const result = await setApplicationStatusAsAdmin(id, {
      status: input.status,
      note: input.note,
      actorId: user.id,
      collectionOfficeId: input.collectionOfficeId,
      collectionInstructions: input.collectionInstructions,
    });
    if (!result) return fail("Application not found.", 404);

    let whatsapp = null;
    let whatsappError: string | undefined;
    if (result.changed && input.status === "ready_for_collection") {
      const notification = await sendCardReadyWhatsApp({
        application: result.application,
        appUrl: appBaseUrl(request),
        actorId: user.id,
      });
      whatsapp = notification.message;
      whatsappError = notification.error;
    } else if (result.application.status === "ready_for_collection") {
      whatsapp = await findWhatsappMessageForApplication(id, CARD_READY_WHATSAPP_PURPOSE);
      whatsappError = whatsapp?.status === "failed" ? whatsapp.error ?? "WhatsApp notification failed." : undefined;
    }

    return ok({
      application: result.application,
      previousStatus: result.previousStatus,
      changed: result.changed,
      whatsapp,
      whatsappError,
    });
  } catch (error) {
    return handleError(error);
  }
}

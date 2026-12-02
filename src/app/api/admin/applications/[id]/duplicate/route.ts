import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { findApplicationById, reviewApplicationDuplicate } from "@/lib/db";
import { fail, handleError, ok } from "@/lib/http";

export const runtime = "nodejs";
const schema = z.object({ action: z.enum(["confirmed_duplicate", "false_match", "verification_requested", "escalated"]), comment: z.string().trim().min(2, "Enter a reason for this review action.").max(1000) });

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireRole(["staff", "admin"]);
    const { id } = await context.params;
    const input = schema.parse(await request.json());
    const saved = await reviewApplicationDuplicate(id, { ...input, actorId: user.id });
    if (!saved) return fail("Duplicate case not found.", 404);
    return ok({ saved, application: await findApplicationById(id) });
  } catch (error) { return handleError(error); }
}

import { requireRole } from "@/lib/auth";
import { markNotificationRead } from "@/lib/db";
import { fail, handleError, ok } from "@/lib/http";

export const runtime = "nodejs";
export async function PATCH(_request: Request, context: { params: Promise<{ id: string }> }) {
  try { const user = await requireRole(["staff", "admin"]); const { id } = await context.params; if (!await markNotificationRead(id, user.id)) return fail("Notification not found.", 404); return ok({ read: true }); }
  catch (error) { return handleError(error); }
}

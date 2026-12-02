import { requireUser } from "@/lib/auth";
import { findApplicationById, findApplicationForUser, listApplicationEvents, listApplicationEventsForStaff } from "@/lib/db";
import { fail, handleError, ok } from "@/lib/http";

export const runtime = "nodejs";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const isStaff = user.role === "staff" || user.role === "admin";
    const application = isStaff ? await findApplicationById(id) : await findApplicationForUser(user.id, id);
    if (!application) return fail("Application not found.", 404);
    const events = isStaff ? await listApplicationEventsForStaff(id) : await listApplicationEvents(user.id, id);
    return ok({ application, events });
  } catch (error) {
    return handleError(error);
  }
}

import { requireRole } from "@/lib/auth";
import { listAllApplications } from "@/lib/db";
import { handleError, ok } from "@/lib/http";

export const runtime = "nodejs";

export async function GET() {
  try {
    await requireRole(["staff", "admin"]);
    return ok({ applications: await listAllApplications() });
  } catch (error) {
    return handleError(error);
  }
}

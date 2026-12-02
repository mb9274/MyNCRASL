import { requireRole } from "@/lib/auth";
import { listDuplicateCases } from "@/lib/db";
import { handleError, ok } from "@/lib/http";

export const runtime = "nodejs";
export async function GET() {
  try { const user = await requireRole(["staff", "admin"]); return ok({ cases: await listDuplicateCases(user.role === "admin") }); }
  catch (error) { return handleError(error); }
}

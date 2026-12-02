import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { listDuplicateCases, listNotifications } from "@/lib/db";
import { DuplicateQueue } from "@/components/admin/duplicate-queue";

export default async function DuplicateApplicationsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "staff" && user.role !== "admin") redirect("/staff");
  const [cases, notifications] = await Promise.all([listDuplicateCases(user.role === "admin"), listNotifications(user.id)]);
  const duplicateNotifications = notifications.filter((item) => item.title.toLowerCase().includes("duplicate") || item.title.toLowerCase().includes("verification"));
  return <main className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
    <Link href="/staff" className="text-sm font-semibold text-brand-700 hover:underline">← Back to staff portal</Link>
    <div className="mt-5"><p className="text-sm font-semibold uppercase tracking-widest text-brand-600">Staff review</p><h1 className="mt-1 text-3xl font-bold">Duplicate applications</h1><p className="mt-2 max-w-3xl text-sm text-ink-500">Potential matches are decision support only. Review the source records before recording a decision; no application is automatically rejected.</p></div>
    <DuplicateQueue initialCases={cases} notifications={duplicateNotifications} />
  </main>;
}

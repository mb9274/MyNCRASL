import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { NationalIdCardPreview } from "@/components/application/national-id-card-preview";
import { PrintButton } from "@/components/application/print-button";
import { getCurrentUser } from "@/lib/auth";
import { findApplicationForUser, findOfficeById } from "@/lib/db";
import { cardStatusLabel, isCardViewable } from "@/lib/id-card";

export const dynamic = "force-dynamic";

export default async function NationalIdCardPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const { id } = await params;
  // Deliberately owner-only: staff review uses the application detail and
  // collection workflow, not this citizen-facing card route.
  const application = await findApplicationForUser(user.id, id);
  if (!application) notFound();

  const office = application.collectionOfficeId ? await findOfficeById(application.collectionOfficeId) : null;

  if (!isCardViewable(application)) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
        <Link href="/dashboard" className="text-sm font-semibold text-brand-700 hover:underline">← Back to dashboard</Link>
        <div className="card mt-5 p-6 sm:p-8">
          <p className="text-xs font-bold uppercase tracking-widest text-brand-700">My National ID Card</p>
          <h1 className="mt-1 text-2xl font-bold">Card preview not available yet</h1>
          <p className="mt-3 text-sm text-ink-500">
            The current status is <strong>{cardStatusLabel(application.status)}</strong>. A card preview and print
            option become available only after an authorised reviewer approves the application in the prototype.
          </p>
          <Link href={`/applications/${application.id}`} className="btn-secondary mt-5">View application status</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-10">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 print-hide">
        <div>
          <Link href="/dashboard" className="text-sm font-semibold text-brand-700 hover:underline">← Back to dashboard</Link>
          <p className="mt-2 text-xs font-bold uppercase tracking-widest text-red-700">
            Prototype preview · Not an official ID · No official identity number
          </p>
        </div>
        <PrintButton label="Print card preview" />
      </div>

      <NationalIdCardPreview application={application} office={office} mode="full" />

      <p className="mt-4 text-xs text-ink-500 print-hide">
        This preview is generated from the approved information in this prototype. It is not an NCRA-issued card and
        cannot be used as proof of identity. Only official NCRA systems can issue a National ID card.
      </p>
    </div>
  );
}

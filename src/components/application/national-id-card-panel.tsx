import Link from "next/link";
import { STATUS_INFO } from "@/lib/application-config";
import { isCardViewable } from "@/lib/id-card";
import type { Application, Office } from "@/lib/types";
import { NationalIdCardPreview } from "./national-id-card-preview";

export function NationalIdCardPanel({
  application,
  office,
}: {
  application: Application | null;
  office: Office | null;
}) {
  if (!application) {
    return (
      <section className="card mt-8 p-5 sm:p-6">
        <p className="text-xs font-bold uppercase tracking-widest text-brand-700">My National ID Card</p>
        <h2 className="mt-1 text-xl font-bold">No application yet</h2>
        <p className="mt-2 text-sm text-ink-500">
          Submit a national ID application to start the review and card collection workflow.
        </p>
        <Link href="/apply" className="btn-primary mt-4">Start an application</Link>
      </section>
    );
  }

  const latestStatus = STATUS_INFO[application.status];
  return (
    <section className="mt-8" aria-labelledby="my-id-card-heading">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-brand-700">Identity card</p>
          <h2 id="my-id-card-heading" className="mt-1 text-2xl font-bold">My National ID Card</h2>
          <p className="mt-1 text-sm text-ink-500">
            {isCardViewable(application)
              ? "Your approved prototype card preview and collection status."
              : "Your current application status and an unapproved prototype design mockup are shown here."}
          </p>
        </div>
        <span className={`badge ${isCardViewable(application) ? "bg-brand-100 text-brand-800" : "bg-slate-100 text-ink-700"}`}>
          {latestStatus.label}
        </span>
      </div>
      <div className="mt-4">
        <NationalIdCardPreview application={application} office={office} />
      </div>
    </section>
  );
}

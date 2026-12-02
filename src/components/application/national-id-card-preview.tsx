import Image from "next/image";
import Link from "next/link";
import { formatApplicationDate, timeZoneForApplication } from "@/lib/application-config";
import { cardStatusLabel, isCardViewable } from "@/lib/id-card";
import type { Application, Office } from "@/lib/types";
import { CardStatusTimeline } from "./card-status-timeline";

function value(formData: Record<string, unknown>, key: string): string {
  const entry = formData[key];
  return typeof entry === "string" && entry.trim() ? entry : "Not provided";
}

interface Props {
  application: Application;
  office: Office | null;
  mode?: "dashboard" | "full";
}

function CardFace({
  application,
  name,
  reference,
  photoUrl,
  unapproved,
}: {
  application: Application;
  name: string;
  reference: string;
  photoUrl: string;
  unapproved: boolean;
}) {
  const fields = [
    ["Date of birth", value(application.formData, "dateOfBirth")],
    ["Sex", value(application.formData, "gender")],
    ["Nationality", value(application.formData, "nationality")],
    ["Place of birth", value(application.formData, "placeOfBirth")],
  ];

  return (
    <div className="id-card-face relative isolate aspect-[1.586/1] w-full overflow-hidden rounded-2xl border-4 border-white bg-ink-950 text-white shadow-xl">
      <Image
        src="/cards/national-id-front.png"
        alt="Supplied National ID card artwork used for a prototype preview"
        fill
        sizes="(max-width: 1024px) 92vw, 560px"
        className="object-cover"
      />
      <div className="absolute inset-0 bg-gradient-to-br from-ink-950/95 via-ink-950/75 to-ink-950/35" aria-hidden="true" />
      <span className="id-card-watermark" aria-hidden="true">{unapproved ? "Unapproved prototype" : "Prototype"}</span>

      <div className="id-card-content absolute inset-0 flex flex-col justify-between">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="id-card-kicker font-bold uppercase tracking-[0.12em] text-white/85">MyNCRA design mockup</p>
            <p className="id-card-subtitle font-semibold">National ID card preview</p>
          </div>
          <span className="shrink-0 rounded-full bg-white/90 px-2 py-1 text-[9px] font-black uppercase text-ink-900">Not official</span>
        </div>

        <div className="id-card-main grid min-h-0 grid-cols-[19%_1fr] items-center gap-[3%]">
          <div className="id-card-photo flex aspect-[0.78/1] min-w-0 items-center justify-center overflow-hidden rounded-md border-2 border-white/80 bg-white/15">
            {photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={photoUrl} alt={`Applicant photograph for ${name}`} className="h-full w-full object-cover" />
            ) : <span className="text-center text-[9px] text-white/80">No photo</span>}
          </div>
          <div className="min-w-0">
            <p className="id-card-name break-words font-black leading-tight">{name}</p>
            <dl className="id-card-fields mt-1 grid grid-cols-2 gap-x-3 gap-y-1">
              {fields.map(([label, fieldValue]) => (
                <div key={label} className="min-w-0">
                  <dt className="font-semibold uppercase tracking-wide text-white/70">{label}</dt>
                  <dd className="break-words font-medium leading-tight">{fieldValue}</dd>
                </div>
              ))}
            </dl>
            <p className="id-card-reference mt-1 break-all font-semibold text-white/90">Application reference: {reference}</p>
          </div>
        </div>

        <div className="flex min-w-0 items-end justify-between gap-2 border-t border-white/25 pt-1">
          <p className="id-card-status min-w-0 break-words font-bold uppercase tracking-wide">Application status: {cardStatusLabel(application.status)}</p>
          <p className="shrink-0 text-right text-[8px] font-bold uppercase tracking-wide text-white/90">No official ID number</p>
        </div>
      </div>
    </div>
  );
}

export function NationalIdCardPreview({ application, office, mode = "dashboard" }: Props) {
  const viewable = isCardViewable(application);
  const name = value(application.formData, "fullName");
  const reference = application.reference;
  const photoUrl = application.photoStoragePath ? `/api/applications/${application.id}/photo` : "";
  const timeZone = timeZoneForApplication(application.formData);
  const approvedDate = application.cardApprovedAt
    ? formatApplicationDate(application.cardApprovedAt, timeZone)
    : "Not recorded";

  if (!viewable) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold">My National ID Card</h3>
            <p className="mt-1 text-sm text-ink-500">
              Your application status remains the official workflow state. This is an unapproved design mockup only.
            </p>
          </div>
          <span className="badge bg-slate-100 text-ink-700">{cardStatusLabel(application.status)}</span>
        </div>
        <div className="mt-5">
          <CardStatusTimeline status={application.status} />
        </div>
        <div className="mt-5 grid gap-5 lg:grid-cols-[1.15fr_0.85fr]">
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-red-700">
              Prototype design preview · Not approved · Not an official ID
            </p>
            <CardFace application={application} name={name} reference={reference} photoUrl={photoUrl} unapproved />
          </div>
          <div className="flex flex-col items-start justify-between gap-4 rounded-xl bg-slate-50 p-4">
            <div>
              <h4 className="font-bold">Applicant-submitted information</h4>
              <p className="mt-1 text-sm text-ink-500">
                These values come from the application and have not been approved as card details.
              </p>
              <dl className="mt-4 space-y-3 text-sm">
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">Applicant name</dt>
                  <dd className="break-words font-semibold">{name}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">Application reference</dt>
                  <dd className="break-all font-semibold">{reference}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">Date of birth</dt>
                  <dd className="font-semibold">{value(application.formData, "dateOfBirth")}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">Sex</dt>
                  <dd className="font-semibold">{value(application.formData, "gender")}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">Nationality</dt>
                  <dd className="font-semibold">{value(application.formData, "nationality")}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">Place of birth</dt>
                  <dd className="font-semibold">{value(application.formData, "placeOfBirth")}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">Current status</dt>
                  <dd className="font-semibold">{cardStatusLabel(application.status)}</dd>
                </div>
              </dl>
            </div>
            <Link href={`/applications/${application.id}`} className="btn-secondary">
              View application status
            </Link>
          </div>
        </div>
        <p className="mt-4 text-xs text-red-700">
          This mockup is not approved, issued by NCRA, or valid as identification. It has no legal status and cannot be printed as an ID.
        </p>
      </div>
    );
  }

  return (
    <div className={`card overflow-hidden ${mode === "full" ? "card-print-area" : ""}`}>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 p-5 sm:p-6">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-brand-700">MyNCRA prototype</p>
          <h3 className="mt-1 text-xl font-bold">My National ID Card</h3>
          <p className="mt-1 text-sm text-ink-500">
            This preview uses the card artwork supplied for this prototype and the information approved in this demo.
          </p>
        </div>
        <span className="badge bg-brand-100 text-brand-800">{cardStatusLabel(application.status)}</span>
      </div>

      <div className={`grid gap-6 p-5 sm:p-6 ${mode === "full" ? "lg:grid-cols-[1.35fr_1fr]" : "lg:grid-cols-[1.2fr_1fr]"}`}>
        <div>
          <CardFace application={application} name={name} reference={reference} photoUrl={photoUrl} unapproved={false} />
        </div>
        <div className="min-w-0">
          <h4 className="font-bold">Approved card information</h4>
          <dl className="mt-3 grid gap-x-4 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-1">
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">Name</dt>
              <dd className="break-words font-semibold">{name}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">Prototype reference</dt>
              <dd className="break-all font-semibold">{reference}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">Date of birth</dt>
              <dd className="font-semibold">{value(application.formData, "dateOfBirth")}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">Gender</dt>
              <dd className="font-semibold">{value(application.formData, "gender")}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">Nationality</dt>
              <dd className="font-semibold">{value(application.formData, "nationality")}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">Approval recorded</dt>
              <dd className="font-semibold">{approvedDate}</dd>
            </div>
          </dl>

          <div className="mt-5">
            <CardStatusTimeline status={application.status} />
          </div>

          {(application.status === "ready_for_collection" || application.status === "completed") && (
            <div className="mt-5 rounded-xl border border-brand-100 bg-brand-50 p-4 text-sm">
              <h5 className="font-bold text-brand-900">Collection details</h5>
              <p className="mt-1 font-semibold">{office ? `${office.name}, ${office.address}` : "No authorised collection location recorded."}</p>
              {office?.openingHours && <p className="mt-1 text-xs text-brand-800">Opening hours: {office.openingHours}</p>}
              <p className="mt-2 whitespace-pre-line text-brand-900">{application.collectionInstructions || "Follow the instructions recorded by staff."}</p>
              {application.collectedAt && (
                <p className="mt-2 text-xs font-semibold text-brand-800">
                  Collected: {formatApplicationDate(application.collectedAt, timeZone)}
                </p>
              )}
            </div>
          )}

          {mode === "dashboard" && (
            <div className="mt-5 flex flex-wrap gap-2">
              <Link href={`/applications/${application.id}/card`} className="btn-primary">
                View and print card preview
              </Link>
              <Link href={`/applications/${application.id}`} className="btn-secondary">View application</Link>
            </div>
          )}
        </div>
      </div>

      {mode === "full" && (
        <div className="border-t border-slate-200 p-5 sm:p-6">
          <h4 className="font-bold">Supplied card back artwork</h4>
          <p className="mt-1 text-sm text-ink-500">Shown for prototype inspection only. It is not an official issued card.</p>
          <div className="relative mt-4 aspect-[1.586/1] w-full max-w-xl overflow-hidden rounded-2xl border border-slate-300 bg-white">
            <Image
              src="/cards/national-id-back.png"
              alt="Supplied National ID card back artwork"
              fill
              sizes="(max-width: 1024px) 92vw, 560px"
              className="object-contain"
            />
            <span className="absolute inset-x-0 bottom-0 bg-ink-950/80 px-3 py-2 text-center text-[10px] font-bold uppercase tracking-wide text-white">
              Prototype preview · Not an official ID
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

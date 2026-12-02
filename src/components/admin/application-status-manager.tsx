"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { STATUS_INFO } from "@/lib/application-config";
import { allowedNextStatuses, cardStatusLabel } from "@/lib/id-card";
import type { Application, ApplicationStatus, Office, WhatsappMessage } from "@/lib/types";

interface Props {
  initialApplications: Application[];
  offices: Office[];
  initialWhatsappMessages: WhatsappMessage[];
}

interface StatusUpdateResponse {
  application: Application;
  previousStatus: ApplicationStatus;
  changed: boolean;
  whatsapp: WhatsappMessage | null;
  whatsappError?: string;
}

export function ApplicationStatusManager({ initialApplications, offices, initialWhatsappMessages }: Props) {
  const [applications, setApplications] = useState(initialApplications);
  const [selectedId, setSelectedId] = useState(initialApplications[0]?.id ?? "");
  const [status, setStatus] = useState<ApplicationStatus>(
    allowedNextStatuses(initialApplications[0]?.status ?? "submitted")[0]
      ?? initialApplications[0]?.status
      ?? "submitted",
  );
  const [note, setNote] = useState("");
  const [collectionOfficeId, setCollectionOfficeId] = useState(initialApplications[0]?.collectionOfficeId ?? offices[0]?.id ?? "");
  const [collectionInstructions, setCollectionInstructions] = useState(initialApplications[0]?.collectionInstructions ?? "");
  const [busy, setBusy] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [notice, setNotice] = useState("");
  const [duplicateBusy, setDuplicateBusy] = useState(false);
  const [whatsappMessages, setWhatsappMessages] = useState(initialWhatsappMessages);

  const selected = applications.find((application) => application.id === selectedId) ?? applications[0] ?? null;
  const selectedMessages = selected
    ? whatsappMessages.filter((message) => message.applicationId === selected.id)
    : [];
  const latestWhatsapp = selectedMessages[0] ?? null;

  function chooseApplication(id: string) {
    const application = applications.find((entry) => entry.id === id);
    const next = application ? allowedNextStatuses(application.status)[0] ?? application.status : "submitted";
    setSelectedId(id);
    setStatus(next);
    setNote("");
    setCollectionOfficeId(application?.collectionOfficeId ?? offices[0]?.id ?? "");
    setCollectionInstructions(application?.collectionInstructions ?? "");
    setNotice("");
  }

  function putMessage(message: WhatsappMessage | null | undefined) {
    if (!message) return;
    setWhatsappMessages((current) => {
      const exists = current.some((entry) => entry.id === message.id);
      return exists
        ? current.map((entry) => entry.id === message.id ? message : entry)
        : [message, ...current];
    });
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch(`/api/admin/applications/${selected.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status,
          note,
          collectionOfficeId: collectionOfficeId || null,
          collectionInstructions: collectionInstructions || null,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error?.message || "Could not update the application status.");
      const data = result.data as StatusUpdateResponse;
      setApplications((current) => current.map((entry) => (entry.id === data.application.id ? data.application : entry)));
      putMessage(data.whatsapp);

      const changeText = data.changed
        ? `Status recorded as ${STATUS_INFO[data.application.status].label}.`
        : "No status change was needed; collection details were saved without resending WhatsApp.";
      const whatsappText = data.whatsapp
        ? data.whatsapp.status === "failed"
          ? ` WhatsApp failed: ${data.whatsapp.error ?? "Unknown provider error."}`
          : ` WhatsApp status: ${data.whatsapp.status}.`
        : "";
      setNotice(`${changeText}${whatsappText}`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not update the application status.");
    } finally {
      setBusy(false);
    }
  }

  async function retryWhatsApp() {
    if (!selected) return;
    setRetrying(true);
    setNotice("");
    try {
      const response = await fetch(`/api/admin/applications/${selected.id}/whatsapp/retry`, { method: "POST" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error?.message || "Could not retry the WhatsApp notification.");
      const message = result.data.message as WhatsappMessage;
      putMessage(message);
      setNotice(result.data.sent
        ? "WhatsApp notification accepted by the provider."
        : `WhatsApp retry failed: ${result.data.error ?? message.error ?? "Unknown provider error."}`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not retry the WhatsApp notification.");
    } finally {
      setRetrying(false);
    }
  }

  async function reviewDuplicate(action: "confirmed_duplicate" | "false_match") {
    if (!selected || note.trim().length < 2) { setNotice("Add a short review note before recording the duplicate decision."); return; }
    setDuplicateBusy(true); setNotice("");
    try {
      const response = await fetch(`/api/admin/applications/${selected.id}/duplicate`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, comment: note }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error?.message || "Could not save the duplicate review.");
      const updated = result.data.application as Application;
      setApplications((current) => current.map((entry) => entry.id === updated.id ? updated : entry));
      setNotice(action === "false_match" ? "Duplicate alert cleared and review recorded." : "Application marked as a confirmed duplicate.");
    } catch (error) { setNotice(error instanceof Error ? error.message : "Could not save the duplicate review."); }
    finally { setDuplicateBusy(false); }
  }

  if (applications.length === 0) {
    return (
      <div className="card p-6">
        <p className="text-sm text-ink-500">No prototype applications have been submitted yet.</p>
      </div>
    );
  }

  const statusOptions = selected
    ? Array.from(new Set<ApplicationStatus>([selected.status, ...allowedNextStatuses(selected.status)]))
    : [];

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="card p-6">
        <h2 className="text-xl font-bold">Submitted applications</h2>
        <p className="mt-1 text-sm text-ink-500">
          Select a record to review its card and collection workflow. Decisions shown here are not official NCRA decisions.
        </p>
        <ul className="mt-5 space-y-2">
          {applications.map((application) => {
            const name = typeof application.formData.fullName === "string" ? application.formData.fullName : "Applicant";
            const active = selected?.id === application.id;
            return (
              <li key={application.id}>
                <button
                  type="button"
                  className={`w-full rounded-xl border p-3 text-left text-sm transition-colors ${active ? "border-brand-600 bg-brand-50" : "border-slate-200 hover:border-brand-500"}`}
                  onClick={() => chooseApplication(application.id)}
                  aria-pressed={active}
                >
                  <span className="block font-bold">{name}</span>
                  <span className="mt-0.5 block break-all text-xs text-ink-500">{application.reference}</span>
                  <span className="mt-1 block text-xs text-ink-500">{cardStatusLabel(application.status)}</span>
                  {application.duplicateStatus === "flagged" && <span className="mt-1 inline-block rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">Possible duplicate</span>}
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <form onSubmit={save} className="card space-y-4 p-6">
        <div>
          <h2 className="text-xl font-bold">Card and collection workflow</h2>
          <p className="mt-1 text-sm text-ink-500">
            Reference: <span className="font-semibold text-ink-900">{selected?.reference}</span>
          </p>
          {selected && (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
              <span className="badge bg-brand-50 text-brand-800">{cardStatusLabel(selected.status)}</span>
              <Link href={`/applications/${selected.id}`} className="font-semibold text-brand-700 hover:underline">
                Review full application →
              </Link>
            </div>
          )}
        </div>

        {selected && selected.duplicateStatus !== "clear" && <section className="rounded-xl border border-amber-300 bg-amber-50 p-4" aria-labelledby="duplicate-review-title">
          <h3 id="duplicate-review-title" className="font-bold text-amber-950">{selected.duplicateStatus === "flagged" ? "Possible duplicate matches" : selected.duplicateStatus === "confirmed_duplicate" ? "Confirmed duplicate" : "Duplicate alert reviewed clear"}</h3>
          {selected.duplicateMatches.length ? <ul className="mt-2 space-y-2 text-sm">{selected.duplicateMatches.map((match) => <li key={match.applicationId}><a className="font-semibold underline" href={`/applications/${match.applicationId}`}>{match.reference}</a><span className="block text-amber-900">{match.reasons.join(" · ")}</span></li>)}</ul> : <p className="mt-2 text-sm text-amber-900">No matching application details are available.</p>}
          {selected.duplicateReviewNote && <p className="mt-2 text-sm">Review note: {selected.duplicateReviewNote}</p>}
          {(selected.duplicateStatus === "flagged" || selected.duplicateStatus === "confirmed_duplicate") && <div className="mt-3 flex flex-wrap gap-2"><button type="button" className="btn-primary" disabled={duplicateBusy} onClick={() => void reviewDuplicate("false_match")}>{duplicateBusy ? "Saving…" : "Mark as distinct"}</button><button type="button" className="btn-secondary" disabled={duplicateBusy} onClick={() => void reviewDuplicate("confirmed_duplicate")}>Confirm duplicate</button></div>}
        </section>}

        <div>
          <label className="label" htmlFor="application-status">Next status</label>
          <select
            className="input"
            id="application-status"
            value={status}
            onChange={(event) => setStatus(event.target.value as ApplicationStatus)}
          >
            {statusOptions.map((option) => (
              <option key={option} value={option}>{STATUS_INFO[option].label}</option>
            ))}
          </select>
          {selected && allowedNextStatuses(selected.status).length === 0 && (
            <p className="mt-1 text-xs text-ink-500">No further card workflow status changes are available for this record.</p>
          )}
        </div>

        {status === "ready_for_collection" && (
          <div className="space-y-4 rounded-xl border border-brand-100 bg-brand-50 p-4">
            <div>
              <label className="label" htmlFor="collection-office">Authorised collection location</label>
              <select
                className="input"
                id="collection-office"
                value={collectionOfficeId}
                onChange={(event) => setCollectionOfficeId(event.target.value)}
                required
              >
                <option value="">Choose an NCRA office</option>
                {offices.map((office) => (
                  <option key={office.id} value={office.id}>{office.name} — {office.address}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="collection-instructions">Approved collection instructions</label>
              <textarea
                className="input"
                id="collection-instructions"
                rows={3}
                required
                minLength={2}
                maxLength={1000}
                value={collectionInstructions}
                onChange={(event) => setCollectionInstructions(event.target.value)}
                placeholder="e.g. Bring your application reference and an existing photo ID. Collect Monday–Friday, 08:00–16:00."
              />
            </div>
            <p className="text-xs text-brand-900">
              Saving this status sends the approved WhatsApp template once. Saving the same status again will not send a duplicate.
            </p>
          </div>
        )}

        {selected && (selected.status === "ready_for_collection" || selected.status === "completed" || latestWhatsapp) && (
          <section className="rounded-xl border border-slate-200 bg-slate-50 p-4" aria-labelledby="whatsapp-status-title">
            <h3 id="whatsapp-status-title" className="font-bold">WhatsApp notification</h3>
            {latestWhatsapp ? (
              <div className="mt-2 space-y-1 text-sm">
                <p>
                  Status: <strong className={latestWhatsapp.status === "failed" ? "text-red-700" : "text-brand-700"}>{latestWhatsapp.status}</strong>
                  {latestWhatsapp.attempts > 0 ? ` · attempts ${latestWhatsapp.attempts}` : ""}
                </p>
                <p className="break-all text-xs text-ink-500">Recipient: {latestWhatsapp.recipient} · Template: {latestWhatsapp.templateName} ({latestWhatsapp.templateLanguage})</p>
                {latestWhatsapp.providerMessageId && <p className="break-all text-xs text-ink-500">Provider message: {latestWhatsapp.providerMessageId}</p>}
                {latestWhatsapp.error && <p className="rounded-lg bg-red-50 p-2 text-xs text-red-800">Error: {latestWhatsapp.error}</p>}
                {latestWhatsapp.status === "failed" && (
                  <button type="button" className="btn-secondary mt-2" onClick={() => void retryWhatsApp()} disabled={retrying}>
                    {retrying ? "Retrying…" : "Retry WhatsApp notification"}
                  </button>
                )}
              </div>
            ) : (
              <p className="mt-2 text-sm text-ink-500">
                No WhatsApp notification has been recorded yet. It is queued only when the status changes to Ready for Collection.
              </p>
            )}
          </section>
        )}

        <div>
          <label className="label" htmlFor="status-note">Audit note for the applicant</label>
          <textarea
            className="input"
            id="status-note"
            rows={4}
            required
            minLength={2}
            maxLength={1000}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="e.g. Card processing started. The applicant will be notified when the card is ready."
          />
        </div>
        <p className="rounded-xl bg-slate-50 p-3 text-xs text-ink-500">
          Only signed-in staff or administrators can change these statuses. The staff member, date, time and note are
          written to the application history and audit log. WhatsApp credentials are never sent to the browser.
        </p>
        {notice && <p className="rounded-xl bg-brand-50 p-3 text-sm text-brand-800" role="status">{notice}</p>}
        <button className="btn-primary" type="submit" disabled={busy || !selected}>
          {busy ? "Saving…" : "Save status and collection details"}
        </button>
      </form>
    </div>
  );
}

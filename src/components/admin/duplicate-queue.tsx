"use client";

import { useMemo, useState } from "react";
import type { DuplicateQueueCase, Notification } from "@/lib/types";

const PAGE_SIZE = 10;
const ACTIONS = [
  ["confirmed_duplicate", "Confirm duplicate"],
  ["false_match", "Mark false match"],
  ["verification_requested", "Request verification"],
  ["escalated", "Escalate case"],
] as const;

export function DuplicateQueue({ initialCases, notifications }: { initialCases: DuplicateQueueCase[]; notifications: Notification[] }) {
  const [cases, setCases] = useState(initialCases);
  const [staffNotifications, setStaffNotifications] = useState(notifications);
  const [search, setSearch] = useState("");
  const [confidence, setConfidence] = useState("all");
  const [status, setStatus] = useState("active");
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState(initialCases[0]?.id ?? "");
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const selected = cases.find((item) => item.id === selectedId) ?? null;
  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return cases.filter((item) => {
      const people = [item.application.reference, item.application.formData.fullName, ...item.matches.flatMap((match) => [match.application.reference, match.application.formData.fullName])].join(" ").toLowerCase();
      const activeStatus = item.status === "open" || item.status === "verification_requested" || item.status === "escalated";
      return (!query || people.includes(query)) && (confidence === "all" || item.confidence === confidence) && (status === "all" || (status === "active" ? activeStatus : item.status === status));
    }).sort((a, b) => sort === "oldest" ? a.createdAt.localeCompare(b.createdAt) : sort === "confidence" ? b.score - a.score : b.updatedAt.localeCompare(a.updatedAt));
  }, [cases, search, confidence, status, sort]);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const shown = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  async function takeAction(action: typeof ACTIONS[number][0]) {
    if (!selected || comment.trim().length < 2) { setNotice("Enter a reason of at least two characters before saving."); return; }
    setBusy(true); setNotice("");
    try {
      const response = await fetch(`/api/admin/applications/${selected.application.id}/duplicate`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, comment }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error?.message || "Could not save this review action.");
      const refreshed = await fetch("/api/admin/duplicate-cases", { cache: "no-store" });
      if (refreshed.ok) { const payload = await refreshed.json(); setCases(payload.data.cases); }
      setNotice("Review decision saved and added to the case history.");
      setComment("");
    } catch (error) { setNotice(error instanceof Error ? error.message : "Could not save this review action."); }
    finally { setBusy(false); }
  }

  async function openNotification(notification: Notification) {
    const target = cases.find((item) => item.application.id === notification.applicationId);
    if (target) { setSearch(""); setConfidence("all"); setStatus("all"); setPage(Math.floor(cases.filter((item) => item.updatedAt > target.updatedAt).length / PAGE_SIZE) + 1); setSelectedId(target.id); }
    try { const response = await fetch(`/api/staff/notifications/${notification.id}`, { method: "PATCH" }); if (!response.ok) throw new Error(); setStaffNotifications((current) => current.map((item) => item.id === notification.id ? { ...item, isRead: true } : item)); }
    catch { setNotice("Notification could not be marked as read."); }
  }

  return <div className="mt-8 space-y-6">
    {staffNotifications.length > 0 && <section className="card p-5"><h2 className="text-lg font-bold">Staff notifications <span className="ml-1 rounded-full bg-brand-100 px-2 py-0.5 text-sm text-brand-800">{staffNotifications.filter((n) => !n.isRead).length} unread</span></h2><ul className="mt-3 divide-y divide-slate-100">{staffNotifications.map((item) => <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div><p className="font-semibold">{item.title}{!item.isRead && <span className="ml-2 text-xs text-brand-700">Unread</span>}</p><p className="text-sm text-ink-500">{item.body}</p></div>{item.applicationId && <button className="btn-secondary" type="button" onClick={() => void openNotification(item)}>Open case</button>}</li>)}</ul></section>}
    <section className="card p-5"><h2 className="text-lg font-bold">Duplicate review queue ({filtered.length})</h2><div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <label className="text-sm">Search name or reference<input className="input mt-1" value={search} onChange={(e) => {setSearch(e.target.value);setPage(1)}} placeholder="Name or NCRA reference" /></label>
      <label className="text-sm">Confidence<select className="input mt-1" value={confidence} onChange={(e) => {setConfidence(e.target.value);setPage(1)}}><option value="all">All confidence levels</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></select></label>
      <label className="text-sm">Review status<select className="input mt-1" value={status} onChange={(e) => {setStatus(e.target.value);setPage(1)}}><option value="active">Active cases</option><option value="all">All statuses</option><option value="open">Open</option><option value="confirmed_duplicate">Confirmed duplicate</option><option value="false_match">False match</option><option value="verification_requested">Verification requested</option><option value="escalated">Escalated</option></select></label>
      <label className="text-sm">Sort<select className="input mt-1" value={sort} onChange={(e) => setSort(e.target.value)}><option value="newest">Recently updated</option><option value="oldest">Oldest first</option><option value="confidence">Highest confidence</option></select></label>
    </div>
    {shown.length === 0 ? <p className="mt-5 text-sm text-ink-500">No duplicate cases match these filters.</p> : <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]"><ul className="space-y-2">{shown.map((item) => <li key={item.id}><button type="button" onClick={() => {setSelectedId(item.id);setNotice("")}} className={`w-full rounded-xl border p-3 text-left ${selectedId === item.id ? "border-brand-600 bg-brand-50" : "border-slate-200"}`}><span className="block font-bold">{String(item.application.formData.fullName ?? "Applicant")}</span><span className="block text-xs text-ink-500">{item.application.reference} · {item.confidence} confidence ({Math.round(item.score * 100)}%)</span><span className="mt-1 block text-xs">{item.status.replaceAll("_", " ")}</span></button></li>)}</ul>
      {selected && <div className="rounded-xl border border-slate-200 p-4"><h3 className="font-bold">Compare applications</h3><div className="mt-3 grid gap-3 sm:grid-cols-2">{[selected.application, ...selected.matches.map((m) => m.application)].map((app) => <article key={app.id} className="rounded-lg bg-slate-50 p-3"><p className="text-xs font-semibold uppercase text-ink-500">{app.reference}</p><p className="mt-1 font-bold">{String(app.formData.fullName ?? "Applicant")}</p><dl className="mt-2 space-y-1 text-xs"><div><dt className="inline text-ink-500">Date of birth: </dt><dd className="inline">{String(app.formData.dateOfBirth ?? "Not provided")}</dd></div><div><dt className="inline text-ink-500">Phone: </dt><dd className="inline">{String(app.formData.phone ?? "Not provided")}</dd></div><div><dt className="inline text-ink-500">Email: </dt><dd className="inline break-all">{String(app.formData.email ?? "Not provided")}</dd></div><div><dt className="inline text-ink-500">Existing ID: </dt><dd className="inline">{String(app.formData.existingIdNumber ?? "Not provided")}</dd></div></dl><a className="mt-3 inline-block text-xs font-semibold text-brand-700 underline" href={`/applications/${app.id}`}>Open original application</a></article>)}</div>
        <ul className="mt-3 space-y-2">{selected.matches.map((match) => <li key={match.application.id} className="rounded-lg bg-amber-50 p-3 text-sm"><strong>{match.confidence} match, {Math.round(match.score * 100)}%</strong><ul className="ml-5 list-disc text-xs">{match.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul></li>)}</ul>
        <div className="mt-4"><h4 className="font-semibold">Review history</h4>{selected.reviews.length ? selected.reviews.map((review, index) => <p className="mt-1 text-xs text-ink-500" key={`${review.createdAt}-${index}`}>{new Date(review.createdAt).toLocaleString()} · {review.reviewerName} · {review.action.replaceAll("_", " ")}: {review.comment}</p>) : <p className="mt-1 text-xs text-ink-500">No decisions recorded yet.</p>}</div>
        {selected.status !== "false_match" && <div className="mt-4 space-y-3"><label className="block text-sm font-semibold">Decision reason<textarea className="input mt-1" rows={3} minLength={2} maxLength={1000} required value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Explain the decision or next verification step" /></label><div className="flex flex-wrap gap-2">{ACTIONS.map(([action, label]) => <button type="button" key={action} className={action === "confirmed_duplicate" ? "btn-primary" : "btn-secondary"} disabled={busy} onClick={() => void takeAction(action)}>{busy ? "Saving…" : label}</button>)}</div></div>}
      </div>}
    </div>}
    <div className="mt-5 flex items-center justify-between"><span className="text-sm text-ink-500">Page {page} of {pages}</span><div className="flex gap-2"><button className="btn-secondary" type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</button><button className="btn-secondary" type="button" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next</button></div></div>
    {notice && <p className="mt-3 rounded-lg bg-brand-50 p-3 text-sm" role="status">{notice}</p>}
    </section>
  </div>;
}

import { CARD_STATUS_STEPS, cardStepIndex } from "@/lib/id-card";
import type { ApplicationStatus } from "@/lib/types";

export function CardStatusTimeline({ status }: { status: ApplicationStatus }) {
  if (status === "draft") {
    return (
      <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-ink-500">
        This application is still a draft. Submit it to begin the review process.
      </p>
    );
  }
  if (status === "rejected") {
    return (
      <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
        This application was not approved in the prototype. No ID card is available.
      </p>
    );
  }

  const activeIndex = cardStepIndex(status);
  return (
    <ol className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6" aria-label="ID card status progress">
      {CARD_STATUS_STEPS.map((step, index) => {
        const complete = activeIndex >= index;
        const current = activeIndex === index;
        return (
          <li
            key={step.status}
            className={`rounded-xl border px-3 py-3 text-xs font-semibold ${
              current
                ? "border-brand-600 bg-brand-50 text-brand-800"
                : complete
                  ? "border-brand-100 bg-white text-brand-700"
                  : "border-slate-200 bg-white text-ink-500"
            }`}
            aria-current={current ? "step" : undefined}
          >
            <span
              className={`mb-2 flex h-6 w-6 items-center justify-center rounded-full text-[11px] ${
                complete ? "bg-brand-600 text-white" : "bg-slate-100 text-ink-500"
              }`}
              aria-hidden="true"
            >
              {complete ? "✓" : index + 1}
            </span>
            {step.label}
          </li>
        );
      })}
    </ol>
  );
}

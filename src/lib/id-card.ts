import type { Application, ApplicationStatus } from "./types";

/**
 * The card is only shown after an authorised reviewer has approved the
 * application. Print/view access is additionally gated by `cardViewEnabled`,
 * which staff set as part of the audited approval workflow.
 */
export const CARD_VIEW_STATUSES: ApplicationStatus[] = [
  "approved",
  "card_processing",
  "ready_for_collection",
  "completed",
];

export const CARD_STATUS_STEPS = [
  { status: "submitted", label: "Application Submitted" },
  { status: "under_review", label: "Under Review" },
  { status: "approved", label: "Approved" },
  { status: "card_processing", label: "Card Processing" },
  { status: "ready_for_collection", label: "Ready for Collection" },
  { status: "completed", label: "Collected" },
] as const satisfies ReadonlyArray<{ status: ApplicationStatus; label: string }>;

export function isCardViewable(
  application: Pick<Application, "status" | "cardViewEnabled">,
): boolean {
  return application.cardViewEnabled && CARD_VIEW_STATUSES.includes(application.status);
}

export function cardStatusLabel(status: ApplicationStatus): string {
  const step = CARD_STATUS_STEPS.find((entry) => entry.status === status);
  if (step) return step.label;
  if (status === "appointment_required") return "Under Review · Appointment Required";
  if (status === "verification_pending") return "Under Review · Verification Pending";
  if (status === "rejected") return "Rejected";
  if (status === "draft") return "Draft";
  return "Application Submitted";
}

export function cardStepIndex(status: ApplicationStatus): number {
  if (status === "under_review" || status === "appointment_required" || status === "verification_pending") return 1;
  if (status === "rejected" || status === "draft") return -1;
  return CARD_STATUS_STEPS.findIndex((entry) => entry.status === status);
}

/**
 * Allowed next statuses for staff. The card workflow is deliberately linear:
 * approval -> card processing -> ready for collection -> collected.
 */
export function allowedNextStatuses(status: ApplicationStatus): ApplicationStatus[] {
  switch (status) {
    case "submitted":
      return ["under_review", "appointment_required", "verification_pending", "approved", "rejected"];
    case "under_review":
      return ["appointment_required", "verification_pending", "approved", "rejected"];
    case "appointment_required":
      return ["under_review", "verification_pending", "approved", "rejected"];
    case "verification_pending":
      return ["under_review", "approved", "rejected"];
    case "approved":
      return ["card_processing"];
    case "card_processing":
      return ["ready_for_collection"];
    case "ready_for_collection":
      return ["completed"];
    default:
      return [];
  }
}

export function canTransitionStatus(from: ApplicationStatus, to: ApplicationStatus): boolean {
  return from === to || allowedNextStatuses(from).includes(to);
}

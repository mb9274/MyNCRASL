export const LANGUAGES = ["en", "krio", "mende", "temne", "limba", "fula", "kono", "loko"] as const;

export type Language = (typeof LANGUAGES)[number];

export const ROLES = ["citizen", "assistant", "staff", "admin"] as const;
export type Role = (typeof ROLES)[number];

export const APPLICATION_STATUSES = [
  "draft",
  "submitted",
  "under_review",
  "appointment_required",
  "verification_pending",
  "approved",
  "rejected",
  "card_processing",
  "ready_for_collection",
  "completed",
] as const;

export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export interface User {
  id: string;
  phone: string;
  email: string | null;
  fullName: string;
  countryOfResidence: string | null;
  preferredLanguage: Language;
  role: Role;
  isVerified: boolean;
  emailVerified: boolean;
  createdAt: string;
  updatedAt: string;
}

export type SessionUser = User;

export interface Application {
  id: string;
  reference: string;
  userId: string;
  type: string;
  status: ApplicationStatus;
  formData: Record<string, unknown>;
  duplicateStatus: "clear" | "flagged" | "confirmed_duplicate" | "reviewed_clear" | "verification_requested" | "escalated";
  duplicateMatches: Array<{ applicationId: string; reference: string; reasons: string[]; confidence?: "low" | "medium" | "high"; score?: number }>;
  duplicateReviewNote: string | null;
  duplicateReviewedBy: string | null;
  duplicateReviewedAt: string | null;
  officeId: string | null;
  appointmentAt: string | null;
  submittedAt: string | null;
  cardViewEnabled: boolean;
  cardApprovedAt: string | null;
  cardApprovedBy: string | null;
  cardProcessingAt: string | null;
  cardProcessingBy: string | null;
  cardReadyAt: string | null;
  cardReadyBy: string | null;
  collectionOfficeId: string | null;
  collectionInstructions: string | null;
  collectionConfirmedAt: string | null;
  collectionConfirmedBy: string | null;
  collectedAt: string | null;
  collectedBy: string | null;
  photoDocumentId: string | null;
  photoStoragePath: string | null;
  photoOriginalName: string | null;
  photoMimeType: string | null;
  photoSizeBytes: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface DuplicateQueueCase {
  id: string;
  status: "open" | "confirmed_duplicate" | "false_match" | "verification_requested" | "escalated";
  confidence: "low" | "medium" | "high";
  score: number;
  createdAt: string;
  updatedAt: string;
  application: Application;
  matches: Array<{ application: Application; confidence: "low" | "medium" | "high"; score: number; reasons: string[] }>;
  reviews: Array<{ action: string; comment: string; reviewerName: string; createdAt: string }>;
}

export interface DocumentRecord {
  id: string;
  applicationId: string;
  userId: string;
  docType: string;
  originalName: string;
  storagePath: string;
  mimeType: string;
  sizeBytes: number;
  checksum: string | null;
  isActive: boolean;
  createdAt: string;
  content?: Buffer;
}

export interface ApplicationEvent {
  id: string;
  applicationId: string;
  fromStatus: ApplicationStatus | null;
  toStatus: ApplicationStatus;
  actorId: string | null;
  note: string | null;
  createdAt: string;
}

export interface Office {
  id: string;
  name: string;
  district: string;
  region: string;
  address: string;
  phone: string | null;
  openingHours: string | null;
}

export interface Notification {
  id: string;
  userId: string;
  applicationId: string | null;
  title: string;
  body: string;
  channel: "in_app" | "sms" | "email" | "whatsapp";
  isRead: boolean;
  createdAt: string;
}

/** A prototype delivery record. Nothing here is sent to an external gateway. */
export interface NotificationOutbox {
  id: string;
  userId: string;
  applicationId: string | null;
  channel: "email" | "whatsapp" | "sms";
  recipient: string;
  title: string;
  body: string;
  status: "queued_not_sent";
  createdAt: string;
}

export const WHATSAPP_MESSAGE_STATUSES = ["queued", "sent", "delivered", "failed"] as const;
export type WhatsappMessageStatus = (typeof WHATSAPP_MESSAGE_STATUSES)[number];

/**
 * Delivery record for the official WhatsApp Business Cloud API. A record is
 * stored before a send is attempted so failures can be shown to staff and
 * retried without duplicating an already-delivered message.
 */
export interface WhatsappMessage {
  id: string;
  userId: string;
  applicationId: string;
  purpose: string;
  recipient: string;
  templateName: string;
  templateLanguage: string;
  bodyPreview: string;
  status: WhatsappMessageStatus;
  providerMessageId: string | null;
  error: string | null;
  attempts: number;
  createdAt: string;
  updatedAt: string;
  sentAt: string | null;
  deliveredAt: string | null;
}

export interface OverseasArrangement {
  id: string;
  country: string;
  locationName: string;
  locationType: string;
  appointmentAvailability: string;
  verificationInstructions: string;
  collectionInstructions: string;
  isActive: boolean;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLog {
  id: string;
  actorId: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  detail: string | null;
  createdAt: string;
}

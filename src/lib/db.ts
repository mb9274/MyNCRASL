import { Pool, type PoolClient, type QueryResultRow } from "pg";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import type {
  Application, ApplicationEvent, ApplicationStatus, AuditLog, DocumentRecord,
  Language, Notification, NotificationOutbox, Office, OverseasArrangement, Role, User,
  WhatsappMessage, WhatsappMessageStatus,
} from "./types";
import { canTransitionStatus } from "./id-card";

let sqliteDb: DatabaseSync | null = null;
// SQLite is a local development/test fallback only. Vercel functions have an
// ephemeral, read-only application filesystem, so production must use Neon.
if (!process.env.DATABASE_URL && process.env.NODE_ENV !== "production") {
  const dataDir = path.join(process.cwd(), "data");
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
  const configuredPath = process.env.MYNCRA_DB_PATH
    ? path.resolve(process.cwd(), process.env.MYNCRA_DB_PATH)
    : null;
  const defaultDbPath = path.join(dataDir, "myncra.db");
  const legacyDbPath = path.join(dataDir, "myncra.sqlite");
  const sqlitePath = configuredPath ?? (fs.existsSync(defaultDbPath) ? defaultDbPath : legacyDbPath);
  sqliteDb = new DatabaseSync(sqlitePath);
  sqliteDb.exec("PRAGMA journal_mode = WAL;");
  sqliteDb.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, phone TEXT NOT NULL UNIQUE, email TEXT UNIQUE, full_name TEXT NOT NULL,
      country_of_residence TEXT, password_hash TEXT NOT NULL, preferred_language TEXT NOT NULL DEFAULT 'en',
      role TEXT NOT NULL DEFAULT 'citizen', is_verified INTEGER NOT NULL DEFAULT 0,
      email_verified INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS verification_codes (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      purpose TEXT NOT NULL, code_hash TEXT NOT NULL, expires_at TEXT NOT NULL, used_at TEXT, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS offices (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, district TEXT NOT NULL, region TEXT NOT NULL,
      address TEXT NOT NULL, phone TEXT, opening_hours TEXT
    );
    CREATE TABLE IF NOT EXISTS applications (
      id TEXT PRIMARY KEY, reference TEXT NOT NULL UNIQUE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft', form_data TEXT NOT NULL DEFAULT '{}',
      duplicate_status TEXT NOT NULL DEFAULT 'clear', duplicate_matches TEXT NOT NULL DEFAULT '[]', duplicate_review_note TEXT,
      duplicate_reviewed_by TEXT REFERENCES users(id), duplicate_reviewed_at TEXT,
      office_id TEXT REFERENCES offices(id), appointment_at TEXT, submitted_at TEXT, photo_document_id TEXT,
      photo_storage_path TEXT, photo_original_name TEXT, photo_mime_type TEXT, photo_size_bytes INTEGER,
      card_view_enabled INTEGER NOT NULL DEFAULT 0, card_approved_at TEXT, card_approved_by TEXT REFERENCES users(id),
      card_processing_at TEXT, card_processing_by TEXT REFERENCES users(id),
      card_ready_at TEXT, card_ready_by TEXT REFERENCES users(id),
      collection_office_id TEXT REFERENCES offices(id), collection_instructions TEXT,
      collection_confirmed_at TEXT, collection_confirmed_by TEXT REFERENCES users(id),
      collected_at TEXT, collected_by TEXT REFERENCES users(id),
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS duplicate_cases (
      id TEXT PRIMARY KEY, application_id TEXT NOT NULL UNIQUE REFERENCES applications(id) ON DELETE CASCADE,
      confidence TEXT NOT NULL, score REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS duplicate_matches (
      id TEXT PRIMARY KEY, case_id TEXT NOT NULL REFERENCES duplicate_cases(id) ON DELETE CASCADE,
      matched_application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
      confidence TEXT NOT NULL, score REAL NOT NULL,
      reasons TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL, UNIQUE(case_id, matched_application_id)
    );
    CREATE TABLE IF NOT EXISTS duplicate_reviews (
      id TEXT PRIMARY KEY, case_id TEXT NOT NULL REFERENCES duplicate_cases(id) ON DELETE CASCADE,
      action TEXT NOT NULL, comment TEXT NOT NULL, reviewer_id TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS application_events (
      id TEXT PRIMARY KEY, application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
      from_status TEXT, to_status TEXT NOT NULL, actor_id TEXT REFERENCES users(id), note TEXT, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS documents (
      id TEXT PRIMARY KEY, application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, doc_type TEXT NOT NULL, original_name TEXT NOT NULL,
      stored_name TEXT NOT NULL, storage_path TEXT, mime_type TEXT NOT NULL, size_bytes INTEGER NOT NULL,
      checksum TEXT, content BLOB, is_active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS appointments (
      id TEXT PRIMARY KEY, application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, office_id TEXT NOT NULL REFERENCES offices(id),
      starts_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'booked', notes TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      application_id TEXT REFERENCES applications(id) ON DELETE CASCADE, title TEXT NOT NULL, body TEXT NOT NULL,
      channel TEXT NOT NULL DEFAULT 'in_app', is_read INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY, actor_id TEXT REFERENCES users(id), action TEXT NOT NULL,
      target_type TEXT, target_id TEXT, detail TEXT, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS notification_outbox (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      application_id TEXT REFERENCES applications(id) ON DELETE CASCADE, channel TEXT NOT NULL, recipient TEXT NOT NULL,
      title TEXT NOT NULL, body TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'queued_not_sent', created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS whatsapp_messages (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
      purpose TEXT NOT NULL,
      recipient TEXT NOT NULL,
      template_name TEXT NOT NULL,
      template_language TEXT NOT NULL,
      body_preview TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued',
      provider_message_id TEXT,
      error TEXT,
      attempts INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      sent_at TEXT,
      delivered_at TEXT,
      UNIQUE(application_id, purpose)
    );
    CREATE TABLE IF NOT EXISTS overseas_arrangements (
      id TEXT PRIMARY KEY, country TEXT NOT NULL, location_name TEXT NOT NULL, location_type TEXT NOT NULL,
      appointment_availability TEXT NOT NULL, verification_instructions TEXT NOT NULL, collection_instructions TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1, updated_by TEXT REFERENCES users(id), created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS voice_messages (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      application_id TEXT REFERENCES applications(id) ON DELETE CASCADE, direction TEXT NOT NULL,
      source_language TEXT NOT NULL, target_language TEXT NOT NULL, transcript TEXT NOT NULL, translated_text TEXT NOT NULL,
      confidence REAL NOT NULL, needs_human INTEGER NOT NULL DEFAULT 0, audio_path TEXT, created_at TEXT NOT NULL
    );
  `);
  // Older local SQLite files were created before duplicate-review columns
  // existed. CREATE TABLE IF NOT EXISTS cannot add them, so upgrade in place.
  const existingApplicationColumns = new Set(
    (sqliteDb.prepare("PRAGMA table_info(applications)").all() as { name: string }[]).map((column) => column.name),
  );
  const applicationColumnUpgrades: [string, string][] = [
    ["duplicate_status", "TEXT NOT NULL DEFAULT 'clear'"],
    ["duplicate_matches", "TEXT NOT NULL DEFAULT '[]'"],
    ["duplicate_review_note", "TEXT"],
    ["duplicate_reviewed_by", "TEXT"],
    ["duplicate_reviewed_at", "TEXT"],
    ["card_view_enabled", "INTEGER NOT NULL DEFAULT 0"],
    ["card_approved_at", "TEXT"],
    ["card_approved_by", "TEXT"],
    ["card_processing_at", "TEXT"],
    ["card_processing_by", "TEXT"],
    ["card_ready_at", "TEXT"],
    ["card_ready_by", "TEXT"],
    ["collection_office_id", "TEXT"],
    ["collection_instructions", "TEXT"],
    ["collection_confirmed_at", "TEXT"],
    ["collection_confirmed_by", "TEXT"],
    ["collected_at", "TEXT"],
    ["collected_by", "TEXT"],
  ];
  for (const [column, definition] of applicationColumnUpgrades) {
    if (!existingApplicationColumns.has(column)) {
      sqliteDb.exec(`ALTER TABLE applications ADD COLUMN ${column} ${definition}`);
    }
  }
  sqliteDb.exec("UPDATE applications SET card_view_enabled=1 WHERE status IN ('approved','card_processing','ready_for_collection','completed')");
  const officeCount = sqliteDb.prepare("SELECT count(*) as cnt FROM offices").get() as { cnt: number };
  if (officeCount.cnt === 0) {
    sqliteDb.exec(`
      INSERT INTO offices(id,name,district,region,address,phone,opening_hours) VALUES
      ('office-freetown','Freetown National Registration Centre','Freetown','Western Area','13 Mahdi Lane, Freetown','+232 22 224 991','Mon-Fri 08:00-16:00'),
      ('office-boom','Boom District Registration Office','Boom','Southern','Boom Town, Boom District',NULL,'Mon-Fri 08:30-15:30'),
      ('office-kenema','Kenema District Registration Office','Kenema','Eastern','Kenema Town, Kenema District',NULL,'Mon-Fri 08:30-15:30'),
      ('office-makeni','Makeni District Registration Office','Makeni','Northern','Makeni Town, Bombali District',NULL,'Mon-Fri 08:30-15:30'),
      ('office-kabala','Kabala District Registration Office','Kabala','Northern','Kabala Town, Koinadugu District',NULL,'Mon-Fri 08:30-15:30');
    `);
  }
}

const globalForDb = globalThis as unknown as { myNcraPool?: Pool };
export const pool = globalForDb.myNcraPool ?? new Pool({ connectionString: process.env.DATABASE_URL || "postgresql://placeholder", max: 5 });
if (process.env.NODE_ENV !== "production") globalForDb.myNcraPool = pool;

export function now(): string { return new Date().toISOString(); }
export function newId(prefix = ""): string {
  const id = globalThis.crypto.randomUUID();
  return prefix ? `${prefix}_${id}` : id;
}

type Row = QueryResultRow & Record<string, unknown>;
async function query<T extends QueryResultRow = QueryResultRow>(sql: string, values: unknown[] = []) {
  if (sqliteDb) {
    // SQLite uses positional `?` placeholders, so each Postgres `$n` occurrence
    // must get its own value even when the same `$n` is reused (e.g. $9).
    const sqliteValues: SQLInputValue[] = [];
    const sqliteSql = sql
      // Row locks are a PostgreSQL-only concept and SQLite rejects them.
      .replace(/\s+FOR\s+UPDATE\b/gi, "")
      .replace(/\$(\d+)/g, (_match, index: string) => {
        sqliteValues.push(values[Number(index) - 1] as SQLInputValue);
        return "?";
      });
    const trimmed = sqliteSql.trim().toLowerCase();
    if (trimmed.startsWith("select") || trimmed.includes("returning")) {
      const rows = sqliteDb.prepare(sqliteSql).all(...sqliteValues) as T[];
      return { rows, rowCount: rows.length };
    } else {
      const res = sqliteDb.prepare(sqliteSql).run(...sqliteValues);
      return { rows: [], rowCount: res.changes };
    }
  }
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL_MISSING");
  return pool.query<T>(sql, values);
}
async function one<T extends Row>(sql: string, values: unknown[] = []): Promise<T | null> {
  const result = await query<T>(sql, values);
  return result.rows[0] ?? null;
}
async function many<T extends Row>(sql: string, values: unknown[] = []): Promise<T[]> {
  return (await query<T>(sql, values)).rows;
}
async function inTransaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  if (sqliteDb) {
    sqliteDb.exec("BEGIN TRANSACTION;");
    try {
      const client = {
        query: async (s: string, v: unknown[] = []) => query(s, v)
      } as unknown as PoolClient;
      const value = await work(client);
      sqliteDb.exec("COMMIT;");
      return value;
    } catch (error) {
      sqliteDb.exec("ROLLBACK;");
      throw error;
    }
  }
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL_MISSING");
  const client = await pool.connect();
  try { await client.query("BEGIN"); const value = await work(client); await client.query("COMMIT"); return value; }
  catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
}

type UserWithHash = User & { passwordHash: string };
function toUser(r: Row): UserWithHash {
  return { id: String(r.id), phone: String(r.phone), email: r.email ? String(r.email) : null,
    fullName: String(r.full_name), countryOfResidence: r.country_of_residence ? String(r.country_of_residence) : null,
    passwordHash: String(r.password_hash), preferredLanguage: r.preferred_language as Language,
    role: r.role as Role, isVerified: Number(r.is_verified) === 1, emailVerified: Number(r.email_verified ?? 0) === 1,
    createdAt: String(r.created_at), updatedAt: String(r.updated_at) };
}
export async function findUserById(id: string): Promise<UserWithHash | null> { const r = await one("SELECT * FROM users WHERE id=$1", [id]); return r && toUser(r); }
export async function findUserByPhone(phone: string): Promise<UserWithHash | null> { const r = await one("SELECT * FROM users WHERE phone=$1", [phone]); return r && toUser(r); }
export async function findUserByEmail(email: string): Promise<UserWithHash | null> { const r = await one("SELECT * FROM users WHERE lower(email)=lower($1)", [email]); return r && toUser(r); }
export async function createUser(input: { phone: string; email: string | null; fullName: string; countryOfResidence?: string | null; passwordHash: string; preferredLanguage: Language; role?: Role }): Promise<UserWithHash> {
  const id = newId("usr"), stamp = now();
  await query(`INSERT INTO users(id,phone,email,full_name,country_of_residence,password_hash,preferred_language,role,is_verified,email_verified,created_at,updated_at)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,0,0,$9,$9)`, [id,input.phone,input.email,input.fullName,input.countryOfResidence ?? null,input.passwordHash,input.preferredLanguage,input.role ?? "citizen",stamp]);
  return (await findUserById(id))!;
}
export async function updateUser(id: string, changes: Partial<Pick<User,"fullName"|"email"|"countryOfResidence"|"preferredLanguage"|"isVerified"|"emailVerified">>): Promise<User | null> {
  const cols: string[] = [], vals: unknown[] = [];
  const add = (col: string, value: unknown) => { vals.push(value); cols.push(`${col}=$${vals.length}`); };
  if (changes.fullName !== undefined) add("full_name",changes.fullName);
  if (changes.email !== undefined) add("email",changes.email);
  if (changes.countryOfResidence !== undefined) add("country_of_residence",changes.countryOfResidence);
  if (changes.preferredLanguage !== undefined) add("preferred_language",changes.preferredLanguage);
  if (changes.isVerified !== undefined) add("is_verified",changes.isVerified ? 1 : 0);
  if (changes.emailVerified !== undefined) add("email_verified",changes.emailVerified ? 1 : 0);
  if (cols.length) { add("updated_at",now()); vals.push(id); await query(`UPDATE users SET ${cols.join(",")} WHERE id=$${vals.length}`,vals); }
  const r = await findUserById(id); if (!r) return null;
  const {passwordHash: _hash,...user} = r; return user;
}

export async function createSession(userId: string, tokenHash: string, expiresAt: string): Promise<void> { await query("INSERT INTO sessions(id,user_id,token_hash,expires_at,created_at) VALUES($1,$2,$3,$4,$5)",[newId("ses"),userId,tokenHash,expiresAt,now()]); }
export async function findSessionByTokenHash(tokenHash: string): Promise<{user_id:string;expires_at:string}|null> { return await one("SELECT user_id,expires_at FROM sessions WHERE token_hash=$1",[tokenHash]) as {user_id:string;expires_at:string}|null; }
export async function deleteSessionByTokenHash(tokenHash: string): Promise<void> { await query("DELETE FROM sessions WHERE token_hash=$1",[tokenHash]); }
export async function deleteExpiredSessions(): Promise<void> { await query("DELETE FROM sessions WHERE expires_at<$1",[now()]); }
export async function saveVerificationCode(userId:string,purpose:string,codeHash:string,expiresAt:string):Promise<void> { await query("INSERT INTO verification_codes(id,user_id,purpose,code_hash,expires_at,created_at) VALUES($1,$2,$3,$4,$5,$6)",[newId("vcode"),userId,purpose,codeHash,expiresAt,now()]); }
export async function findVerificationCode(userId:string,purpose:string,codeHash:string):Promise<{id:string;expires_at:string}|null> { return await one("SELECT id,expires_at FROM verification_codes WHERE user_id=$1 AND purpose=$2 AND code_hash=$3 AND used_at IS NULL ORDER BY created_at DESC LIMIT 1",[userId,purpose,codeHash]) as {id:string;expires_at:string}|null; }
export async function markVerificationCodeUsed(id:string):Promise<void> { await query("UPDATE verification_codes SET used_at=$1 WHERE id=$2",[now(),id]); }

function toApplication(r: Row): Application { return { id:String(r.id),reference:String(r.reference),userId:String(r.user_id),type:String(r.type),status:r.status as ApplicationStatus,
  formData:(typeof r.form_data === "string" ? JSON.parse(r.form_data) : r.form_data ?? {}) as Record<string,unknown>, duplicateStatus:(r.duplicate_status ? String(r.duplicate_status) : "clear") as Application["duplicateStatus"], duplicateMatches:(typeof r.duplicate_matches === "string" ? JSON.parse(r.duplicate_matches) : r.duplicate_matches ?? []) as Application["duplicateMatches"], duplicateReviewNote:r.duplicate_review_note ? String(r.duplicate_review_note) : null, duplicateReviewedBy:r.duplicate_reviewed_by ? String(r.duplicate_reviewed_by) : null, duplicateReviewedAt:r.duplicate_reviewed_at ? String(r.duplicate_reviewed_at) : null, officeId:r.office_id ? String(r.office_id) : null,
  appointmentAt:r.appointment_at ? String(r.appointment_at) : null, submittedAt:r.submitted_at ? String(r.submitted_at) : null,
  cardViewEnabled:Number(r.card_view_enabled ?? 0)===1, cardApprovedAt:r.card_approved_at ? String(r.card_approved_at) : null, cardApprovedBy:r.card_approved_by ? String(r.card_approved_by) : null,
  cardProcessingAt:r.card_processing_at ? String(r.card_processing_at) : null, cardProcessingBy:r.card_processing_by ? String(r.card_processing_by) : null,
  cardReadyAt:r.card_ready_at ? String(r.card_ready_at) : null, cardReadyBy:r.card_ready_by ? String(r.card_ready_by) : null,
  collectionOfficeId:r.collection_office_id ? String(r.collection_office_id) : null, collectionInstructions:r.collection_instructions ? String(r.collection_instructions) : null,
  collectionConfirmedAt:r.collection_confirmed_at ? String(r.collection_confirmed_at) : null, collectionConfirmedBy:r.collection_confirmed_by ? String(r.collection_confirmed_by) : null,
  collectedAt:r.collected_at ? String(r.collected_at) : null, collectedBy:r.collected_by ? String(r.collected_by) : null,
  photoDocumentId:r.photo_document_id ? String(r.photo_document_id) : null, photoStoragePath:r.photo_storage_path ? String(r.photo_storage_path) : null,
  photoOriginalName:r.photo_original_name ? String(r.photo_original_name) : null, photoMimeType:r.photo_mime_type ? String(r.photo_mime_type) : null,
  photoSizeBytes:r.photo_size_bytes == null ? null : Number(r.photo_size_bytes),createdAt:String(r.created_at),updatedAt:String(r.updated_at) }; }
function toDoc(r: Row, content = false): DocumentRecord { const d:DocumentRecord={id:String(r.id),applicationId:String(r.application_id),userId:String(r.user_id),docType:String(r.doc_type),originalName:String(r.original_name),storagePath:String(r.storage_path??""),mimeType:String(r.mime_type),sizeBytes:Number(r.size_bytes),checksum:r.checksum?String(r.checksum):null,isActive:Number(r.is_active??1)===1,createdAt:String(r.created_at)}; if(content)d.content=r.content?Buffer.from(r.content as Uint8Array):Buffer.alloc(0); return d; }
function toArrangement(r:Row):OverseasArrangement{return{id:String(r.id),country:String(r.country),locationName:String(r.location_name),locationType:String(r.location_type),appointmentAvailability:String(r.appointment_availability),verificationInstructions:String(r.verification_instructions),collectionInstructions:String(r.collection_instructions),isActive:Number(r.is_active)===1,updatedBy:r.updated_by?String(r.updated_by):null,createdAt:String(r.created_at),updatedAt:String(r.updated_at)}}

export async function listOffices():Promise<Office[]>{return (await many("SELECT * FROM offices ORDER BY name")).map(r=>({id:String(r.id),name:String(r.name),district:String(r.district),region:String(r.region),address:String(r.address),phone:r.phone?String(r.phone):null,openingHours:r.opening_hours?String(r.opening_hours):null}))}
export async function findOfficeById(id:string):Promise<Office|null>{const r=await one("SELECT * FROM offices WHERE id=$1",[id]);return r?{id:String(r.id),name:String(r.name),district:String(r.district),region:String(r.region),address:String(r.address),phone:r.phone?String(r.phone):null,openingHours:r.opening_hours?String(r.opening_hours):null}:null}
export async function addNotification(input:{userId:string;applicationId?:string|null;title:string;body:string;channel?:Notification["channel"]}):Promise<Notification>{const id=newId("ntf"),stamp=now();const r=await one("INSERT INTO notifications(id,user_id,application_id,title,body,channel,is_read,created_at) VALUES($1,$2,$3,$4,$5,$6,0,$7) RETURNING *",[id,input.userId,input.applicationId??null,input.title,input.body,input.channel??"in_app",stamp]);return{id:String(r!.id),userId:String(r!.user_id),applicationId:r!.application_id?String(r!.application_id):null,title:String(r!.title),body:String(r!.body),channel:r!.channel as Notification["channel"],isRead:Number(r!.is_read)===1,createdAt:String(r!.created_at)}}
export async function listNotifications(userId:string):Promise<Notification[]>{return (await many("SELECT * FROM notifications WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50",[userId])).map(r=>({id:String(r.id),userId:String(r.user_id),applicationId:r.application_id?String(r.application_id):null,title:String(r.title),body:String(r.body),channel:r.channel as Notification["channel"],isRead:Number(r.is_read)===1,createdAt:String(r.created_at)}))}
export async function markNotificationRead(id:string,userId:string):Promise<boolean>{return ((await query("UPDATE notifications SET is_read=1 WHERE id=$1 AND user_id=$2",[id,userId])).rowCount??0)>0}
export async function addNotificationOutbox(input:{userId:string;applicationId?:string|null;channel:NotificationOutbox["channel"];recipient:string;title:string;body:string}):Promise<NotificationOutbox>{const id=newId("out"),stamp=now();const r=await one("INSERT INTO notification_outbox(id,user_id,application_id,channel,recipient,title,body,status,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,'queued_not_sent',$8) RETURNING *",[id,input.userId,input.applicationId??null,input.channel,input.recipient,input.title,input.body,stamp]);return{id:String(r!.id),userId:String(r!.user_id),applicationId:r!.application_id?String(r!.application_id):null,channel:r!.channel as NotificationOutbox["channel"],recipient:String(r!.recipient),title:String(r!.title),body:String(r!.body),status:"queued_not_sent",createdAt:String(r!.created_at)}}
export async function listNotificationOutbox(userId:string,applicationId?:string):Promise<NotificationOutbox[]>{const rows=applicationId?await many("SELECT * FROM notification_outbox WHERE user_id=$1 AND application_id=$2 ORDER BY created_at DESC LIMIT 50",[userId,applicationId]):await many("SELECT * FROM notification_outbox WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50",[userId]);return rows.map(r=>({id:String(r.id),userId:String(r.user_id),applicationId:r.application_id?String(r.application_id):null,channel:r.channel as NotificationOutbox["channel"],recipient:String(r.recipient),title:String(r.title),body:String(r.body),status:"queued_not_sent",createdAt:String(r.created_at)}))}

export async function listOverseasArrangements(country?:string):Promise<OverseasArrangement[]>{const rows=country?await many("SELECT * FROM overseas_arrangements WHERE is_active=1 AND (country=$1 OR country='All countries') ORDER BY CASE WHEN country=$1 THEN 0 ELSE 1 END,location_name",[country]):await many("SELECT * FROM overseas_arrangements WHERE is_active=1 ORDER BY country,location_name");return rows.map(toArrangement)}
export async function listAllOverseasArrangements():Promise<OverseasArrangement[]>{return (await many("SELECT * FROM overseas_arrangements ORDER BY country,location_name")).map(toArrangement)}
export async function findOverseasArrangement(id:string):Promise<OverseasArrangement|null>{const r=await one("SELECT * FROM overseas_arrangements WHERE id=$1",[id]);return r?toArrangement(r):null}
export async function saveOverseasArrangement(input:{id?:string|null;country:string;locationName:string;locationType:string;appointmentAvailability:string;verificationInstructions:string;collectionInstructions:string;isActive:boolean;updatedBy:string}):Promise<OverseasArrangement>{const stamp=now(),id=input.id??newId("arr");if(input.id){const exists=await findOverseasArrangement(id);if(!exists)throw new Error("NOT_FOUND");await query("UPDATE overseas_arrangements SET country=$1,location_name=$2,location_type=$3,appointment_availability=$4,verification_instructions=$5,collection_instructions=$6,is_active=$7,updated_by=$8,updated_at=$9 WHERE id=$10",[input.country,input.locationName,input.locationType,input.appointmentAvailability,input.verificationInstructions,input.collectionInstructions,input.isActive?1:0,input.updatedBy,stamp,id])}else await query("INSERT INTO overseas_arrangements(id,country,location_name,location_type,appointment_availability,verification_instructions,collection_instructions,is_active,updated_by,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10)",[id,input.country,input.locationName,input.locationType,input.appointmentAvailability,input.verificationInstructions,input.collectionInstructions,input.isActive?1:0,input.updatedBy,stamp]);return(await findOverseasArrangement(id))!}
export async function deactivateOverseasArrangement(id:string,actorId:string):Promise<boolean>{return ((await query("UPDATE overseas_arrangements SET is_active=0,updated_by=$1,updated_at=$2 WHERE id=$3",[actorId,now(),id])).rowCount??0)>0}
export async function addAuditLog(input:{actorId?:string|null;action:string;targetType?:string|null;targetId?:string|null;detail?:string|null}):Promise<void>{await query("INSERT INTO audit_logs(id,actor_id,action,target_type,target_id,detail,created_at) VALUES($1,$2,$3,$4,$5,$6,$7)",[newId("aud"),input.actorId??null,input.action,input.targetType??null,input.targetId??null,input.detail??null,now()])}
export async function listAuditLogs(limit=100):Promise<AuditLog[]>{return (await many("SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT $1",[limit])).map(r=>({id:String(r.id),actorId:r.actor_id?String(r.actor_id):null,action:String(r.action),targetType:r.target_type?String(r.target_type):null,targetId:r.target_id?String(r.target_id):null,detail:r.detail?String(r.detail):null,createdAt:String(r.created_at)}))}

export async function findDraftApplication(userId:string,type="national_id"):Promise<Application|null>{const r=await one("SELECT * FROM applications WHERE user_id=$1 AND type=$2 AND status='draft' ORDER BY updated_at DESC LIMIT 1",[userId,type]);return r?toApplication(r):null}
export async function findApplicationForUser(userId:string,id:string):Promise<Application|null>{const r=await one("SELECT * FROM applications WHERE id=$1 AND user_id=$2",[id,userId]);return r?toApplication(r):null}
export async function findApplicationById(id:string):Promise<Application|null>{const r=await one("SELECT * FROM applications WHERE id=$1",[id]);return r?toApplication(r):null}
export async function listAllApplications():Promise<Application[]>{return (await many("SELECT * FROM applications ORDER BY updated_at DESC")).map(toApplication)}
export async function listApplicationsForUser(userId:string):Promise<Application[]>{return (await many("SELECT * FROM applications WHERE user_id=$1 ORDER BY updated_at DESC",[userId])).map(toApplication)}
async function addApplicationEvent(applicationId:string,from:ApplicationStatus|null,to:ApplicationStatus,actor:string|null,note:string|null,client:PoolClient=pool as unknown as PoolClient):Promise<void>{await client.query("INSERT INTO application_events(id,application_id,from_status,to_status,actor_id,note,created_at) VALUES($1,$2,$3,$4,$5,$6,$7)",[newId("aev"),applicationId,from,to,actor,note,now()])}
export async function createDraftApplication(userId:string,formData:Record<string,unknown>,type="national_id"):Promise<Application>{const id=newId("app"),stamp=now(),reference=`NCRA-${new Date().getFullYear()}-${globalThis.crypto.randomUUID().replaceAll("-","").slice(0,8).toUpperCase()}`;await inTransaction(async c=>{await c.query("INSERT INTO applications(id,reference,user_id,type,status,form_data,created_at,updated_at) VALUES($1,$2,$3,$4,'draft',$5,$6,$6)",[id,reference,userId,type,JSON.stringify(formData),stamp]);await addApplicationEvent(id,null,"draft",userId,"Draft created",c)});return(await findApplicationForUser(userId,id))!}
export async function updateDraftForm(userId:string,id:string,formData:Record<string,unknown>):Promise<Application|null>{const result=await query("UPDATE applications SET form_data=$1,updated_at=$2 WHERE id=$3 AND user_id=$4 AND status='draft'",[JSON.stringify(formData),now(),id,userId]);return (result.rowCount??0)>0?findApplicationForUser(userId,id):null}
export async function listApplicationEvents(userId:string,id:string):Promise<ApplicationEvent[]>{return (await many("SELECT e.* FROM application_events e JOIN applications a ON a.id=e.application_id WHERE e.application_id=$1 AND a.user_id=$2 ORDER BY e.created_at",[id,userId])).map(r=>({id:String(r.id),applicationId:String(r.application_id),fromStatus:r.from_status?r.from_status as ApplicationStatus:null,toStatus:r.to_status as ApplicationStatus,actorId:r.actor_id?String(r.actor_id):null,note:r.note?String(r.note):null,createdAt:String(r.created_at)}))}
export async function listApplicationEventsForStaff(id:string):Promise<ApplicationEvent[]>{return (await many("SELECT * FROM application_events WHERE application_id=$1 ORDER BY created_at",[id])).map(r=>({id:String(r.id),applicationId:String(r.application_id),fromStatus:r.from_status?r.from_status as ApplicationStatus:null,toStatus:r.to_status as ApplicationStatus,actorId:r.actor_id?String(r.actor_id):null,note:r.note?String(r.note):null,createdAt:String(r.created_at)}))}
export async function listSupportingDocumentsForStaff(id:string):Promise<DocumentRecord[]>{return (await many("SELECT * FROM documents WHERE application_id=$1 AND doc_type='supporting_document' AND is_active=1 ORDER BY created_at",[id])).map(r=>toDoc(r))}

export async function saveApplicationPhoto(input:{userId:string;applicationId:string;originalName:string;mimeType:string;sizeBytes:number;storagePath:string;checksum:string;content:Buffer}):Promise<DocumentRecord|null>{return inTransaction(async c=>{const ar=await c.query("SELECT status FROM applications WHERE id=$1 AND user_id=$2 FOR UPDATE",[input.applicationId,input.userId]);if(ar.rows[0]?.status!=="draft")return null;await c.query("UPDATE documents SET is_active=0 WHERE application_id=$1 AND doc_type='passport_photo'",[input.applicationId]);const id=newId("doc"),stamp=now();const r=await c.query("INSERT INTO documents(id,application_id,user_id,doc_type,original_name,stored_name,storage_path,mime_type,size_bytes,checksum,content,is_active,created_at) VALUES($1,$2,$3,'passport_photo',$4,$5,$5,$6,$7,$8,$9,1,$10) RETURNING *",[id,input.applicationId,input.userId,input.originalName,input.storagePath,input.mimeType,input.sizeBytes,input.checksum,input.content,stamp]);await c.query("UPDATE applications SET photo_document_id=$1,photo_storage_path=$2,photo_original_name=$3,photo_mime_type=$4,photo_size_bytes=$5,updated_at=$6 WHERE id=$7 AND user_id=$8",[id,input.storagePath,input.originalName,input.mimeType,input.sizeBytes,stamp,input.applicationId,input.userId]);return toDoc(r.rows[0])})}
export async function getApplicationPhoto(userId:string,id:string):Promise<DocumentRecord|null>{const r=await one("SELECT d.* FROM documents d JOIN applications a ON a.id=d.application_id WHERE d.application_id=$1 AND a.user_id=$2 AND d.doc_type='passport_photo' AND d.is_active=1 ORDER BY d.created_at DESC LIMIT 1",[id,userId]);return r?toDoc(r,true):null}
export async function getApplicationPhotoForStaff(id:string):Promise<DocumentRecord|null>{const r=await one("SELECT d.* FROM documents d WHERE d.application_id=$1 AND d.doc_type='passport_photo' AND d.is_active=1 ORDER BY d.created_at DESC LIMIT 1",[id]);return r?toDoc(r,true):null}
export async function removeApplicationPhoto(userId:string,id:string):Promise<boolean>{return inTransaction(async c=>{const a=await c.query("SELECT status FROM applications WHERE id=$1 AND user_id=$2 FOR UPDATE",[id,userId]);if(a.rows[0]?.status!=="draft")return false;const r=await c.query("UPDATE documents SET is_active=0 WHERE application_id=$1 AND user_id=$2 AND doc_type='passport_photo' AND is_active=1",[id,userId]);await c.query("UPDATE applications SET photo_document_id=NULL,photo_storage_path=NULL,photo_original_name=NULL,photo_mime_type=NULL,photo_size_bytes=NULL,updated_at=$1 WHERE id=$2 AND user_id=$3",[now(),id,userId]);return (r.rowCount??0)>0})}
export const SUPPORTING_DOCUMENT_TYPES=["application/pdf","image/jpeg","image/jpg","image/png"] as const;
export async function saveSupportingDocument(input:{userId:string;applicationId:string;originalName:string;mimeType:string;sizeBytes:number;storagePath:string;checksum:string;content:Buffer}):Promise<DocumentRecord|null>{const a=await findApplicationForUser(input.userId,input.applicationId);if(!a||a.status!=="draft")return null;const r=await one("INSERT INTO documents(id,application_id,user_id,doc_type,original_name,stored_name,storage_path,mime_type,size_bytes,checksum,content,is_active,created_at) VALUES($1,$2,$3,'supporting_document',$4,$5,$5,$6,$7,$8,$9,1,$10) RETURNING *",[newId("doc"),input.applicationId,input.userId,input.originalName,input.storagePath,input.mimeType,input.sizeBytes,input.checksum,input.content,now()]);await addAuditLog({actorId:input.userId,action:"document.uploaded",targetType:"application",targetId:input.applicationId,detail:`supporting_document=${r!.id}`});return toDoc(r!)}
export async function listSupportingDocuments(userId:string,id:string):Promise<DocumentRecord[]>{return (await many("SELECT d.* FROM documents d JOIN applications a ON a.id=d.application_id WHERE d.application_id=$1 AND a.user_id=$2 AND d.doc_type='supporting_document' AND d.is_active=1 ORDER BY d.created_at",[id,userId])).map(r=>toDoc(r))}
export async function getSupportingDocument(userId:string,id:string,docId:string):Promise<DocumentRecord|null>{const r=await one("SELECT d.* FROM documents d JOIN applications a ON a.id=d.application_id WHERE d.application_id=$1 AND d.user_id=$2 AND a.user_id=$2 AND d.id=$3 AND d.doc_type='supporting_document' AND d.is_active=1",[id,userId,docId]);return r?toDoc(r,true):null}
export async function getSupportingDocumentForStaff(id:string,docId:string):Promise<DocumentRecord|null>{const r=await one("SELECT d.* FROM documents d JOIN applications a ON a.id=d.application_id WHERE d.application_id=$1 AND d.id=$2 AND d.doc_type='supporting_document' AND d.is_active=1",[id,docId]);return r?toDoc(r,true):null}
export async function removeSupportingDocument(userId:string,id:string,docId:string):Promise<boolean>{const a=await findApplicationForUser(userId,id);if(!a||a.status!=="draft")return false;return ((await query("UPDATE documents SET is_active=0 WHERE id=$1 AND application_id=$2 AND user_id=$3 AND doc_type='supporting_document' AND is_active=1",[docId,id,userId])).rowCount??0)>0}

async function queuePrototypeMessages(userId:string,a:Application,title:string):Promise<void>{const user=await findUserById(userId),body=`${title}: application ${a.reference}. This is a queued prototype email; nothing was delivered.`;if(user?.email)await addNotificationOutbox({userId,applicationId:a.id,channel:"email",recipient:user.email,title,body})}
function normIdentity(value:unknown):string{return typeof value==="string"?value.normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]/g,""):""}
function similarity(a:string,b:string):number{if(!a||!b)return 0;if(a===b)return 1;if(Math.min(a.length,b.length)<3)return 0;let previous=Array.from({length:b.length+1},(_,i)=>i);for(let i=1;i<=a.length;i++){const row=[i];for(let j=1;j<=b.length;j++)row[j]=Math.min(row[j-1]+1,previous[j]+1,previous[j-1]+(a[i-1]===b[j-1]?0:1));previous=row}return 1-previous[b.length]/Math.max(a.length,b.length)}
type DuplicateCandidate={applicationId:string;reference:string;reasons:string[];confidence:"low"|"medium"|"high";score:number};
async function findDuplicateMatches(client:PoolClient, applicationId:string, formData:Record<string,unknown>):Promise<DuplicateCandidate[]>{
  const candidates=await client.query("SELECT a.id,a.reference,a.form_data FROM applications a WHERE a.id<>$1 AND a.status<>'draft'",[applicationId]);
  const documentRows=await client.query("SELECT application_id,checksum FROM documents WHERE is_active=1 AND checksum IS NOT NULL");
  const checksumsByApplication=new Map<string,string[]>();
  for(const document of documentRows.rows){const applicationKey=String(document.application_id);const list=checksumsByApplication.get(applicationKey)??[];list.push(String(document.checksum));checksumsByApplication.set(applicationKey,list);}
  const ownDocs=await client.query("SELECT DISTINCT checksum FROM documents WHERE application_id=$1 AND is_active=1 AND checksum IS NOT NULL",[applicationId]);
  const ownChecksums=new Set(ownDocs.rows.map((r)=>String(r.checksum)));
  return candidates.rows.flatMap((row)=>{const data=(typeof row.form_data==="string"?JSON.parse(row.form_data):row.form_data??{}) as Record<string,unknown>;const reasons:string[]=[];let score=0;
    const nameScore=similarity(normIdentity(formData.fullName),normIdentity(data.fullName));
    if(nameScore>=0.72){score+=0.30*nameScore;reasons.push(nameScore===1?"Full name matches":"Full name is similar")}
    const dob=normIdentity(formData.dateOfBirth),otherDob=normIdentity(data.dateOfBirth);if(dob&&dob===otherDob){score+=0.30;reasons.push("Date of birth matches")}
    const phone=normIdentity(formData.phone),otherPhone=normIdentity(data.phone);if(phone&&otherPhone&&phone===otherPhone){score+=0.20;reasons.push("Phone number matches")}
    const email=normIdentity(formData.email),otherEmail=normIdentity(data.email);if(email&&otherEmail&&email===otherEmail){score+=0.20;reasons.push("Email address matches")}
    const existingId=normIdentity(formData.existingIdNumber),otherId=normIdentity(data.existingIdNumber);if(existingId&&existingId===otherId){score+=0.55;reasons.push("Existing ID number matches")}
    if((checksumsByApplication.get(String(row.id))??[]).some((checksum)=>ownChecksums.has(checksum))){score+=0.55;reasons.push("Identical uploaded document")}
    if(score<0.20)return[];score=Math.min(score,1);const confidence:DuplicateCandidate["confidence"]=score>=0.75?"high":score>=0.45?"medium":"low";return[{applicationId:String(row.id),reference:String(row.reference),reasons,score,confidence}];
  }).sort((a,b)=>b.score-a.score);
}
export async function submitApplication(userId:string,id:string,formData:Record<string,unknown>):Promise<Application|null>{const result=await inTransaction(async c=>{const cur=await c.query("SELECT * FROM applications WHERE id=$1 AND user_id=$2 FOR UPDATE",[id,userId]);if(!cur.rows[0])return null;const current=toApplication(cur.rows[0]);if(current.status!=="draft")return current;const stamp=now();await c.query("UPDATE applications SET form_data=$1,status='submitted',submitted_at=$2,updated_at=$2 WHERE id=$3 AND user_id=$4",[JSON.stringify(formData),stamp,id,userId]);const matches=await findDuplicateMatches(c,id,formData);if(matches.length){const score=matches[0].score,confidence=matches[0].confidence,caseId=newId("dup");await c.query("INSERT INTO duplicate_cases(id,application_id,confidence,score,status,created_at,updated_at) VALUES($1,$2,$3,$4,'open',$5,$5) ON CONFLICT(application_id) DO NOTHING",[caseId,id,confidence,score,stamp]);const caseRow=await c.query("SELECT id FROM duplicate_cases WHERE application_id=$1",[id]);const actualCaseId=String(caseRow.rows[0].id);for(const match of matches)await c.query("INSERT INTO duplicate_matches(id,case_id,matched_application_id,confidence,score,reasons,created_at) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(case_id,matched_application_id) DO NOTHING",[newId("dpm"),actualCaseId,match.applicationId,match.confidence,match.score,JSON.stringify(match.reasons),stamp]);await c.query("UPDATE applications SET duplicate_status='flagged',duplicate_matches=$1 WHERE id=$2",[JSON.stringify(matches),id]);const staff=await c.query("SELECT id FROM users WHERE role IN ('staff','admin')");for(const recipient of staff.rows)await c.query("INSERT INTO notifications(id,user_id,application_id,title,body,channel,is_read,created_at) SELECT $1,$2,$3,$4,$5,'in_app',0,$6 WHERE NOT EXISTS(SELECT 1 FROM notifications WHERE user_id=$2 AND application_id=$3 AND title=$4)",[newId("ntf"),recipient.id,id,"Possible duplicate application detected",`Application ${current.reference} has a possible duplicate (${confidence} confidence). Review the duplicate queue.`,stamp]);}
    await addApplicationEvent(id,"draft","submitted",userId,"Test application submitted in prototype",c);return toApplication((await c.query("SELECT * FROM applications WHERE id=$1",[id])).rows[0])});if(!result||result.status!=="submitted")return result;await addNotification({userId,applicationId:id,title:"Test application submitted",body:`Your application ${result.reference} was received in this prototype. It has not been sent to NCRA.`});await queuePrototypeMessages(userId,result,"Test application submitted");await addAuditLog({actorId:userId,action:"application.submitted",targetType:"application",targetId:id,detail:`reference=${result.reference} (prototype, not sent to NCRA)`});return result}
export type DuplicateAction="confirmed_duplicate"|"false_match"|"verification_requested"|"escalated";
export async function reviewApplicationDuplicate(id:string,input:{action:DuplicateAction;comment:string;actorId:string}):Promise<boolean>{return inTransaction(async c=>{const found=await c.query("SELECT dc.id FROM duplicate_cases dc WHERE dc.application_id=$1 FOR UPDATE",[id]);if(!found.rows[0])return false;const caseId=String(found.rows[0].id),stamp=now();await c.query("UPDATE duplicate_cases SET status=$1,updated_at=$2 WHERE id=$3",[input.action,stamp,caseId]);await c.query("INSERT INTO duplicate_reviews(id,case_id,action,comment,reviewer_id,created_at) VALUES($1,$2,$3,$4,$5,$6)",[newId("dpr"),caseId,input.action,input.comment,input.actorId,stamp]);const appStatus=input.action==="false_match"?"reviewed_clear":input.action;await c.query("UPDATE applications SET duplicate_status=$1,duplicate_review_note=$2,duplicate_reviewed_by=$3,duplicate_reviewed_at=$4,updated_at=$4 WHERE id=$5",[appStatus,input.comment,input.actorId,stamp,id]);await c.query("INSERT INTO audit_logs(id,actor_id,action,target_type,target_id,detail,created_at) VALUES($1,$2,$3,'application',$4,$5,$6)",[newId("aud"),input.actorId,`application.duplicate_${input.action}`,id,input.comment,stamp]);if(input.action==="verification_requested"||input.action==="escalated"){const recipients=await c.query(input.action==="escalated"?"SELECT id FROM users WHERE role='admin'":"SELECT id FROM users WHERE role IN ('staff','admin')");for(const recipient of recipients.rows)await c.query("INSERT INTO notifications(id,user_id,application_id,title,body,channel,is_read,created_at) SELECT $1,$2,$3,$4,$5,'in_app',0,$6 WHERE NOT EXISTS(SELECT 1 FROM notifications WHERE user_id=$2 AND application_id=$3 AND title=$4)",[newId("ntf"),recipient.id,id,input.action==="escalated"?"Duplicate case escalated":"Further verification requested",input.comment,stamp]);}return true})}
function duplicateCaseApplication(row:Row):Application{const application=toApplication(row),keys=["fullName","dateOfBirth","phone","email","existingIdNumber","placeOfBirth","countryOfBirth","nationality"];return{...application,userId:"",formData:Object.fromEntries(keys.filter((key)=>application.formData[key]!==undefined).map((key)=>[key,application.formData[key]])),photoStoragePath:null,photoOriginalName:null,photoMimeType:null,photoSizeBytes:null,photoDocumentId:null}}
export async function listDuplicateCases(includeEscalated=true):Promise<import("./types").DuplicateQueueCase[]>{const rows=await many(`SELECT dc.id AS case_id,dc.status AS case_status,dc.confidence AS case_confidence,dc.score AS case_score,dc.created_at AS case_created,dc.updated_at AS case_updated,a.*,u.full_name AS applicant_name FROM duplicate_cases dc JOIN applications a ON a.id=dc.application_id JOIN users u ON u.id=a.user_id ${includeEscalated?"":"WHERE dc.status <> 'escalated'"} ORDER BY dc.updated_at DESC`);const results=[] as import("./types").DuplicateQueueCase[];for(const row of rows){const caseId=String(row.case_id),matches=await many("SELECT dm.confidence AS match_confidence,dm.score AS match_score,dm.reasons AS match_reasons,a.*,u.full_name AS applicant_name FROM duplicate_matches dm JOIN applications a ON a.id=dm.matched_application_id JOIN users u ON u.id=a.user_id WHERE dm.case_id=$1 ORDER BY dm.score DESC",[caseId]);const reviews=await many("SELECT dr.action,dr.comment,dr.created_at,u.full_name AS reviewer_name FROM duplicate_reviews dr JOIN users u ON u.id=dr.reviewer_id WHERE dr.case_id=$1 ORDER BY dr.created_at DESC",[caseId]);results.push({id:caseId,status:String(row.case_status) as import("./types").DuplicateQueueCase["status"],confidence:String(row.case_confidence) as "low"|"medium"|"high",score:Number(row.case_score),createdAt:String(row.case_created),updatedAt:String(row.case_updated),application:duplicateCaseApplication(row),matches:matches.map((match)=>({application:duplicateCaseApplication(match),confidence:String(match.match_confidence) as "low"|"medium"|"high",score:Number(match.match_score),reasons:(typeof match.match_reasons==="string"?JSON.parse(match.match_reasons):match.match_reasons??[]) as string[]})),reviews:reviews.map((review)=>({action:String(review.action),comment:String(review.comment),reviewerName:String(review.reviewer_name),createdAt:String(review.created_at)}))})}return results}
export async function countUnreadNotifications(userId:string):Promise<number>{const row=await one("SELECT count(*) AS count FROM notifications WHERE user_id=$1 AND is_read=0",[userId]);return Number(row?.count??0)}
export type ApplicationStatusUpdateInput = {
  status: ApplicationStatus;
  note: string;
  actorId: string;
  collectionOfficeId?: string | null;
  collectionInstructions?: string | null;
};

export type ApplicationStatusUpdateResult = {
  application: Application;
  previousStatus: ApplicationStatus;
  changed: boolean;
};

export async function setApplicationStatusAsAdmin(id:string,input:ApplicationStatusUpdateInput):Promise<ApplicationStatusUpdateResult|null>{
  const result=await inTransaction(async c=>{
    const selected=await c.query("SELECT * FROM applications WHERE id=$1 FOR UPDATE",[id]);
    if(!selected.rows[0])return null;
    const current=toApplication(selected.rows[0]);
    const changed=input.status!==current.status;
    if(changed&&!canTransitionStatus(current.status,input.status))throw new Error("INVALID_STATUS_TRANSITION");

    const stamp=now();
    const nextOfficeId=input.collectionOfficeId!==undefined?input.collectionOfficeId:current.collectionOfficeId;
    const nextInstructions=input.collectionInstructions!==undefined?input.collectionInstructions:current.collectionInstructions;
    const detailsChanged=nextOfficeId!==current.collectionOfficeId||nextInstructions!==current.collectionInstructions;
    if(!changed&&!detailsChanged)return{application:current,previousStatus:current.status,changed:false};

    const updates:string[]=[];const values:unknown[]=[];
    const add=(sql:string,value:unknown)=>{values.push(value);updates.push(sql.replace("?",`$${values.length}`));};
    if(changed){
      add("status=?",input.status);
      if(input.status==="approved"){updates.push("card_view_enabled=1");add("card_approved_at=?",stamp);add("card_approved_by=?",input.actorId)}
      if(input.status==="card_processing"){updates.push("card_view_enabled=1");add("card_processing_at=?",stamp);add("card_processing_by=?",input.actorId)}
      if(input.status==="ready_for_collection"){updates.push("card_view_enabled=1");add("card_ready_at=?",stamp);add("card_ready_by=?",input.actorId);add("collection_confirmed_at=?",stamp);add("collection_confirmed_by=?",input.actorId)}
      if(input.status==="completed"){updates.push("card_view_enabled=1");add("collected_at=?",stamp);add("collected_by=?",input.actorId)}
      if(input.status==="rejected")updates.push("card_view_enabled=0");
    }
    if(nextOfficeId!==current.collectionOfficeId)add("collection_office_id=?",nextOfficeId??null);
    if(nextInstructions!==current.collectionInstructions)add("collection_instructions=?",nextInstructions??null);
    add("updated_at=?",stamp);
    values.push(id);

    await c.query(`UPDATE applications SET ${updates.join(",")} WHERE id=$${values.length}`,values);
    if(changed)await addApplicationEvent(id,current.status,input.status,input.actorId,input.note,c);
    const action=changed?"application.status_changed":"application.collection_details_updated";
    const detail=changed?`${current.status} -> ${input.status} (prototype)${input.note?`; ${input.note}`:""}`:`Collection details updated for ${input.status} (prototype)${input.note?`; ${input.note}`:""}`;
    await c.query("INSERT INTO audit_logs(id,actor_id,action,target_type,target_id,detail,created_at) VALUES($1,$2,$3,'application',$4,$5,$6)",[newId("aud"),input.actorId,action,id,detail,stamp]);
    const updated=await c.query("SELECT * FROM applications WHERE id=$1",[id]);
    return{application:toApplication(updated.rows[0]),previousStatus:current.status,changed};
  });
  if(!result)return null;
  const {application:updated,changed,previousStatus}=result;
  if(changed){
    const info=`Prototype status change: ${input.status.replaceAll("_"," ")}${input.note?` — ${input.note}`:""}`;
    await addNotification({userId:updated.userId,applicationId:id,title:"Application update in prototype",body:info});
    await queuePrototypeMessages(updated.userId,updated,"Application update in prototype");
  }else{
    await addNotification({userId:updated.userId,applicationId:id,title:"Collection details updated in prototype",body:`Your collection details were updated in this prototype. ${input.note}`});
  }
  return{application:updated,previousStatus,changed};
}

function toWhatsappMessage(r:Row):WhatsappMessage{
  return{
    id:String(r.id),userId:String(r.user_id),applicationId:String(r.application_id),purpose:String(r.purpose),
    recipient:String(r.recipient),templateName:String(r.template_name),templateLanguage:String(r.template_language),
    bodyPreview:String(r.body_preview??""),status:String(r.status) as WhatsappMessageStatus,
    providerMessageId:r.provider_message_id?String(r.provider_message_id):null,error:r.error?String(r.error):null,
    attempts:Number(r.attempts??0),createdAt:String(r.created_at),updatedAt:String(r.updated_at),
    sentAt:r.sent_at?String(r.sent_at):null,deliveredAt:r.delivered_at?String(r.delivered_at):null,
  };
}

export async function findWhatsappMessageForApplication(applicationId:string,purpose:string):Promise<WhatsappMessage|null>{
  const r=await one("SELECT * FROM whatsapp_messages WHERE application_id=$1 AND purpose=$2",[applicationId,purpose]);
  return r?toWhatsappMessage(r):null;
}

export async function listWhatsappMessagesForApplication(applicationId:string):Promise<WhatsappMessage[]>{
  return(await many("SELECT * FROM whatsapp_messages WHERE application_id=$1 ORDER BY created_at DESC",[applicationId])).map(toWhatsappMessage);
}

export async function listWhatsappMessages():Promise<WhatsappMessage[]>{
  return(await many("SELECT * FROM whatsapp_messages ORDER BY created_at DESC LIMIT 500")).map(toWhatsappMessage);
}

export async function reserveWhatsappMessage(input:{userId:string;applicationId:string;purpose:string;recipient:string;templateName:string;templateLanguage:string;bodyPreview:string}):Promise<{message:WhatsappMessage;shouldSend:boolean}>{
  return inTransaction(async c=>{
    const stamp=now();
    const inserted=await c.query("INSERT INTO whatsapp_messages(id,user_id,application_id,purpose,recipient,template_name,template_language,body_preview,status,attempts,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,'queued',1,$9,$9) ON CONFLICT(application_id,purpose) DO NOTHING RETURNING *",[newId("wam"),input.userId,input.applicationId,input.purpose,input.recipient,input.templateName,input.templateLanguage,input.bodyPreview,stamp]);
    if(inserted.rows[0])return{message:toWhatsappMessage(inserted.rows[0]),shouldSend:true};

    const existing=await c.query("SELECT * FROM whatsapp_messages WHERE application_id=$1 AND purpose=$2 FOR UPDATE",[input.applicationId,input.purpose]);
    const row=existing.rows[0];
    if(!row)throw new Error("WHATSAPP_RESERVATION_MISSING");
    if(row.status!=="failed")return{message:toWhatsappMessage(row),shouldSend:false};

    // Claim a failed delivery under the row lock. Concurrent retries see the
    // queued claim and cannot send a second copy while the first request runs.
    const claimed=await c.query("UPDATE whatsapp_messages SET recipient=$1,template_name=$2,template_language=$3,body_preview=$4,status='queued',provider_message_id=NULL,error=NULL,attempts=attempts+1,updated_at=$5,sent_at=NULL,delivered_at=NULL WHERE id=$6 AND status='failed' RETURNING *",[input.recipient,input.templateName,input.templateLanguage,input.bodyPreview,stamp,row.id]);
    if(!claimed.rows[0])return{message:toWhatsappMessage(row),shouldSend:false};
    return{message:toWhatsappMessage(claimed.rows[0]),shouldSend:true};
  });
}

export async function updateWhatsappMessageResult(id:string,input:{status:WhatsappMessageStatus;providerMessageId?:string|null;error?:string|null}):Promise<WhatsappMessage|null>{
  const stamp=now();
  const r=await one("UPDATE whatsapp_messages SET status=$1,provider_message_id=$2,error=$3,updated_at=$4,sent_at=CASE WHEN $1='sent' THEN $4 ELSE sent_at END,delivered_at=CASE WHEN $1='delivered' THEN $4 ELSE delivered_at END WHERE id=$5 RETURNING *",[input.status,input.providerMessageId??null,input.error??null,stamp,id]);
  return r?toWhatsappMessage(r):null;
}

export async function updateWhatsappMessageByProviderId(providerMessageId:string,status:WhatsappMessageStatus,error?:string|null):Promise<boolean>{
  const stamp=now();
  const result=await query("UPDATE whatsapp_messages SET status=$1,error=$2,updated_at=$3,delivered_at=CASE WHEN $1='delivered' THEN $3 ELSE delivered_at END WHERE provider_message_id=$4",[status,error??null,stamp,providerMessageId]);
  return(result.rowCount??0)>0;
}

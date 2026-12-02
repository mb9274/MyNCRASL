/**
 * End-to-end check for the MyNCRA prototype ID application.
 * Run `npm run dev` first, then `npm run test:id-app`.
 * Uses only fictional data and generated sample files. No real identity data.
 */
import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import pg from "pg";
import nextEnv from "@next/env";

const { loadEnvConfig } = nextEnv;

loadEnvConfig(process.cwd());

const BASE_URL = process.env.MYNCRA_TEST_URL || "http://localhost:3000";
const { Client } = pg;
const sqlitePath = process.env.MYNCRA_TEST_SQLITE_PATH;
if (!process.env.DATABASE_URL && !sqlitePath) {
  throw new Error("Set DATABASE_URL or a disposable MYNCRA_TEST_SQLITE_PATH for the integration check.");
}
const sqliteDb = !process.env.DATABASE_URL && sqlitePath ? new DatabaseSync(sqlitePath) : null;
const db = sqliteDb ?? new Client({ connectionString: process.env.DATABASE_URL });
const PASSWORD = "TestPass123!";
const SAMPLE_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9WlFDR8AAAAASUVORK5CYII=",
  "base64",
);
const SAMPLE_PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n%%EOF\n", "utf8");

function assert(condition, message) {
  if (!condition) throw new Error(`FAILED: ${message}`);
  console.log(`  ✓ ${message}`);
}

async function api(route, { method = "GET", cookie, body, form, expectStatus } = {}) {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  if (body !== undefined) headers["content-type"] = "application/json";
  const response = await fetch(`${BASE_URL}${route}`, {
    method,
    headers,
    body: form ?? (body !== undefined ? JSON.stringify(body) : undefined),
    redirect: "manual",
  });
  const text = await response.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    // HTML pages and file responses are intentionally not JSON.
  }
  if (expectStatus !== undefined) {
    assert(response.status === expectStatus, `${method} ${route} returns ${expectStatus} (got ${response.status})`);
  }
  return { response, data, text };
}

function sessionCookie(response) {
  const header = response.headers.get("set-cookie");
  assert(Boolean(header?.includes("myncra_session=")), "registration/login sets a session cookie");
  return header.split(";")[0];
}

function photoForm(bytes = SAMPLE_PNG, type = "image/png", filename = "sample-passport.png") {
  const form = new FormData();
  form.append("photo", new Blob([bytes], { type }), filename);
  return form;
}

function documentForm(bytes = SAMPLE_PDF, type = "application/pdf", filename = "sample-support.pdf") {
  const form = new FormData();
  form.append("document", new Blob([bytes], { type }), filename);
  return form;
}

async function createVerifiedUser(fullName, phone, email, extra = {}) {
  const registration = await api("/api/auth/register", {
    method: "POST",
    body: {
      fullName,
      phone,
      email,
      password: PASSWORD,
      confirmPassword: PASSWORD,
      preferredLanguage: "en",
      role: "citizen",
      ...extra,
    },
    expectStatus: 201,
  });
  const cookie = sessionCookie(registration.response);
  const code = registration.data?.data?.demoVerificationCode;
  assert(Boolean(code), `demo verification code issued for ${fullName}`);
  await api("/api/auth/verify", { method: "POST", cookie, body: { code }, expectStatus: 200 });
  return { cookie, userId: registration.data.data.user.id };
}

function nextSuffix(value) {
  return value === 999999 ? 100000 : value + 1;
}

async function query(sql, values = []) {
  if (!sqliteDb) return db.query(sql, values);
  const sqliteValues = [];
  const sqliteSql = sql.replace(/\$(\d+)/g, (_match, index) => {
    sqliteValues.push(values[Number(index) - 1]);
    return "?";
  });
  const normalized = sqliteSql.trim().toLowerCase();
  if (normalized.startsWith("select") || normalized.includes("returning")) {
    const rows = sqliteDb.prepare(sqliteSql).all(...sqliteValues);
    return { rows, rowCount: rows.length };
  }
  const result = sqliteDb.prepare(sqliteSql).run(...sqliteValues);
  return { rows: [], rowCount: result.changes };
}

async function main() {
  if (!sqliteDb) await db.connect();
  console.log(`MyNCRA ID application test against ${BASE_URL}`);
  const random = crypto.randomInt(100000, 999999);
  const suffixA = random;
  const suffixB = nextSuffix(suffixA);
  const suffixC = nextSuffix(suffixB);
  const suffixD = nextSuffix(suffixC);

  console.log("Accounts and international phone support");
  const userA = await createVerifiedUser("Aminata Fictional Test", `076${suffixA}`, `idtest${suffixA}@example.test`);
  const userB = await createVerifiedUser("Musa Fictional Test", `076${suffixB}`, `idtest${suffixB}@example.test`);
  const ukUser = await createVerifiedUser(
    "Fatima Fictional Diaspora",
    `+447700${suffixA}`,
    `diasporauk${suffixA}@example.test`,
    { countryOfResidence: "United Kingdom", registrationRoute: "abroad" },
  );
  const usUser = await createVerifiedUser(
    "Kofi Fictional Diaspora",
    `+1202555${suffixB}`,
    `diasporaus${suffixB}@example.test`,
    { countryOfResidence: "United States", registrationRoute: "abroad" },
  );

  const ukLogin = await api("/api/auth/login", {
    method: "POST",
    body: { identifier: `+44 7700 ${suffixA}`, password: PASSWORD },
    expectStatus: 200,
  });
  assert(ukLogin.data.data.user.phone === `+447700${suffixA}`, "a UK account signs in with an international number");
  const usLogin = await api("/api/auth/login", {
    method: "POST",
    body: { identifier: `001 202 555 ${suffixB}`, password: PASSWORD },
    expectStatus: 200,
  });
  assert(usLogin.data.data.user.phone === `+1202555${suffixB}`, "a US account signs in using the 00 international prefix");

  const trunkZeroLogin = await api("/api/auth/login", {
    method: "POST",
    body: { identifier: `+44 (0) 7700 ${suffixA}`, password: PASSWORD },
    expectStatus: 200,
  });
  assert(trunkZeroLogin.data.data.user.phone === `+447700${suffixA}`, "a UK trunk-zero format still signs in");

  const mixedCaseEmailLogin = await api("/api/auth/login", {
    method: "POST",
    body: { identifier: `DIASPORAUK${suffixA}@EXAMPLE.TEST`, password: PASSWORD },
    expectStatus: 200,
  });
  assert(mixedCaseEmailLogin.data.data.user.phone === `+447700${suffixA}`, "email sign-in is case-insensitive");

  const bareLocalLogin = await api("/api/auth/login", {
    method: "POST",
    body: { identifier: `76${suffixA}`, password: PASSWORD },
    expectStatus: 200,
  });
  assert(bareLocalLogin.data.data.user.phone === `+23276${suffixA}`, "a Sierra Leone number signs in without the trunk zero");

  const invalidAbroad = await api("/api/auth/register", {
    method: "POST",
    body: {
      fullName: "Invalid Fictional Test",
      phone: "+441234",
      email: `invalid${suffixA}@example.test`,
      password: PASSWORD,
      confirmPassword: PASSWORD,
      preferredLanguage: "en",
      countryOfResidence: "United Kingdom",
      registrationRoute: "abroad",
    },
    expectStatus: 422,
  });
  assert(invalidAbroad.data.error.message.includes("international phone"), "short international numbers are rejected");

  const validForm = {
    fullName: "Aminata Fictional Test",
    dateOfBirth: "1995-08-15",
    placeOfBirth: "Fictional Town, Boom District",
    gender: "Female",
    nationality: "Sierra Leonean",
    nationalityOther: "",
    existingIdNumber: "",
    residentialAddress: "12 Fictional Lane, Sample Community",
    district: "Boom",
    chiefdom: "Fictional Chiefdom",
    sectionCommunity: "Sample Section",
    phone: "076123456",
    email: `idtest${suffixA}@example.test`,
    preferredContactMethod: "SMS",
    consent: true,
  };

  console.log("Local draft and validation");
  const draftResult = await api("/api/applications/draft", {
    method: "POST",
    cookie: userA.cookie,
    body: { formData: validForm },
    expectStatus: 200,
  });
  const applicationId = draftResult.data.data.application.id;
  const reference = draftResult.data.data.application.reference;
  assert(draftResult.data.data.application.status === "draft", "draft application created with unique reference");

  const noPhoto = await api(`/api/applications/${applicationId}/submit`, {
    method: "POST",
    cookie: userA.cookie,
    body: { formData: validForm },
    expectStatus: 422,
  });
  assert(noPhoto.data.error.message.includes("photograph"), "submission without a photograph is rejected");

  const invalidPhone = await api(`/api/applications/${applicationId}/submit`, {
    method: "POST",
    cookie: userA.cookie,
    body: { formData: { ...validForm, phone: "12345" } },
    expectStatus: 422,
  });
  assert(Boolean(invalidPhone.data.error.details?.phone), "invalid phone number is reported on the phone field");

  const correctedName = "Aminata Corrected Test";
  await api("/api/applications/draft", {
    method: "POST",
    cookie: userA.cookie,
    body: { applicationId, formData: { ...validForm, fullName: correctedName } },
    expectStatus: 200,
  });
  validForm.fullName = correctedName;

  console.log("Photograph upload, removal and replacement");
  const badType = await api(`/api/applications/${applicationId}/photo`, {
    method: "POST",
    cookie: userA.cookie,
    form: photoForm(Buffer.from("not an image"), "text/plain", "not-a-photo.txt"),
    expectStatus: 422,
  });
  assert(badType.data.error.message.includes("JPEG, JPG or PNG"), "unsupported photo type is rejected");

  const tooLarge = await api(`/api/applications/${applicationId}/photo`, {
    method: "POST",
    cookie: userA.cookie,
    form: photoForm(Buffer.alloc(5 * 1024 * 1024 + 1, 0), "image/png", "too-large.png"),
    expectStatus: 422,
  });
  assert(tooLarge.data.error.message.includes("5 MB"), "oversized photograph is rejected");

  const uploaded = await api(`/api/applications/${applicationId}/photo`, {
    method: "POST",
    cookie: userA.cookie,
    form: photoForm(),
    expectStatus: 200,
  });
  const firstStoragePath = uploaded.data.data.photo.storagePath;
  assert(firstStoragePath.startsWith(`db://photos/${applicationId}/`), "logical photo storage path is saved");

  const photoResponse = await fetch(`${BASE_URL}/api/applications/${applicationId}/photo`, {
    headers: { cookie: userA.cookie },
    redirect: "manual",
  });
  assert(photoResponse.status === 200, "authenticated owner can preview the photograph");
  const downloaded = Buffer.from(await photoResponse.arrayBuffer());
  assert(downloaded.equals(SAMPLE_PNG), "stored photograph bytes round-trip correctly");
  assert(photoResponse.headers.get("cache-control")?.includes("no-store"), "photograph preview is not cached publicly");

  await api(`/api/applications/${applicationId}/photo`, {
    method: "DELETE",
    cookie: userA.cookie,
    expectStatus: 200,
  });
  const afterDelete = await api(`/api/applications/${applicationId}/photo`, { cookie: userA.cookie, expectStatus: 404 });
  assert(afterDelete.data.error.message.includes("not found"), "photograph can be removed");

  const replaced = await api(`/api/applications/${applicationId}/photo`, {
    method: "POST",
    cookie: userA.cookie,
    form: photoForm(),
    expectStatus: 200,
  });
  assert(replaced.data.data.photo.storagePath !== firstStoragePath, "photograph can be replaced");

  console.log("Local submission and idempotency");
  const missingConsent = await api(`/api/applications/${applicationId}/submit`, {
    method: "POST",
    cookie: userA.cookie,
    body: { formData: { ...validForm, consent: false } },
    expectStatus: 422,
  });
  assert(Boolean(missingConsent.data.error.details?.consent), "confirmation checkbox is required before submission");

  const submitted = await api(`/api/applications/${applicationId}/submit`, {
    method: "POST",
    cookie: userA.cookie,
    body: { formData: validForm },
    expectStatus: 201,
  });
  assert(submitted.data.data.application.status === "submitted", "application status becomes Submitted");
  assert(submitted.data.data.application.reference === reference, "reference number is retained on submission");
  assert(Boolean(submitted.data.data.application.submittedAt), "submission date is recorded");

  const duplicate = await api(`/api/applications/${applicationId}/submit`, {
    method: "POST",
    cookie: userA.cookie,
    body: { formData: validForm },
    expectStatus: 200,
  });
  assert(duplicate.data.data.alreadySubmitted === true, "repeat submission is idempotent");

  console.log("Homepage and local tracking");
  const homepage = await api("/", { expectStatus: 200 });
  assert(homepage.text.includes("Apply for Your National ID"), "homepage offers the Sierra Leone entry route");
  assert(homepage.text.includes("Living Abroad"), "homepage offers the overseas entry route");
  assert(homepage.text.includes("Card front and back"), "card showcase uses the supplied front/back artwork");
  assert(
    homepage.text.includes("Prototype preview · Not an official ID"),
    "showcase remains clearly marked as a non-official prototype",
  );

  const detailPage = await api(`/applications/${applicationId}`, { cookie: userA.cookie, expectStatus: 200 });
  assert(detailPage.text.includes(reference), "detail page shows the reference number");
  assert(detailPage.text.includes(correctedName), "detail page shows the corrected applicant name");
  assert(detailPage.text.includes("not been sent to NCRA"), "detail page clearly labels the prototype submission");

  const listPage = await api("/applications", { cookie: userA.cookie, expectStatus: 200 });
  assert(listPage.text.includes(reference), "applications list shows the submitted application");
  const dashboard = await api("/dashboard", { cookie: userA.cookie, expectStatus: 200 });
  assert(dashboard.text.includes(reference), "dashboard shows the submitted application");
  assert(dashboard.text.includes("queued, not delivered"), "dashboard labels outbox messages as not delivered");

  const printPage = await api(`/applications/${applicationId}/print`, { cookie: userA.cookie, expectStatus: 200 });
  assert(printPage.text.includes("NOT AN OFFICIAL ID"), "printed confirmation carries a clear official-ID warning");
  assert(printPage.text.includes(reference), "printed confirmation shows the application reference");
  assert(printPage.text.includes("Print this confirmation"), "printed confirmation includes a print action");

  await api(`/api/applications/${applicationId}`, { cookie: userB.cookie, expectStatus: 404 });
  assert(true, "another citizen cannot read the application through the API");
  await api(`/api/applications/${applicationId}/photo`, { cookie: userB.cookie, expectStatus: 404 });
  assert(true, "another citizen cannot view the photograph");
  await api(`/applications/${applicationId}/print`, { cookie: userB.cookie, expectStatus: 404 });
  assert(true, "another citizen cannot open the printed confirmation");
  await api(`/api/applications/${applicationId}/submit`, {
    method: "POST",
    cookie: userB.cookie,
    body: { formData: validForm },
    expectStatus: 404,
  });
  assert(true, "another citizen cannot submit the application");
  await api("/api/applications/draft", {
    method: "POST",
    cookie: userB.cookie,
    body: { applicationId, formData: validForm },
    expectStatus: 404,
  });
  assert(true, "another citizen cannot update the draft");

  console.log("Diaspora application from the United Kingdom");
  const abroadApply = await api("/apply?from=abroad", { cookie: ukUser.cookie, expectStatus: 200 });
  assert(abroadApply.text.includes("Apply from abroad"), "diaspora entry opens the overseas application route");
  const diasporaGuide = await api("/diaspora", { cookie: ukUser.cookie, expectStatus: 200 });
  assert(diasporaGuide.text.includes("No embassy, consulate"), "diaspora guide makes no overseas arrangement claim");

  const ukForm = {
    applicationLocation: "abroad",
    fullName: "Fatima Fictional Diaspora",
    dateOfBirth: "1992-03-20",
    placeOfBirth: "Fictional Town, Sierra Leone",
    countryOfBirth: "Sierra Leone",
    gender: "Female",
    nationality: "Sierra Leonean",
    nationalityOther: "",
    existingIdNumber: "",
    countryOfResidence: "United Kingdom",
    overseasAddress: "14 Fictional Street, Fictional Area",
    overseasCity: "London",
    internationalDialCode: "+44",
    internationalNationalNumber: `7700${suffixA}`,
    phone: `+447700${suffixA}`,
    email: `diasporauk${suffixA}@example.test`,
    preferredContactMethod: "WhatsApp",
    consent: true,
  };
  const ukDraft = await api("/api/applications/draft", {
    method: "POST",
    cookie: ukUser.cookie,
    body: { formData: ukForm },
    expectStatus: 200,
  });
  const ukApplicationId = ukDraft.data.data.application.id;
  const ukReference = ukDraft.data.data.application.reference;

  await api(`/api/applications/${ukApplicationId}/photo`, {
    method: "POST",
    cookie: ukUser.cookie,
    form: photoForm(),
    expectStatus: 200,
  });
  const noDocument = await api(`/api/applications/${ukApplicationId}/submit`, {
    method: "POST",
    cookie: ukUser.cookie,
    body: { formData: ukForm },
    expectStatus: 422,
  });
  assert(noDocument.data.error.message.includes("supporting document"), "overseas submission requires a supporting document");

  const badDocument = await api(`/api/applications/${ukApplicationId}/documents`, {
    method: "POST",
    cookie: ukUser.cookie,
    form: documentForm(Buffer.from("plain text"), "text/plain", "notes.txt"),
    expectStatus: 422,
  });
  assert(badDocument.data.error.message.includes("PDF, JPEG"), "unsupported supporting-document type is rejected");

  const documentUpload = await api(`/api/applications/${ukApplicationId}/documents`, {
    method: "POST",
    cookie: ukUser.cookie,
    form: documentForm(),
    expectStatus: 201,
  });
  const documentId = documentUpload.data.data.document.id;
  assert(documentUpload.data.data.document.storagePath.startsWith(`db://documents/${ukApplicationId}/`), "supporting document uses a logical storage path");

  const documentResponse = await fetch(`${BASE_URL}/api/applications/${ukApplicationId}/documents/${documentId}`, {
    headers: { cookie: ukUser.cookie },
    redirect: "manual",
  });
  assert(documentResponse.status === 200, "owner can download the supporting document");
  assert(Buffer.from(await documentResponse.arrayBuffer()).equals(SAMPLE_PDF), "supporting document bytes round-trip correctly");
  await api(`/api/applications/${ukApplicationId}/documents/${documentId}`, { cookie: userB.cookie, expectStatus: 404 });
  assert(true, "another citizen cannot download the supporting document");

  const ukSubmitted = await api(`/api/applications/${ukApplicationId}/submit`, {
    method: "POST",
    cookie: ukUser.cookie,
    body: { formData: ukForm },
    expectStatus: 201,
  });
  assert(ukSubmitted.data.data.application.status === "submitted", "overseas application status becomes Submitted");

  const ukDetail = await api(`/applications/${ukApplicationId}`, { cookie: ukUser.cookie, expectStatus: 200 });
  assert(ukDetail.text.includes("United Kingdom"), "overseas detail page shows country of residence");
  assert(ukDetail.text.includes("No authorised overseas arrangement has been configured"), "overseas detail page gives safe next steps");
  const ukPrint = await api(`/applications/${ukApplicationId}/print`, { cookie: ukUser.cookie, expectStatus: 200 });
  assert(ukPrint.text.includes("NOT AN OFFICIAL ID"), "overseas printed confirmation is clearly not an official ID");
  assert(ukPrint.text.includes(ukReference), "overseas printed confirmation shows the reference");
  const ukDashboard = await api("/dashboard", { cookie: ukUser.cookie, expectStatus: 200 });
  assert(ukDashboard.text.includes("Diaspora account"), "diaspora dashboard section is visible");
  assert(ukDashboard.text.includes("Europe/London") || ukDashboard.text.includes("United Kingdom"), "diaspora dashboard shows location context");

  console.log("Prototype outbox and admin controls");
  await api("/api/admin/applications", { cookie: userA.cookie, expectStatus: 403 });
  assert(true, "citizen cannot list all applications through the admin API");
  await api("/api/admin/overseas-arrangements", { cookie: userA.cookie, expectStatus: 403 });
  assert(true, "citizen cannot access overseas arrangement admin API");

  const adminUser = await createVerifiedUser("Admin Fictional Test", `076${suffixC}`, `admintest${suffixC}@example.test`);
  await query("UPDATE users SET role = 'admin' WHERE id = $1", [adminUser.userId]);
  await api("/api/admin/applications", { cookie: adminUser.cookie, expectStatus: 200 });
  assert(true, "administrator can list prototype applications");
  await api("/api/admin/duplicate-cases", { cookie: userA.cookie, expectStatus: 403 });
  assert(true, "citizen cannot read duplicate match details");

  console.log("ID card approval, collection and WhatsApp tracking");
  const cardPhone = `076${nextSuffix(nextSuffix(nextSuffix(suffixD)))}`;
  const cardEmail = `cardtest${suffixA}@example.test`;
  const cardUser = await createVerifiedUser("Kadiatu Card Prototype", cardPhone, cardEmail);
  const cardForm = { ...validForm, fullName: "Kadiatu Card Prototype", dateOfBirth: "1997-12-02", phone: cardPhone, email: cardEmail };
  const cardDraft = await api("/api/applications/draft", { method: "POST", cookie: cardUser.cookie, body: { formData: cardForm }, expectStatus: 200 });
  const cardApplicationId = cardDraft.data.data.application.id;
  await api(`/api/applications/${cardApplicationId}/photo`, { method: "POST", cookie: cardUser.cookie, form: photoForm(), expectStatus: 200 });
  await api(`/api/applications/${cardApplicationId}/submit`, { method: "POST", cookie: cardUser.cookie, body: { formData: cardForm }, expectStatus: 201 });
  const pendingCardDashboard = await api("/dashboard", { cookie: cardUser.cookie, expectStatus: 200 });
  assert(
    pendingCardDashboard.text.includes("Prototype design preview")
      && pendingCardDashboard.text.includes("Kadiatu Card Prototype")
      && pendingCardDashboard.text.includes(cardForm.dateOfBirth)
      && pendingCardDashboard.text.includes(cardForm.gender)
      && pendingCardDashboard.text.includes(cardForm.nationality)
      && pendingCardDashboard.text.includes(cardForm.placeOfBirth)
      && pendingCardDashboard.text.includes("Application Submitted"),
    "dashboard mockup shows the applicant name, photo design, submitted fields and current status",
  );
  const cardRoute = `/applications/${cardApplicationId}/card`;
  const preApprovalCard = await api(cardRoute, { cookie: cardUser.cookie, expectStatus: 200 });
  assert(preApprovalCard.text.includes("Card preview not available yet"), "no card preview is shown before approval");
  await api(cardRoute, { cookie: userB.cookie, expectStatus: 404 });
  await api(`/api/admin/applications/${cardApplicationId}`, {
    method: "PATCH", cookie: userA.cookie,
    body: { status: "approved", note: "Fictional test: unauthorised approval attempt." }, expectStatus: 403,
  });
  const office = (await query("SELECT id FROM offices ORDER BY name LIMIT 1")).rows[0];
  const updateCardStatus = (status, note, details = {}) => api(`/api/admin/applications/${cardApplicationId}`, {
    method: "PATCH", cookie: adminUser.cookie,
    body: { status, note, ...details }, expectStatus: 200,
  });
  await updateCardStatus("under_review", "Fictional test: staff review started.");
  await updateCardStatus("approved", "Fictional test: approved for prototype preview.");
  const approvedCard = await api(cardRoute, { cookie: cardUser.cookie, expectStatus: 200 });
  assert(approvedCard.text.includes("Prototype preview") && approvedCard.text.includes("Not an official ID"), "approved card uses a clearly labelled prototype preview");
  await updateCardStatus("card_processing", "Fictional test: card processing started.");
  const readyDetails = {
    collectionOfficeId: office.id,
    collectionInstructions: "Fictional test instructions: this is a prototype; confirm requirements with official NCRA channels.",
  };
  const readyResult = await updateCardStatus("ready_for_collection", "Fictional test: card marked ready.", readyDetails);
  const message = readyResult.data.data.whatsapp;
  assert(message && ["queued", "sent", "delivered", "failed"].includes(message.status), "ready transition records a WhatsApp delivery attempt");
  const repeatedReady = await updateCardStatus("ready_for_collection", "Fictional test: repeat save.", readyDetails);
  assert(repeatedReady.data.data.whatsapp.id === message.id, "saving Ready for Collection again reuses the existing message record");
  const messageRow = (await query("SELECT count(*) AS count, max(attempts) AS attempts FROM whatsapp_messages WHERE application_id = $1 AND purpose = 'card_ready_for_collection'", [cardApplicationId])).rows[0];
  assert(Number(messageRow.count) === 1 && Number(messageRow.attempts) === 1, "repeated ready saves do not duplicate or resend the WhatsApp notification");
  await api(cardRoute, { cookie: cardUser.cookie, expectStatus: 200 });
  await api(cardRoute, { cookie: userB.cookie, expectStatus: 404 });
  if (message.status === "failed") {
    const retry = await api(`/api/admin/applications/${cardApplicationId}/whatsapp/retry`, { method: "POST", cookie: adminUser.cookie, expectStatus: 200 });
    assert(retry.data.data.message.attempts === 2 && retry.data.data.message.status === "sent", "authorised staff can safely retry a failed WhatsApp notification");
    await api(`/api/admin/applications/${cardApplicationId}/whatsapp/retry`, { method: "POST", cookie: cardUser.cookie, expectStatus: 403 });
    const webhookBody = JSON.stringify({ entry: [{ changes: [{ value: { statuses: [{ id: retry.data.data.message.providerMessageId, status: "delivered" }] } }] }] });
    const webhookSignature = `sha256=${crypto.createHmac("sha256", process.env.WHATSAPP_APP_SECRET).update(webhookBody).digest("hex")}`;
    const webhookResponse = await fetch(`${BASE_URL}/api/webhooks/whatsapp`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-hub-signature-256": webhookSignature },
      body: webhookBody,
    });
    assert(webhookResponse.status === 200, "signed WhatsApp delivery webhook is accepted");
    const delivered = await query("SELECT status FROM whatsapp_messages WHERE application_id = $1 AND purpose = 'card_ready_for_collection'", [cardApplicationId]);
    assert(delivered.rows[0].status === "delivered", "delivery webhook status is saved to the message record");
  }
  await updateCardStatus("completed", "Fictional test: collection recorded.", readyDetails);
  const cardAudit = await query("SELECT count(*) AS count FROM audit_logs WHERE target_type = 'application' AND target_id = $1 AND action = 'application.status_changed'", [cardApplicationId]);
  assert(Number(cardAudit.rows[0].count) >= 5, "each staff card status change is written to the audit log");

  console.log("Duplicate detection, review, notifications and permissions");
  const officer = await createVerifiedUser("Officer Fictional Test", `076${suffixD}`, `officertest${suffixD}@example.test`);
  await query("UPDATE users SET role = 'staff' WHERE id = $1", [officer.userId]);
  const exactMatchForm = { ...validForm, fullName: correctedName, phone: "+23276123456", email: `idtest${suffixA}@example.test` };
  const duplicateDraft = await api("/api/applications/draft", { method: "POST", cookie: userB.cookie, body: { formData: exactMatchForm }, expectStatus: 200 });
  const duplicateApplicationId = duplicateDraft.data.data.application.id;
  await api(`/api/applications/${duplicateApplicationId}/photo`, { method: "POST", cookie: userB.cookie, form: photoForm(), expectStatus: 200 });
  const duplicateSubmit = await api(`/api/applications/${duplicateApplicationId}/submit`, { method: "POST", cookie: userB.cookie, body: { formData: exactMatchForm }, expectStatus: 201 });
  assert(duplicateSubmit.data.data.application.duplicateStatus === "flagged", "exact identity match is automatically flagged at submission");
  const duplicateQueue = await api("/api/admin/duplicate-cases", { cookie: adminUser.cookie, expectStatus: 200 });
  const duplicateCase = duplicateQueue.data.data.cases.find((item) => item.application.id === duplicateApplicationId);
  assert(duplicateCase?.confidence === "high" && duplicateCase.matches.some((match) => match.application.id === applicationId), "high-confidence match and linked application are persisted");
  assert(duplicateCase.matches[0].reasons.length > 0, "match reasons are persisted for staff review");
  const similarNameUser = await createVerifiedUser("Test Applicant Similar A", `076${nextSuffix(suffixD)}`, `similar${suffixD}@example.test`);
  const similarNameForm = { ...validForm, fullName: "Aminata Corrected Tesb", dateOfBirth: "1996-08-15", phone: `+23276${nextSuffix(suffixD)}`, email: `similar${suffixD}@example.test` };
  const similarNameDraft = await api("/api/applications/draft", { method: "POST", cookie: similarNameUser.cookie, body: { formData: similarNameForm }, expectStatus: 200 });
  const similarNameId = similarNameDraft.data.data.application.id;
  await api(`/api/applications/${similarNameId}/photo`, { method: "POST", cookie: similarNameUser.cookie, form: photoForm(Buffer.concat([SAMPLE_PNG, Buffer.from("similar-name")])) , expectStatus: 200 });
  const similarNameSubmit = await api(`/api/applications/${similarNameId}/submit`, { method: "POST", cookie: similarNameUser.cookie, body: { formData: similarNameForm }, expectStatus: 201 });
  assert(similarNameSubmit.data.data.application.status === "submitted", "similar personal information continues through submission without an automatic rejection");
  const similarNameCase = (await api("/api/admin/duplicate-cases", { cookie: adminUser.cookie, expectStatus: 200 })).data.data.cases.find((item) => item.application.id === similarNameId);
  assert(similarNameCase?.matches.some((match) => match.confidence === "low" && match.reasons.includes("Full name is similar")), "similar names with different dates of birth are recorded as low-confidence matches");
  const samePhoneUser = await createVerifiedUser("Test Applicant Phone Match", `076${nextSuffix(nextSuffix(suffixD))}`, `phone${suffixD}@example.test`);
  const samePhoneForm = { ...validForm, fullName: "Kadiatu Different Fictional", dateOfBirth: "1988-02-03", phone: "+23276123456", email: `phone${suffixD}@example.test` };
  const samePhoneDraft = await api("/api/applications/draft", { method: "POST", cookie: samePhoneUser.cookie, body: { formData: samePhoneForm }, expectStatus: 200 });
  const samePhoneId = samePhoneDraft.data.data.application.id;
  await api(`/api/applications/${samePhoneId}/photo`, { method: "POST", cookie: samePhoneUser.cookie, form: photoForm(Buffer.concat([SAMPLE_PNG, Buffer.from("same-phone")])) , expectStatus: 200 });
  const samePhoneSubmit = await api(`/api/applications/${samePhoneId}/submit`, { method: "POST", cookie: samePhoneUser.cookie, body: { formData: samePhoneForm }, expectStatus: 201 });
  assert(samePhoneSubmit.data.data.application.duplicateStatus === "flagged", "same phone with different names is flagged for human review");
  const phoneCase = (await api("/api/admin/duplicate-cases", { cookie: adminUser.cookie, expectStatus: 200 })).data.data.cases.find((item) => item.application.id === samePhoneId);
  assert(phoneCase?.confidence === "low" && phoneCase.matches.some((match) => match.reasons.includes("Phone number matches")), "different applicants sharing a phone are shown with a low-confidence reason");
  const staffNotification = await query("SELECT * FROM notifications WHERE application_id = $1 AND title = 'Possible duplicate application detected'", [duplicateApplicationId]);
  assert(staffNotification.rows.length > 0, "authorised staff receive a possible-duplicate notification");
  await api("/api/admin/duplicate-cases", { cookie: officer.cookie, expectStatus: 200 });
  await api("/staff/duplicates", { cookie: officer.cookie, expectStatus: 200 });
  const officerNotification = await query("SELECT id FROM notifications WHERE user_id = $1 AND application_id = $2 AND title = 'Possible duplicate application detected'", [officer.userId, duplicateApplicationId]);
  assert(officerNotification.rows.length === 1, "staff role receives one review notification");
  await api(`/api/staff/notifications/${officerNotification.rows[0].id}`, { method: "PATCH", cookie: officer.cookie, expectStatus: 200 });
  const afterRead = await query("SELECT is_read FROM notifications WHERE id = $1", [officerNotification.rows[0].id]);
  assert(afterRead.rows[0].is_read === 1, "staff notification can be marked read and persists");
  await api(`/api/applications/${duplicateApplicationId}`, { cookie: adminUser.cookie, expectStatus: 200 });
  assert(true, "authorised staff can access the original application");
  await api(`/api/admin/applications/${duplicateApplicationId}/duplicate`, { method: "PATCH", cookie: adminUser.cookie, body: { action: "confirmed_duplicate", comment: "Fictional test: same identity details." }, expectStatus: 200 });
  await api(`/api/admin/applications/${duplicateApplicationId}/duplicate`, { method: "PATCH", cookie: adminUser.cookie, body: { action: "false_match", comment: "Fictional test: reviewed and found distinct." }, expectStatus: 200 });
  await api(`/api/admin/applications/${duplicateApplicationId}/duplicate`, { method: "PATCH", cookie: adminUser.cookie, body: { action: "verification_requested", comment: "Fictional test: request manual document check." }, expectStatus: 200 });
  await api(`/api/admin/applications/${duplicateApplicationId}/duplicate`, { method: "PATCH", cookie: adminUser.cookie, body: { action: "escalated", comment: "Fictional test: senior review required." }, expectStatus: 200 });
  await api(`/api/admin/applications/${duplicateApplicationId}/duplicate`, { method: "PATCH", cookie: userA.cookie, body: { action: "false_match", comment: "Unauthorised test." }, expectStatus: 403 });
  await api(`/api/admin/applications/${duplicateApplicationId}/duplicate`, { method: "PATCH", cookie: adminUser.cookie, body: { action: "false_match", comment: " " }, expectStatus: 422 });
  const staffQueueAfterEscalation = await api("/api/admin/duplicate-cases", { cookie: officer.cookie, expectStatus: 200 });
  assert(!staffQueueAfterEscalation.data.data.cases.some((item) => item.application.id === duplicateApplicationId), "escalated case is hidden from non-senior staff");
  const adminQueueAfterEscalation = await api("/api/admin/duplicate-cases", { cookie: adminUser.cookie, expectStatus: 200 });
  assert(adminQueueAfterEscalation.data.data.cases.some((item) => item.application.id === duplicateApplicationId), "escalated case remains visible to senior administrators");
  const reviewHistory = await query("SELECT action FROM duplicate_reviews dr JOIN duplicate_cases dc ON dc.id = dr.case_id WHERE dc.application_id = $1 ORDER BY dr.created_at", [duplicateApplicationId]);
  assert(reviewHistory.rows.map((row) => row.action).join(",") === "confirmed_duplicate,false_match,verification_requested,escalated", "all four review actions persist in chronological history");
  const finalDuplicateCase = await query("SELECT status FROM duplicate_cases WHERE application_id = $1", [duplicateApplicationId]);
  assert(finalDuplicateCase.rows[0].status === "escalated", "case status records escalation for senior staff");
  const repeatStaffNotifications = await query("SELECT count(*) AS count FROM notifications WHERE application_id = $1 AND title = 'Duplicate case escalated'", [duplicateApplicationId]);
  assert(repeatStaffNotifications.rows[0].count === 1, "escalation notification is not generated more than once");
  await api("/api/admin/overseas-arrangements", { cookie: adminUser.cookie, expectStatus: 200 });
  assert(true, "administrator can access overseas arrangements");

  const locationName = `Prototype Test Contact Point ${random}`;
  const createdArrangement = await api("/api/admin/overseas-arrangements", {
    method: "POST",
    cookie: adminUser.cookie,
    body: {
      country: "United Kingdom",
      locationName,
      locationType: "Prototype test contact point",
      appointmentAvailability: "No appointments are offered by this prototype.",
      verificationInstructions: "Use official NCRA channels only.",
      collectionInstructions: "No card collection is arranged by this prototype.",
      isActive: true,
    },
    expectStatus: 201,
  });
  const arrangementId = createdArrangement.data.data.arrangement.id;
  const publicArrangements = await api("/api/overseas-arrangements?country=United%20Kingdom", { expectStatus: 200 });
  assert(
    publicArrangements.data.data.arrangements.some((arrangement) => arrangement.locationName === locationName),
    "configured arrangement appears in the public citizen view",
  );
  await api(`/api/admin/overseas-arrangements?id=${encodeURIComponent(arrangementId)}`, {
    method: "DELETE",
    cookie: adminUser.cookie,
    expectStatus: 200,
  });
  const afterDeactivation = await api("/api/overseas-arrangements?country=United%20Kingdom", { expectStatus: 200 });
  assert(
    !afterDeactivation.data.data.arrangements.some((arrangement) => arrangement.locationName === locationName),
    "deactivated arrangement is no longer shown to citizens",
  );

  const statusNote = "Prototype next step: check official NCRA guidance before making any plans.";
  await api(`/api/admin/applications/${ukApplicationId}`, {
    method: "PATCH",
    cookie: adminUser.cookie,
    body: { status: "under_review", note: statusNote },
    expectStatus: 200,
  });
  const updatedDetail = await api(`/applications/${ukApplicationId}`, { cookie: ukUser.cookie, expectStatus: 200 });
  assert(updatedDetail.text.includes(statusNote), "admin prototype status note appears in the applicant timeline");

  console.log("Database verification");
  {
    const row = (await query("SELECT * FROM applications WHERE id = $1", [applicationId])).rows[0];
    assert(row.user_id === userA.userId, "application belongs to the correct authenticated citizen");
    assert(row.status === "submitted" && row.submitted_at, "database record is Submitted with a submission date");
    assert(String(row.photo_storage_path).startsWith("db://photos/"), "database stores the photograph reference");
    assert(Boolean(row.photo_document_id), "database links the active photograph document");

    const savedForm = JSON.parse(row.form_data);
    assert(savedForm.fullName === correctedName, "corrected form information is stored");
    assert(savedForm.phone === "+23276123456", "phone number is normalised and stored");
    assert(savedForm.countryOfBirth === "Sierra Leone", "local application records country of birth");

    const document = (await query("SELECT * FROM documents WHERE id = $1", [row.photo_document_id])).rows[0];
    assert(document.user_id === userA.userId && document.is_active === 1, "photograph document is scoped and active");
    assert(!Buffer.from(document.content).equals(SAMPLE_PNG), "photograph bytes are encrypted at rest");
    assert(document.checksum === crypto.createHash("sha256").update(SAMPLE_PNG).digest("hex"), "photograph checksum matches the sample");

    const submittedEvents = (await query("SELECT * FROM application_events WHERE application_id = $1 AND to_status = 'submitted'", [applicationId])).rows;
    assert(submittedEvents.length === 1, "only one Submitted status event exists");

    const notifications = (await query("SELECT * FROM notifications WHERE application_id = $1 AND title = $2", [applicationId, "Test application submitted"])).rows;
    assert(notifications.length === 1, "one prototype submission notification was created");

    const crossUserRow = (await query("SELECT * FROM applications WHERE id = $1 AND user_id = $2", [applicationId, userB.userId])).rows[0];
    assert(crossUserRow === undefined, "no cross-user database record is visible");

    const ukRow = (await query("SELECT * FROM applications WHERE id = $1", [ukApplicationId])).rows[0];
    const ukSavedForm = JSON.parse(ukRow.form_data);
    assert(ukRow.user_id === ukUser.userId, "overseas application belongs to the UK account");
    assert(ukSavedForm.applicationLocation === "abroad", "overseas route is stored separately");
    assert(ukSavedForm.countryOfResidence === "United Kingdom", "country of residence is stored");
    assert(ukSavedForm.countryOfBirth === "Sierra Leone", "country of birth is stored separately");
    assert(ukSavedForm.nationality === "Sierra Leonean", "nationality is stored separately");
    assert(ukSavedForm.residentialAddress === "", "no Sierra Leone residential address is required abroad");
    assert(ukSavedForm.phone === `+447700${suffixA}`, "international phone is normalised and stored");
    assert(ukSavedForm.timeZone === "Europe/London", "applicant time zone is stored for date display");

    const ukDocuments = (await query("SELECT * FROM documents WHERE application_id = $1 AND doc_type = 'supporting_document' AND is_active = 1", [ukApplicationId])).rows;
    assert(ukDocuments.length === 1, "one active supporting document is stored for the overseas application");
    assert(!Buffer.from(ukDocuments[0].content).equals(SAMPLE_PDF), "supporting document bytes are encrypted at rest");
    assert(ukDocuments[0].checksum === crypto.createHash("sha256").update(SAMPLE_PDF).digest("hex"), "supporting document checksum matches the sample");

    const outbox = (await query("SELECT * FROM notification_outbox WHERE application_id = $1", [ukApplicationId])).rows;
    const channels = new Set(outbox.map((message) => message.channel));
    assert(channels.has("email") && !channels.has("whatsapp"), "submission does not queue premature WhatsApp notices before the card is ready");
    assert(outbox.every((message) => message.status === "queued_not_sent"), "no queued message claims delivery");

    const ukUserRow = (await query("SELECT * FROM users WHERE id = $1", [ukUser.userId])).rows[0];
    assert(ukUserRow.country_of_residence === "United Kingdom", "UK country of residence is stored on the account");
    assert(ukUserRow.email_verified === 1, "email verification flag is set after prototype verification");
    const usUserRow = (await query("SELECT * FROM users WHERE id = $1", [usUser.userId])).rows[0];
    assert(usUserRow.country_of_residence === "United States", "US country of residence is stored on the account");
    assert(usUserRow.phone === `+1202555${suffixB}`, "US international phone is normalised");

    const inactiveArrangement = (await query("SELECT * FROM overseas_arrangements WHERE id = $1", [arrangementId])).rows[0];
    assert(inactiveArrangement.is_active === 0, "deactivated arrangement remains in the audit trail but is hidden");

    const adminStatusEvent = (await query("SELECT * FROM application_events WHERE application_id = $1 AND to_status = 'under_review'", [ukApplicationId])).rows;
    assert(adminStatusEvent.length === 1, "admin prototype status change is recorded once");
  }

  console.log(`\nAll local and overseas ID application checks passed. Local reference: ${reference}. UK reference: ${ukReference}.`);
}

main().then(() => sqliteDb ? sqliteDb.close() : db.end()).catch(async (error) => {
  console.error(`\n${error.message}`);
  if (sqliteDb) sqliteDb.close();
  else await db.end().catch(() => {});
  process.exit(1);
});

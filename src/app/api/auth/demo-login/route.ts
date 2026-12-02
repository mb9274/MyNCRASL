import crypto from "node:crypto";
import { audit, createUserSession, hashPassword } from "@/lib/auth";
import { createUser, findUserByEmail, updateUser } from "@/lib/db";
import { fail, handleError, ok } from "@/lib/http";

const DEMO_EMAIL = "demo.citizen@myncra.local";
const DEMO_PHONE = "+23200000000";

export async function POST() {
  try {
    // This route exists only for local/demo environments. It must never be
    // reachable on a production deployment.
    if (process.env.NODE_ENV === "production") {
      return fail("Demo sign-in is not available.", 404);
    }

    // Only match the reserved demo email. Never fall back to a phone lookup,
    // which could accidentally sign in as a real citizen with the same number.
    let user = await findUserByEmail(DEMO_EMAIL);

    if (!user) {
      user = await createUser({
        phone: DEMO_PHONE,
        email: DEMO_EMAIL,
        fullName: "Demo Citizen",
        countryOfResidence: "Sierra Leone",
        // Random password: this account is only reachable through this route.
        passwordHash: hashPassword(crypto.randomBytes(32).toString("hex")),
        preferredLanguage: "en",
        role: "citizen",
      });
    }

    if (!user.isVerified || !user.emailVerified) {
      const updated = await updateUser(user.id, { isVerified: true, emailVerified: true });
      if (updated) user = { ...user, ...updated };
    }

    await createUserSession(user.id);
    await audit("user.demo_logged_in", user.id);

    return ok({
      user: {
        id: user.id,
        fullName: user.fullName,
        phone: user.phone,
        email: user.email,
        countryOfResidence: user.countryOfResidence,
        preferredLanguage: user.preferredLanguage,
        role: user.role,
        isVerified: true,
      },
    });
  } catch (error) {
    console.error("Demo login API error:", error);
    return handleError(error);
  }
}

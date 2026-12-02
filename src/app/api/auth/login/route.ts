import { z } from "zod";
import { audit, createUserSession, verifyPassword } from "@/lib/auth";
import { findUserByEmail, findUserByPhone } from "@/lib/db";
import { handleError, ok, fail } from "@/lib/http";
import { normalizeLoginPhone } from "@/lib/validation";

const schema = z.object({
  identifier: z.string().trim().min(3, "Enter your phone number or email.").max(180),
  password: z.string().min(1, "Enter your password.").max(128),
});

export async function POST(request: Request) {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return fail("Invalid sign-in request.", 400);
    }

    const input = schema.parse(body);
    const identifier = input.identifier.trim();
    const phone = normalizeLoginPhone(identifier);
    const email = identifier.includes("@") ? identifier.toLowerCase() : null;

    const user = (phone ? await findUserByPhone(phone) : null) ?? (email ? await findUserByEmail(email) : null);
    if (!user || !verifyPassword(input.password, user.passwordHash)) {
      return fail("Incorrect phone number, email or password.", 401);
    }

    await createUserSession(user.id);
    await audit("user.logged_in", user.id);

    return ok({
      user: {
        id: user.id,
        fullName: user.fullName,
        phone: user.phone,
        countryOfResidence: user.countryOfResidence,
        preferredLanguage: user.preferredLanguage,
        role: user.role,
        isVerified: user.isVerified,
      },
    });
  } catch (error) {
    console.error("Login API error:", error);
    return handleError(error);
  }
}

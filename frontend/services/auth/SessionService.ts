// services/auth/SessionService.ts
// Sprint 14C - Bridges Supabase Auth session <-> Prisma User profile.
// Server-side only. Returns the fully-resolved app user for the current session.
import { cache } from "react";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { UserRepository, type UserEntity } from "@/repositories/UserRepository";

const userRepo = new UserRepository();

export interface SessionUser {
  authId: string;
  profile: UserEntity;
}

// Dashboard speed: the dashboard layout AND the page (and some of their server components) each ask for the user while
// rendering the same request. Without this, one page load made 2-3 identical Supabase Auth round trips plus the
// profile/bonus queries. React's cache() shares one result within a single server render only: every new request
// checks again, so nothing is reused across users or requests. Outside a render (route handlers, scripts) it just calls through.
const loadSessionUser = cache(async (): Promise<SessionUser | null> => {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();

  if (error || !data.user) {
    return null;
  }

  const authUser = data.user;
  const email = authUser.email ?? "";
  const name = (authUser.user_metadata?.name as string) ?? "";
  const emailVerified = authUser.email_confirmed_at != null;

  // First-login provisioning: create Prisma profile if it doesn't exist yet.
  const profile = await userRepo.findOrCreateByAuth({
    authId: authUser.id,
    email,
    name,
    emailVerified,
  });

  // Universal referral: attach a brand-new account to the member whose link it came through. Off unless REFERRAL_ALL_PRODUCTS=true.
  if (process.env.REFERRAL_ALL_PRODUCTS === "true" && profile.createdAt) {
    const { recordSignupAttribution } = await import("@/services/rewards/universalReferral");
    await recordSignupAttribution(profile.id, new Date(profile.createdAt));
  }

  // Bonus AI credits for a verified email (and for joining through a friend's link). A no-op until the email is verified; best effort.
  const { ensureSignupBonuses } = await import("@/services/credits/bonusCredits");
  await ensureSignupBonuses(profile.id, emailVerified);

  return { authId: authUser.id, profile };
});

export class SessionService {
  // Returns the raw Supabase session (or null if not logged in).
  static async getSession() {
    const supabase = await createSupabaseServerClient();
    const { data } = await supabase.auth.getSession();
    return data.session ?? null;
  }

  // Verifies the user with Supabase Auth server (secure — not just cookie trust),
  // then resolves/creates the matching Prisma profile. Null if not authenticated.
  static getSessionUser(): Promise<SessionUser | null> {
    return loadSessionUser();
  }

  // Convenience: true if a valid authenticated user exists.
  static async isAuthenticated(): Promise<boolean> {
    const user = await SessionService.getSessionUser();
    return user != null;
  }

  // Convenience: role check for authorization.
  static async hasRole(role: "admin" | "user"): Promise<boolean> {
    const user = await SessionService.getSessionUser();
    return user?.profile.role === role;
  }
}

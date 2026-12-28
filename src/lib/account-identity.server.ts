import { getRequest } from "@tanstack/react-start/server";

import type { ConfirmedEmailLoader } from "./reservations.server";
import type { AppSupabaseClient } from "./supabase-client-type";

/**
 * The signed-in user's email as the auth server has it, only once that email is confirmed.
 * Asked with the request's own access token (the per-request client keeps no session), so it
 * is never taken from the browser's input or from unverified token claims.
 */
export function confirmedEmailLoader(supabase: AppSupabaseClient): ConfirmedEmailLoader {
  return async () => {
    const header = getRequest()?.headers.get("authorization") ?? "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    if (!token) return null;
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data.user?.email || !data.user.email_confirmed_at) return null;
    return data.user.email.trim().toLowerCase();
  };
}

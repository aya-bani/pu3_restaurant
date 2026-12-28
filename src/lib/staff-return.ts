// Where staff go after signing in at /auth. Google always returns to /auth, so the admin page
// that sent them there is kept for this tab only. Only same-site /admin paths are accepted, so
// this can never become an open redirect.

const KEY = "pu3:after-staff-sign-in";
const ADMIN_PATH = /^\/admin(?:\/[A-Za-z0-9_-]+)*\/?(?:\?[A-Za-z0-9_\-=&%.+]*)?$/;

/** The path itself if it is a safe admin path, else null. */
export function safeAdminPath(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 300) return null;
  return ADMIN_PATH.test(value) ? value : null;
}

export function rememberStaffReturn(path: string) {
  const safe = safeAdminPath(path);
  if (!safe || safe === "/admin") return;
  try {
    window.sessionStorage.setItem(KEY, safe);
  } catch {
    // Private mode without storage: staff simply land on /admin.
  }
}

/** Reads and clears the saved admin path; /admin when there is none or it isn't safe. */
export function takeStaffReturn(): string {
  try {
    const saved = window.sessionStorage.getItem(KEY);
    window.sessionStorage.removeItem(KEY);
    return safeAdminPath(saved) ?? "/admin";
  } catch {
    return "/admin";
  }
}

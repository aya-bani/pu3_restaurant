import type { StaffEmailSender } from "./reservation-notifications";

// The one place a staff email leaves the app. PU3 has no email sender domain yet, so every
// attempt is recorded as failed with this reason instead of being sent. Once the domain is
// set up, this function sends the email through Lovable Emails; nothing else changes.
export const EMAIL_NOT_SET_UP = "Email sending is not set up yet (no sender domain)";

export const sendStaffEmail: StaffEmailSender = async () => ({
  sent: false,
  reason: EMAIL_NOT_SET_UP,
});

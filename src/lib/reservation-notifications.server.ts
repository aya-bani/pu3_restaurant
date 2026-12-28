import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";

import { sendStaffEmail } from "./reservation-notification-email.server";
import {
  buildStaffEmail,
  notificationSchema,
  type StaffEmailSender,
} from "./reservation-notifications";
import type { AppSupabaseClient } from "./supabase-client-type";

// Sends the staff emails the database has recorded as due. It runs after a customer's
// reservation action has already been saved, and it never throws: a failed email is written
// to the notification log and the customer's action stays successful.

export const RECIPIENT_SETTING = "RESERVATION_NOTIFY_EMAIL";
const NO_RECIPIENT = `No staff notification inbox is set (${RECIPIENT_SETTING})`;

type Privileged = Pick<AppSupabaseClient, "rpc">;

function short(reason: unknown): string {
  const text = reason instanceof Error ? reason.message : String(reason);
  return text.slice(0, 300) || "Unknown error";
}

export async function dispatchReservationNotifications(deps: {
  admin: Privileged;
  recipient: string | null;
  baseUrl: string;
  send: StaffEmailSender;
}): Promise<{ sent: number; failed: number }> {
  const tally = { sent: 0, failed: 0 };
  try {
    // Each waiting notification is handed out once, so a refresh or retry cannot send twice.
    const { data, error } = await deps.admin.rpc("claim_reservation_notifications", { _limit: 10 });
    if (error) {
      console.error("claim_reservation_notifications failed", error.message);
      return tally;
    }
    for (const row of Array.isArray(data) ? data : []) {
      const id = typeof row?.id === "string" ? row.id : null;
      if (!id) continue;
      let failure: string | null = null;
      const parsed = notificationSchema.safeParse(row);
      if (!parsed.success) failure = "The notification record could not be read";
      else if (!deps.recipient) failure = NO_RECIPIENT;
      else {
        try {
          const result = await deps.send(
            deps.recipient,
            buildStaffEmail(parsed.data, deps.baseUrl),
            `reservation-notification-${id}`,
          );
          if (!result.sent) failure = short(result.reason);
        } catch (e) {
          failure = short(e);
        }
      }
      if (failure) tally.failed++;
      else tally.sent++;
      const saved = await deps.admin.rpc("record_reservation_notification_result", {
        _id: id,
        _sent: failure === null,
        ...(deps.recipient ? { _recipient: deps.recipient } : {}),
        ...(failure ? { _failure_reason: failure } : {}),
      });
      if (saved.error) {
        console.error("record_reservation_notification_result failed", saved.error.message);
      }
    }
  } catch (e) {
    console.error("reservation notifications failed", short(e));
  }
  return tally;
}

/** The operations inbox, from the server-side setting only. */
export function staffRecipient(value: string | undefined): string | null {
  const parsed = z
    .string()
    .trim()
    .email()
    .max(255)
    .safeParse(value ?? "");
  return parsed.success ? parsed.data : null;
}

/** Called after a customer's reservation action succeeded. Never throws, never waits long. */
export async function notifyStaffOfReservationEvents(): Promise<void> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const work = dispatchReservationNotifications({
      admin: supabaseAdmin,
      recipient: staffRecipient(process.env[RECIPIENT_SETTING]),
      baseUrl: new URL(getRequest().url).origin,
      send: sendStaffEmail,
    });
    await Promise.race([work, new Promise((resolve) => setTimeout(resolve, 6000))]);
  } catch (e) {
    console.error("reservation notifications failed", short(e));
  }
}

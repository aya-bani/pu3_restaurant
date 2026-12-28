import type { AnchorHTMLAttributes } from "react";

import { CONTACT } from "@/lib/contact";

type AnchorProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href" | "target" | "rel">;

/**
 * PU3's WhatsApp chat. A plain external link opened as a new top-level page: wa.me refuses to
 * load inside a frame (the app preview), and the SPA router must never handle it.
 */
export function WhatsAppLink(props: AnchorProps) {
  return <a {...props} href={CONTACT.whatsapp} target="_blank" rel="noopener noreferrer" />;
}

/** PU3's phone number. A plain tel: link handed to the device, never the SPA router. */
export function PhoneLink(props: AnchorProps) {
  return <a {...props} href={CONTACT.tel} />;
}

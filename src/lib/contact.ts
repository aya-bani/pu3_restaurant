// PU3's public contact details. WhatsApp and phone are external destinations: render them with
// <WhatsAppLink> / <PhoneLink> (src/components/contact-links.tsx), never the router's <Link>.
export const CONTACT = {
  address: "111 Somerset Road, #02-20, 111 Somerset, Singapore 238164",
  phoneDisplay: "9272 0034",
  tel: "tel:+6592720034",
  whatsapp: "https://wa.me/6592720034",
  instagram: "https://www.instagram.com/pu3restaurant/",
  facebook: "https://www.facebook.com/pu3restaurant/",
  maps: "https://www.google.com/maps/search/?api=1&query=PU3+Restaurant+111+Somerset+Road+Singapore+238164",
} as const;

/** Restaurant hours as PU3 publishes them on Instagram. Display only: booking times are the database's. */
export const HOURS = {
  open: "9 AM – 9 PM daily",
  lastOrder: "Last order 8 PM",
} as const;

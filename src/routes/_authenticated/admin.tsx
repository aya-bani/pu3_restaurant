import { createFileRoute } from "@tanstack/react-router";

import { AdminShell } from "@/components/admin/admin-shell";

// Admin layout: header, sign-out and section navigation. The Tingkat dashboard stays at
// /admin (admin/index.tsx); other sections live under /admin/*.
export const Route = createFileRoute("/_authenticated/admin")({
  head: () => ({
    meta: [
      { title: "Dashboard — PU3 Operations System" },
      { name: "description", content: "PU3 Restaurant staff dashboard." },
      { property: "og:title", content: "Dashboard — PU3 Operations System" },
      { property: "og:description", content: "PU3 Restaurant staff dashboard." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AdminShell,
});

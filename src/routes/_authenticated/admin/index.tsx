import { createFileRoute } from "@tanstack/react-router";

import { OperationsHome } from "@/components/admin/operations-home";

export const Route = createFileRoute("/_authenticated/admin/")({
  head: () => ({
    meta: [
      { title: "Operations Home — PU3 Operations System" },
      { name: "description", content: "What needs attention right now at PU3 Restaurant." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: OperationsHome,
});

import { useMutation } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";

import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { submitChangeRequest } from "@/lib/orders.functions";
import { changeRequestSchema, fieldErrors } from "@/lib/tingkat";

export const Route = createFileRoute("/change-request")({
  head: () => ({
    meta: [
      { title: "Change an order — PU3 Restaurant" },
      {
        name: "description",
        content: "Ask PU3 Restaurant to change your Ramadan Tingkat 2027 order.",
      },
      { property: "og:title", content: "Change an order — PU3 Restaurant" },
      {
        property: "og:description",
        content: "Ask PU3 Restaurant to change your Ramadan Tingkat 2027 order.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ChangeRequestPage,
});

function ChangeRequestPage() {
  const [form, setForm] = useState({ orderNumber: "", phone: "", message: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sent, setSent] = useState(false);

  const send = useServerFn(submitChangeRequest);
  const mutation = useMutation({
    mutationFn: (input: typeof form) => send({ data: input }),
    onSuccess: (result) => {
      if (result.ok) setSent(true);
      else
        setErrors({
          form: "We couldn't match that order number and mobile number. Please check both.",
        });
    },
    onError: () => setErrors({ form: "We couldn't send your request. Please try again." }),
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = changeRequestSchema.safeParse(form);
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    setErrors({});
    mutation.mutate(form);
  };

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <SiteHeader />
      <main className="mx-auto w-full max-w-xl flex-1 px-4 py-8 sm:px-6 sm:py-12">
        {sent ? (
          <div>
            <h1 className="text-3xl font-semibold sm:text-4xl">Request sent</h1>
            <p className="mt-2 text-muted-foreground">
              Our team will review your request and get back to you.
            </p>
            <Button asChild variant="outline" className="mt-6 h-12">
              <Link to="/ramadan-tingkat">Back to Ramadan Tingkat</Link>
            </Button>
          </div>
        ) : (
          <form onSubmit={onSubmit} noValidate className="space-y-5">
            <div>
              <h1 className="text-3xl font-semibold sm:text-4xl">Change an order</h1>
              <p className="mt-2 text-muted-foreground">
                Tell us what you'd like changed, such as a new address or delivery note. We'll
                confirm with you before anything changes.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="orderNumber">Order number</Label>
              <Input
                id="orderNumber"
                placeholder="RT27-0001"
                maxLength={12}
                autoCapitalize="characters"
                value={form.orderNumber}
                onChange={(e) => setForm({ ...form, orderNumber: e.target.value })}
                aria-invalid={"orderNumber" in errors}
                className="h-11"
              />
              {errors["orderNumber"] && (
                <p className="text-sm text-destructive" role="alert">
                  {errors["orderNumber"]}
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="phone">Mobile number used for the order</Label>
              <Input
                id="phone"
                type="tel"
                inputMode="tel"
                maxLength={20}
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                aria-invalid={"phone" in errors}
                className="h-11"
              />
              {errors["phone"] && (
                <p className="text-sm text-destructive" role="alert">
                  {errors["phone"]}
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="message">What would you like to change?</Label>
              <Textarea
                id="message"
                rows={5}
                maxLength={1000}
                value={form.message}
                onChange={(e) => setForm({ ...form, message: e.target.value })}
                aria-invalid={"message" in errors}
              />
              {errors["message"] && (
                <p className="text-sm text-destructive" role="alert">
                  {errors["message"]}
                </p>
              )}
            </div>
            {errors["form"] && (
              <p className="rounded-md bg-destructive/10 p-3 text-sm text-destructive" role="alert">
                {errors["form"]}
              </p>
            )}
            <Button type="submit" className="h-12 w-full text-base" disabled={mutation.isPending}>
              {mutation.isPending ? "Sending…" : "Send request"}
            </Button>
          </form>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}

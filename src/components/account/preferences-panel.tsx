import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { MarketingPreferences } from "@/lib/account";
import { savePreferences } from "@/lib/account.functions";
import { MY_ACCOUNT_KEY } from "./address-book";

type Choice = { emailMarketing: boolean; whatsappMarketing: boolean };

export function PreferencesPanel({ saved }: { saved: MarketingPreferences }) {
  const queryClient = useQueryClient();
  const save = useServerFn(savePreferences);
  const [choice, setChoice] = useState<Choice>({
    emailMarketing: saved.emailMarketing,
    whatsappMarketing: saved.whatsappMarketing,
  });

  // Follow the saved values when they reload (e.g. after another tab changed them).
  useEffect(() => {
    setChoice({ emailMarketing: saved.emailMarketing, whatsappMarketing: saved.whatsappMarketing });
  }, [saved.emailMarketing, saved.whatsappMarketing]);

  const mutation = useMutation({
    mutationFn: (next: Choice) => save({ data: next }),
    onSuccess: (result) => {
      if (result.ok) toast.success("Preferences saved");
      else toast.error(result.message);
    },
    onError: () => toast.error("We couldn't save your preferences. Please try again."),
    onSettled: () => queryClient.invalidateQueries({ queryKey: MY_ACCOUNT_KEY }),
  });

  const toggle = (key: keyof Choice) => (on: boolean) => {
    const next = { ...choice, [key]: on };
    setChoice(next);
    mutation.mutate(next);
  };

  return (
    <section aria-labelledby="prefs-heading">
      <h2 id="prefs-heading" className="text-xl font-semibold">
        Promotions
      </h2>
      <p className="text-sm text-muted-foreground">
        Choose whether PU3 may send you offers and news. We'll always send messages about your own
        orders and bookings, whatever you choose here.
      </p>
      <div className="mt-4 divide-y divide-border rounded-xl border border-border bg-card">
        <PreferenceRow
          id="pref-email"
          label="Email promotions"
          description="Offers and news by email."
          checked={choice.emailMarketing}
          disabled={mutation.isPending}
          onChange={toggle("emailMarketing")}
        />
        <PreferenceRow
          id="pref-whatsapp"
          label="WhatsApp / SMS promotions"
          description="Offers and news on your mobile."
          checked={choice.whatsappMarketing}
          disabled={mutation.isPending}
          onChange={toggle("whatsappMarketing")}
        />
      </div>
      {saved.updatedAt && (
        <p className="mt-2 text-xs text-muted-foreground">
          Last changed{" "}
          {new Date(saved.updatedAt).toLocaleString("en-SG", {
            dateStyle: "medium",
            timeStyle: "short",
          })}
        </p>
      )}
    </section>
  );
}

function PreferenceRow({
  id,
  label,
  description,
  checked,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  disabled: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 p-4">
      <div className="min-w-0">
        <Label htmlFor={id} className="text-sm font-medium">
          {label}
        </Label>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </div>
  );
}

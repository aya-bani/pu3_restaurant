import { useEffect, useState } from "react";

import { supabase } from "@/integrations/supabase/client";

export type SessionState = "checking" | "signed-out" | "signed-in";

/** Whether someone is signed in on this browser, following sign-in and sign-out as they happen. */
export function useSessionState(): SessionState {
  const [state, setState] = useState<SessionState>("checking");
  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (active) setState(data.session ? "signed-in" : "signed-out");
    });
    const { data } = supabase.auth.onAuthStateChange((_e, s) => {
      if (active) setState(s ? "signed-in" : "signed-out");
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);
  return state;
}

import type { createClient } from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";

/** The per-request client `requireSupabaseAuth` creates: it acts as the signed-in user. */
export type AppSupabaseClient = ReturnType<typeof createClient<Database>>;

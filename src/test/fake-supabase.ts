import type { AppSupabaseClient } from "@/lib/supabase-client-type";

// A stand-in for the per-request Supabase client: records every rpc and table call and
// answers with canned results, so server-side checks can be tested without a database.

type Result = { data: unknown; error: unknown };
type Answer = Result | ((args: unknown) => Result);

export type Call = {
  kind: "rpc" | "from";
  name: string;
  args?: unknown;
  ops: { method: string; args: unknown[] }[];
};

export function fakeSupabase(options: {
  rpc?: Record<string, Answer>;
  tables?: Record<string, Result | Result[]>;
}) {
  const calls: Call[] = [];
  const tableCounters = new Map<string, number>();

  const from = (table: string) => {
    const record: Call = { kind: "from", name: table, ops: [] };
    calls.push(record);
    const configured = options.tables?.[table];
    let result: Result = { data: [], error: null };
    if (Array.isArray(configured)) {
      const i = tableCounters.get(table) ?? 0;
      tableCounters.set(table, i + 1);
      result = configured[Math.min(i, configured.length - 1)] ?? result;
    } else if (configured) {
      result = configured;
    }
    const chain: object = new Proxy(
      {},
      {
        get(_, prop) {
          if (prop === "then") {
            return (resolve: (r: Result) => unknown, reject: (e: unknown) => unknown) =>
              Promise.resolve(result).then(resolve, reject);
          }
          return (...args: unknown[]) => {
            record.ops.push({ method: String(prop), args });
            return chain;
          };
        },
      },
    );
    return chain;
  };

  const rpc = async (name: string, args?: unknown) => {
    calls.push({ kind: "rpc", name, args, ops: [] });
    const answer = options.rpc?.[name];
    if (typeof answer === "function") return answer(args);
    return answer ?? { data: null, error: null };
  };

  return { client: { rpc, from } as unknown as AppSupabaseClient, calls };
}

export const ok = (data: unknown): Result => ({ data, error: null });
export const fail = (message: string, code = "P0001"): Result => ({
  data: null,
  error: { message, code },
});

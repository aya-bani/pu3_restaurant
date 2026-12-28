// Duplicate protection for "send" buttons. The database keeps the first order made with a
// client request id and returns it for a repeat. That is only right for the exact same
// submission: once the customer changes anything, the next send must use a new id.

export type SubmissionId = { id: string; key: string };

/** A stable text form of the payload: object keys sorted, so field order doesn't matter. */
export function payloadKey(payload: unknown): string {
  return JSON.stringify(payload, (_k, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : v,
  );
}

/** Keeps the previous id for an unchanged payload, otherwise makes a new one. */
export function submissionIdFor(
  previous: SubmissionId | null,
  payload: unknown,
  makeId: () => string = () => crypto.randomUUID(),
): SubmissionId {
  const key = payloadKey(payload);
  return previous && previous.key === key ? previous : { id: makeId(), key };
}

/** Local identities must never reuse a deleted pet's private workspace or permissions. */
export function createPetSuiteLocalId(existingIds: Iterable<string>): string {
  const existing = new Set(existingIds);
  let id: string;
  do {
    id = `suite-${crypto.randomUUID()}`;
  } while (existing.has(id));
  return id;
}

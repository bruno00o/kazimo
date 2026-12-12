import { tokens } from "./tokens";

export const PERSON_TINTS = ["petroleo", "ambar", "violeta", "mimosa", "tijolo", "cortica"] as const;

export type PersonTint = (typeof PERSON_TINTS)[number];

export interface TintTones {
  light: string;
  deep: string;
  night: string;
}

export const isPersonTint = (value: unknown): value is PersonTint =>
  typeof value === "string" && (PERSON_TINTS as readonly string[]).includes(value);

export const tonesOf = (tint: PersonTint): TintTones => tokens.person[tint];

const usesOf = (taken: readonly PersonTint[]): Map<PersonTint, number> => {
  const uses = new Map<PersonTint, number>(PERSON_TINTS.map((tint) => [tint, 0]));
  for (const tint of taken) uses.set(tint, (uses.get(tint) ?? 0) + 1);
  return uses;
};

const leastUses = (uses: ReadonlyMap<PersonTint, number>): number => Math.min(...uses.values());

export const nextTint = (taken: readonly PersonTint[]): PersonTint => {
  const uses = usesOf(taken);
  const least = leastUses(uses);
  return PERSON_TINTS.find((tint) => uses.get(tint) === least) ?? PERSON_TINTS[0];
};

export interface TintClaim {
  userId: string;
  tint: PersonTint | null;
  previous: PersonTint | null;
}

export const assignTints = (claims: readonly TintClaim[]): Map<string, PersonTint> => {
  const assigned = new Map<string, PersonTint>();
  const taken: PersonTint[] = [];
  for (const claim of claims) {
    if (!claim.tint) continue;
    assigned.set(claim.userId, claim.tint);
    taken.push(claim.tint);
  }
  for (const claim of claims) {
    if (claim.tint) continue;
    const uses = usesOf(taken);
    const restored = claim.previous && uses.get(claim.previous) === leastUses(uses) ? claim.previous : null;
    const tint = restored ?? nextTint(taken);
    assigned.set(claim.userId, tint);
    taken.push(tint);
  }
  return assigned;
};

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

export const fallbackTint = (userId: string): PersonTint => {
  let hash = FNV_OFFSET;
  for (const char of userId) hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), FNV_PRIME) >>> 0;
  return PERSON_TINTS[hash % PERSON_TINTS.length] ?? PERSON_TINTS[0];
};

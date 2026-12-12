import type { ClientLike } from "@unomed/react-native-matrix-sdk";
import { localpartOf, normalizeMatrixId } from "./rooms";
import type { Conversation } from "./session";

export type Person = { userId: string; name: string; avatarUrl: string | null };

const SEARCH_LIMIT = 20n;
const ADDRESS_PREFIX = "@";

const matches = (person: Person, query: string): boolean => {
  const needle = query.trim().toLocaleLowerCase();
  if (needle.length === 0) return true;
  return (
    person.name.toLocaleLowerCase().includes(needle) || person.userId.toLocaleLowerCase().includes(needle)
  );
};

export const knownPeopleOf = (
  conversations: readonly Conversation[],
  excluded: ReadonlySet<string>,
): Person[] => {
  const byId = new Map<string, Person>();
  for (const conversation of conversations) {
    for (const member of conversation.members) {
      if (excluded.has(member.userId) || byId.has(member.userId)) continue;
      const avatarUrl = conversation.kind === "person" ? conversation.avatarUrl : null;
      byId.set(member.userId, { userId: member.userId, name: member.name, avatarUrl });
    }
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
};

export const pickablePeople = ({
  known,
  found,
  query,
  defaultServer,
  excluded,
}: {
  known: readonly Person[];
  found: readonly Person[];
  query: string;
  defaultServer: string;
  excluded: ReadonlySet<string>;
}): Person[] => {
  const byId = new Map<string, Person>();
  for (const person of [...known.filter((candidate) => matches(candidate, query)), ...found]) {
    if (!excluded.has(person.userId) && !byId.has(person.userId)) byId.set(person.userId, person);
  }
  const typed = query.trim().startsWith(ADDRESS_PREFIX) ? normalizeMatrixId(query, defaultServer) : null;
  if (typed !== null && !excluded.has(typed) && !byId.has(typed)) {
    byId.set(typed, { userId: typed, name: localpartOf(typed), avatarUrl: null });
  }
  return [...byId.values()];
};

export const searchPeople = async (client: ClientLike, term: string): Promise<Person[]> => {
  if (term.trim().length === 0) return [];
  const { results } = await client.searchUsers(term.trim(), SEARCH_LIMIT);
  return results.map((profile) => ({
    userId: profile.userId,
    name: profile.displayName || localpartOf(profile.userId),
    avatarUrl: profile.avatarUrl ?? null,
  }));
};

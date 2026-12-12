import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useFrame } from "../../src/frame-context";
import { appStrings } from "../../src/i18n";
import { knownPeopleOf, type Person, pickablePeople, searchPeople } from "../../src/people";
import { createDirect, createGroup, defaultServerFrom } from "../../src/rooms";
import { isGroupSelection, NewConversationView } from "../../src/screens/new-conversation";
import { conversations } from "../../src/session";
import { useSession } from "../../src/session-context";

const t = appStrings();

const SEARCH_DELAY_MS = 300;

export default function NewConversation() {
  const { client, homeserver, identity } = useSession();
  const frame = useFrame();
  const router = useRouter();
  const [known, setKnown] = useState<Person[]>([]);
  const [found, setFound] = useState<Person[]>([]);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Map<string, Person>>(new Map());
  const [groupName, setGroupName] = useState("");
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const defaultServer = useMemo(() => defaultServerFrom(homeserver) ?? "", [homeserver]);
  const excluded = useMemo(
    () => new Set([identity.userId, ...frame.frameUserIds]),
    [identity.userId, frame.frameUserIds],
  );

  useEffect(() => {
    let cancelled = false;
    void conversations(client)
      .then((list) => {
        if (!cancelled) setKnown(knownPeopleOf(list, excluded));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [client, excluded]);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      void searchPeople(client, query)
        .then((people) => {
          if (!cancelled) setFound(people);
        })
        .catch(() => {});
    }, SEARCH_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [client, query]);

  const candidates = useMemo(
    () => pickablePeople({ known, found, query, defaultServer, excluded }),
    [known, found, query, defaultServer, excluded],
  );

  const people = useMemo(() => {
    const listed = new Set(candidates.map((person) => person.userId));
    const chosen = [...selected.values()].filter((person) => !listed.has(person.userId));
    return [...chosen, ...candidates].map((person) => ({
      ...person,
      tint: frame.tintOf(person.userId),
      selected: selected.has(person.userId),
    }));
  }, [candidates, selected, frame]);

  const toggle = useCallback(
    (userId: string) => {
      setSelected((current) => {
        const next = new Map(current);
        if (next.has(userId)) next.delete(userId);
        else {
          const person = candidates.find((candidate) => candidate.userId === userId);
          if (person) next.set(userId, person);
        }
        return next;
      });
      setFailure(null);
    },
    [candidates],
  );

  const create = useCallback(async () => {
    const members = [...selected.values()];
    const [only] = members;
    if (pending || !only) return;
    setPending(true);
    setFailure(null);
    try {
      const roomId = isGroupSelection(members.length)
        ? await createGroup(
            client,
            groupName.trim() || members.map((member) => member.name).join(", "),
            members.map((member) => member.userId),
          )
        : await createDirect(client, only.userId);
      router.replace({ pathname: "/chat/[roomId]", params: { roomId } });
    } catch {
      setFailure(t.createFailed);
    } finally {
      setPending(false);
    }
  }, [client, groupName, pending, router, selected]);

  return (
    <NewConversationView
      query={query}
      people={people}
      groupName={groupName}
      pending={pending}
      failure={failure}
      onQuery={setQuery}
      onToggle={toggle}
      onGroupName={setGroupName}
      onCancel={() => router.back()}
      onCreate={() => void create()}
    />
  );
}

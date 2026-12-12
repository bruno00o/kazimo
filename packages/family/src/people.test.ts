import { describe, expect, test } from "bun:test";
import { knownPeopleOf, pickablePeople } from "./people";
import type { Conversation } from "./session";

const conversation = (
  id: string,
  kind: Conversation["kind"],
  members: { userId: string; name: string }[],
): Conversation => ({
  id,
  name: id,
  kind,
  otherUserId: kind === "person" ? (members[0]?.userId ?? null) : null,
  members,
  avatarUrl: null,
  preview: null,
  lastActive: 0,
  unread: 0,
  muted: false,
  encrypted: true,
});

const RUI = { userId: "@rui:s.org", name: "Rui" };
const ANA = { userId: "@ana:s.org", name: "Ana" };
const FRAME = { userId: "@frame:s.org", name: "Grandma" };

describe("knownPeopleOf", () => {
  test("collects each member once, sorted by name, without the excluded ones", () => {
    const people = knownPeopleOf(
      [conversation("!a", "person", [RUI]), conversation("!b", "group", [RUI, ANA, FRAME])],
      new Set([FRAME.userId]),
    );
    expect(people.map((person) => person.name)).toEqual(["Ana", "Rui"]);
  });
});

describe("pickablePeople", () => {
  const known = [
    { ...ANA, avatarUrl: null },
    { ...RUI, avatarUrl: null },
  ];

  test("filters the known people by name", () => {
    const people = pickablePeople({
      known,
      found: [],
      query: "ru",
      defaultServer: "s.org",
      excluded: new Set(),
    });
    expect(people.map((person) => person.userId)).toEqual([RUI.userId]);
  });

  test("adds a typed address that nobody matched", () => {
    const people = pickablePeople({
      known,
      found: [],
      query: "@tiago",
      defaultServer: "s.org",
      excluded: new Set(),
    });
    expect(people).toEqual([{ userId: "@tiago:s.org", name: "tiago", avatarUrl: null }]);
  });

  test("merges search results without duplicates or excluded people", () => {
    const people = pickablePeople({
      known,
      found: [
        { ...RUI, avatarUrl: "mxc://s.org/rui" },
        { ...FRAME, avatarUrl: null },
      ],
      query: "",
      defaultServer: "s.org",
      excluded: new Set([FRAME.userId]),
    });
    expect(people.map((person) => person.userId)).toEqual([ANA.userId, RUI.userId]);
  });
});

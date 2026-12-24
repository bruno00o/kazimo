import { describe, expect, test } from "bun:test";
import { controlAdminsOf, roomCreatorsOf } from "./control-admins";

const FRAME = "@frame:example.org";
const INSTALLER = "@maria:example.org";
const RUI = "@rui:example.org";

const authority = (additionalCreators: unknown, users: Record<string, unknown>) => ({
  creatorId: FRAME,
  createContent: { additional_creators: additionalCreators },
  powerLevels: { users },
});

describe("roomCreatorsOf", () => {
  test("joins the sender of the create event and the additional creators", () => {
    expect([...roomCreatorsOf(authority([INSTALLER, 12], {}))].sort()).toEqual([FRAME, INSTALLER]);
  });

  test("reads an older room, which has no additional creators", () => {
    expect([...roomCreatorsOf(authority(undefined, {}))]).toEqual([FRAME]);
    expect([...roomCreatorsOf({ creatorId: null, createContent: null, powerLevels: null })]).toEqual([]);
  });
});

describe("controlAdminsOf", () => {
  test("counts creators and members at the admin level, never the frame itself", () => {
    const members = [FRAME, INSTALLER, RUI, "@bea:example.org"];
    const room = authority([INSTALLER], { [RUI]: 100, "@bea:example.org": 50 });
    expect(controlAdminsOf(room, members, FRAME)).toEqual([INSTALLER, RUI]);
  });

  test("only looks at the members it is given", () => {
    expect(controlAdminsOf(authority([INSTALLER], { [RUI]: 100 }), [RUI], FRAME)).toEqual([RUI]);
  });
});

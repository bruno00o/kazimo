import type { PersonTint } from "@kazimo/shared";
import type { FrameInfo } from "../frame-context";
import type { RoomInvite } from "../rooms";
import type { ConversationModel, FrameCardModel } from "../screens/conversations";
import type { ChatItem } from "../timeline";

export const GALLERY_MARKER = "kazimo-dev-gallery";

const SERVER = "family.example";
const DAY = 86_400_000;

export const idOf = (localpart: string): string => `@${localpart}:${SERVER}`;

export type FixturePerson = { userId: string; name: string; tint: PersonTint };

const person = (localpart: string, name: string, tint: PersonTint): FixturePerson => ({
  userId: idOf(localpart),
  name,
  tint,
});

export const INES = person("ines", "Inês", "petroleo");
export const RUI = person("rui", "Rui", "ambar");
export const MARIA = person("maria", "Maria do Carmo", "violeta");
export const TIAGO = person("tiago", "Tiago", "mimosa");
export const JOAO = person("joao", "João", "tijolo");
export const ANA = person("ana", "Ana", "cortica");

export const FAMILY = [INES, RUI, MARIA, TIAGO, JOAO, ANA] as const;

export const FRAME_NAME = "Grandma";
export const FRAME_USER_ID = idOf("frame");
export const FRAME_ROOM_ID = `!frame:${SERVER}`;

export const BLURHASH = {
  tulips: "LKO2:N%2Tw=w]~RBVZRi};RPxuwH",
  robin: "LEHV6nWB2yk8pyo0adR*.7kCMdnj",
  aurora: "L6PZfSi_.AyE_3t7t7R**0o#DgR4",
  grandma: "LGF5]+Yk^6#M@-5c,1J5@[or[Q6.",
  rui: "L8Fhs{~q00Rj4n%M%MRj00IU?bt7",
  you: "LHEVTZ~q%MRj4n%MayRj00Rj?bxu",
} as const;

export const frameInfo = (withFrame: boolean): FrameInfo => ({
  loaded: true,
  userId: withFrame ? FRAME_USER_ID : null,
  roomId: withFrame ? FRAME_ROOM_ID : null,
  roomJoined: withFrame,
  link: withFrame ? { frameUserId: FRAME_USER_ID, controlRoomId: `!control:${SERVER}` } : null,
  frameUserIds: withFrame ? [FRAME_USER_ID] : [],
  adminElsewhere: false,
  name: withFrame ? FRAME_NAME : null,
  manageable: true,
  contacts: FAMILY.map(({ userId, name, tint }) => ({ userId, name, tint })),
});

const todayAt = (hours: number, minutes: number): number => {
  const date = new Date();
  date.setHours(hours, minutes, 0, 0);
  return date.getTime();
};

const daysAgoAt = (days: number, hours: number, minutes: number): number =>
  todayAt(hours, minutes) - days * DAY;

export const frameCard = (): FrameCardModel => ({
  roomId: FRAME_ROOM_ID,
  name: FRAME_NAME,
  avatarUrl: null,
  preview: {
    kind: "text",
    body: "Thank you for the tulips, they're so lovely.",
    author: { mine: false, name: "" },
  },
  lastActive: todayAt(16, 32),
  unread: 1,
});

const direct = (
  who: FixturePerson,
  preview: ConversationModel["preview"],
  lastActive: number,
  extra: Partial<ConversationModel> = {},
): ConversationModel => ({
  id: `!${who.userId.slice(1, who.userId.indexOf(":"))}:${SERVER}`,
  name: who.name,
  kind: "person",
  avatarUrl: null,
  preview,
  lastActive,
  unread: 0,
  muted: false,
  look: { kind: "person", tint: who.tint },
  ...extra,
});

const theirs = (body: string) => ({ kind: "text" as const, body, author: { mine: false, name: "" } });
const mine = (body: string) => ({ kind: "text" as const, body, author: { mine: true, name: "" } });

export const conversationRows = (): ConversationModel[] => [
  {
    id: `!cousins:${SERVER}`,
    name: "Cousins",
    kind: "group",
    avatarUrl: null,
    preview: { kind: "text", body: "Lunch on Sunday?", author: { mine: false, name: RUI.name } },
    lastActive: todayAt(15, 2),
    unread: 3,
    muted: false,
    look: {
      kind: "group",
      members: [
        { name: RUI.name, tint: RUI.tint },
        { name: MARIA.name, tint: MARIA.tint },
      ],
    },
  },
  direct(RUI, { kind: "photo", author: { mine: false, name: "" } }, todayAt(14, 10)),
  direct(MARIA, theirs("See you later, lots of love"), daysAgoAt(1, 19, 40), { muted: true }),
  direct(TIAGO, mine("Shall we call tonight?"), daysAgoAt(1, 18, 5)),
  direct(JOAO, theirs("Thanks for the photo"), daysAgoAt(3, 11, 20)),
  direct(ANA, mine("Love to all the family"), daysAgoAt(9, 9, 15)),
];

export const NO_INVITES: RoomInvite[] = [];

let sequence = 0;
const nextId = (): string => {
  sequence += 1;
  return `$fixture${sequence}`;
};

const ownership = (isMine: boolean, delivery: "pending" | "sent" | "read", failed = false) => ({
  mine: isMine,
  delivery,
  failed,
});

const text = (
  who: FixturePerson | null,
  body: string,
  timestamp: number,
  delivery: "pending" | "sent" | "read" = "sent",
  failed = false,
): ChatItem => ({
  kind: "text",
  body,
  id: nextId(),
  senderId: who?.userId ?? INES.userId,
  senderName: who?.name ?? INES.name,
  timestamp,
  ...ownership(who === null, delivery, failed),
});

const image = (
  who: FixturePerson | null,
  blurhash: string,
  width: number,
  height: number,
  timestamp: number,
  caption: string | null = null,
  delivery: "pending" | "sent" | "read" = "sent",
): ChatItem => ({
  kind: "image",
  mxc: `mxc://${SERVER}/${blurhash.length}${timestamp}`,
  width,
  height,
  blurhash,
  caption,
  id: nextId(),
  senderId: who?.userId ?? INES.userId,
  senderName: who?.name ?? INES.name,
  timestamp,
  ...ownership(who === null, delivery),
});

const unsupported = (who: FixturePerson, timestamp: number): ChatItem => ({
  kind: "unsupported",
  id: nextId(),
  senderId: who.userId,
  senderName: who.name,
  timestamp,
  ...ownership(false, "sent"),
});

const marker = (timestamp: number): ChatItem => ({ kind: "dayMarker", id: `day:${timestamp}`, timestamp });

const GRANDMA: FixturePerson = { userId: FRAME_USER_ID, name: FRAME_NAME, tint: "petroleo" };

export const frameChat = (): ChatItem[] => [
  marker(todayAt(16, 0)),
  image(null, BLURHASH.tulips, 1536, 2048, todayAt(16, 18), null, "read"),
  text(null, "Look at the tulips in the garden, Grandma", todayAt(16, 18), "read"),
  text(GRANDMA, "Thank you for the tulips, they're so lovely. They're already on my frame.", todayAt(16, 32)),
];

export const ruiChat = (): ChatItem[] => [
  marker(daysAgoAt(1, 12, 0)),
  text(RUI, "Are you going to Grandma's on Sunday?", daysAgoAt(1, 12, 4)),
  text(null, "Yes, around 15:00. I'm bringing her the printed photos.", daysAgoAt(1, 12, 9), "read"),
  marker(todayAt(9, 0)),
  image(RUI, BLURHASH.robin, 2048, 1638, todayAt(9, 12)),
  text(RUI, "It was on the balcony this morning", todayAt(9, 12)),
  unsupported(RUI, todayAt(9, 14)),
  text(null, "Beautiful", todayAt(9, 20), "sent"),
  text(null, "Can you send it to Grandma too?", todayAt(9, 21), "pending", true),
  text(null, "She will love it", todayAt(9, 22), "pending"),
];

export const SAMPLE_KEY_ROWS = ["EsTj 3yhv 9KcP Lm2Q", "rX7d Bn4W uF8a Zk6t", "Hq1R pV5s Yw3N gC9e"];
export const SAMPLE_WRONG_KEY = "EsTj 3yhv 9KcP Lm2Q rX7d Bn4W uF8a Zk6t Hq1R pV5s Yw3N gC9o";

export const startedSecondsAgo = (seconds: number): number => Date.now() - seconds * 1000;

export const RINGING_SECONDS = 12;
export const CALL_SECONDS = 272;
export const GROUP_CALL_SECONDS = 725;

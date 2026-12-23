import { type FrameContact, fallbackTint, type PersonTint } from "@kazimo/shared";
import type { ClientLike } from "@unomed/react-native-matrix-sdk";
import { createContext, type ReactNode, use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type FrameLink, frameAccess, frameContacts, frameDirectRoom, profileName } from "./frame";
import { isJoinedRoom } from "./rooms";

export type FrameInfo = {
  loaded: boolean;
  userId: string | null;
  roomId: string | null;
  roomJoined: boolean;
  link: FrameLink | null;
  frameUserIds: string[];
  adminElsewhere: boolean;
  name: string | null;
  manageable: boolean;
  contacts: FrameContact[];
};

export type FrameState = FrameInfo & {
  tintOf: (userId: string) => PersonTint;
  refresh: () => void;
};

const NO_FRAME: FrameInfo = {
  loaded: false,
  userId: null,
  roomId: null,
  roomJoined: false,
  link: null,
  frameUserIds: [],
  adminElsewhere: false,
  name: null,
  manageable: false,
  contacts: [],
};

const tintsOf = (contacts: readonly FrameContact[]): ReadonlyMap<string, PersonTint> =>
  new Map(contacts.flatMap((contact) => (contact.tint ? [[contact.userId, contact.tint] as const] : [])));

const frameStateOf = (info: FrameInfo, refresh: () => void): FrameState => {
  const tints = tintsOf(info.contacts);
  return { ...info, tintOf: (userId) => tints.get(userId) ?? fallbackTint(userId), refresh };
};

const FrameContext = createContext<FrameState>(frameStateOf(NO_FRAME, () => {}));

export const useFrame = (): FrameState => use(FrameContext);

const loadFrame = async (client: ClientLike): Promise<FrameInfo> => {
  const access = await frameAccess(client);
  const userId = access.link?.frameUserId ?? access.frameUserIds[0] ?? null;
  const [roomId, name, contacts] = await Promise.all([
    frameDirectRoom(client).catch(() => null),
    userId ? profileName(client, userId).catch(() => "") : Promise.resolve(""),
    access.link ? frameContacts(client, access.link.controlRoomId).catch(() => []) : Promise.resolve([]),
  ]);
  const roomJoined = roomId ? await isJoinedRoom(client, roomId).catch(() => false) : false;
  return {
    loaded: true,
    userId,
    roomId,
    roomJoined,
    link: access.link,
    frameUserIds: access.frameUserIds,
    adminElsewhere: access.adminElsewhere,
    name: name.length > 0 ? name : null,
    manageable: access.link !== null || !access.adminElsewhere,
    contacts,
  };
};

export function FrameProvider({ client, children }: { client: ClientLike; children: ReactNode }) {
  const [info, setInfo] = useState<FrameInfo>(NO_FRAME);
  const alive = useRef(true);

  const refresh = useCallback(() => {
    void loadFrame(client)
      .catch(() => ({ ...NO_FRAME, loaded: true, manageable: true }))
      .then((loaded) => {
        if (alive.current) setInfo(loaded);
      });
  }, [client]);

  useEffect(() => {
    alive.current = true;
    refresh();
    return () => {
      alive.current = false;
    };
  }, [refresh]);

  const state = useMemo(() => frameStateOf(info, refresh), [info, refresh]);
  return <FrameContext value={state}>{children}</FrameContext>;
}

export function StaticFrameProvider({ info, children }: { info: FrameInfo; children: ReactNode }) {
  const state = useMemo(() => frameStateOf(info, () => {}), [info]);
  return <FrameContext value={state}>{children}</FrameContext>;
}

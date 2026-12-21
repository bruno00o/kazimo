import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert } from "react-native";
import { type MenuAction, openActionsAlert } from "../../src/ContextMenu";
import { frameScopeOf } from "../../src/frame";
import { useFrame } from "../../src/frame-context";
import { haptic } from "../../src/haptics";
import { appStrings } from "../../src/i18n";
import { acceptInvite, declineInvite, localpartOf, pendingInvites, type RoomInvite } from "../../src/rooms";
import {
  type ConversationModel,
  ConversationsView,
  type FrameCardModel,
} from "../../src/screens/conversations";
import {
  type Conversation,
  type ConversationsSubscription,
  conversations,
  leaveConversation,
  markRead,
  reconnect,
  setRoomMuted,
  subscribeConversations,
  watchConnectivity,
} from "../../src/session";
import { useSession } from "../../src/session-context";

const t = appStrings();

const MARK_READ_ACTION = "markRead";
const MUTE_ACTION = "mute";
const LEAVE_ACTION = "leave";

export default function Home() {
  const { client, sync, signOut, identity } = useSession();
  const frame = useFrame();
  const router = useRouter();
  const [list, setList] = useState<Conversation[] | null>(null);
  const [invites, setInvites] = useState<RoomInvite[]>([]);
  const [working, setWorking] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const { tintOf, refresh: refreshFrame } = frame;

  const scope = useMemo(
    () =>
      frameScopeOf({
        link: frame.link,
        frameUserIds: frame.frameUserIds,
        adminElsewhere: frame.adminElsewhere,
      }),
    [frame.link, frame.frameUserIds, frame.adminElsewhere],
  );

  const refreshList = useCallback(() => {
    void conversations(client)
      .then(setList)
      .catch(() => {});
  }, [client]);

  const refreshInvites = useCallback(() => {
    if (!frame.loaded) return;
    void pendingInvites(client, scope, refreshFrame)
      .then(setInvites)
      .catch(() => {});
  }, [client, scope, frame.loaded, refreshFrame]);

  const refresh = useCallback(() => {
    refreshList();
    refreshInvites();
  }, [refreshInvites, refreshList]);

  useEffect(() => {
    let started: ConversationsSubscription | null = null;
    let cancelled = false;
    void subscribeConversations(client, sync, (next) => {
      setList(next);
      refreshInvites();
    })
      .then((subscription) => {
        if (cancelled) subscription.stop();
        else started = subscription;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      started?.stop();
    };
  }, [client, sync, refreshInvites]);

  useEffect(() => {
    let stop: (() => void) | null = null;
    let cancelled = false;
    void watchConnectivity(sync, setOffline)
      .then((off) => {
        if (cancelled) off();
        else stop = off;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [sync]);

  useFocusEffect(refresh);

  const answerInvite = useCallback(
    (invite: RoomInvite, join: boolean) => {
      setWorking(invite.roomId);
      const done = join ? acceptInvite(client, invite.roomId) : declineInvite(client, invite.roomId);
      void done
        .then(() => {
          setInvites((current) => current.filter((pending) => pending.roomId !== invite.roomId));
          refreshList();
          frame.refresh();
        })
        .catch(() => Alert.alert(t.inviteFailed))
        .finally(() => setWorking(null));
    },
    [client, refreshList, frame],
  );

  const confirmLeave = useCallback(
    (conversation: ConversationModel) => {
      Alert.alert(t.leaveConversation, t.leaveConfirmBody, [
        { text: t.cancel, style: "cancel" },
        {
          text: t.leave,
          style: "destructive",
          onPress: () => {
            void leaveConversation(client, conversation.id).then(refreshList);
          },
        },
      ]);
    },
    [client, refreshList],
  );

  const runAction = useCallback(
    (actionKey: string, conversation: ConversationModel) => {
      if (actionKey === MARK_READ_ACTION) void markRead(client, conversation.id).then(refreshList);
      if (actionKey === MUTE_ACTION)
        void setRoomMuted(client, conversation.id, !conversation.muted).then(refreshList);
      if (actionKey === LEAVE_ACTION) confirmLeave(conversation);
    },
    [client, confirmLeave, refreshList],
  );

  const actionsFor = useCallback(
    (conversation: ConversationModel): MenuAction[] => [
      { key: MARK_READ_ACTION, title: t.markRead, systemImage: "checkmark.circle" },
      {
        key: MUTE_ACTION,
        title: conversation.muted ? t.unmute : t.mute,
        systemImage: conversation.muted ? "bell" : "bell.slash",
      },
      {
        key: LEAVE_ACTION,
        title: t.leaveConversation,
        systemImage: "rectangle.portrait.and.arrow.right",
        destructive: true,
      },
    ],
    [],
  );

  const confirmSignOut = useCallback(() => {
    Alert.alert(localpartOf(identity.userId), undefined, [
      { text: t.cancel, style: "cancel" },
      { text: t.signOut, style: "destructive", onPress: () => void signOut() },
    ]);
  }, [identity.userId, signOut]);

  const frameConversation = list?.find((conversation) => conversation.id === frame.roomId) ?? null;
  const controlRoomId = frame.link?.controlRoomId ?? null;

  const card: FrameCardModel | null = frameConversation
    ? {
        roomId: frameConversation.id,
        name: frame.name ?? frameConversation.name,
        avatarUrl: frameConversation.avatarUrl,
        preview: frameConversation.preview,
        lastActive: frameConversation.lastActive,
        unread: frameConversation.unread,
      }
    : null;

  const rows = useMemo<ConversationModel[]>(
    () =>
      (list ?? [])
        .filter((conversation) => conversation.id !== controlRoomId && conversation.id !== frame.roomId)
        .map((conversation) => ({
          ...conversation,
          look:
            conversation.kind === "group"
              ? {
                  kind: "group",
                  members: conversation.members.map((member) => ({
                    name: member.name,
                    tint: tintOf(member.userId),
                  })),
                }
              : { kind: "person", tint: tintOf(conversation.otherUserId ?? conversation.id) },
        })),
    [list, controlRoomId, frame.roomId, tintOf],
  );

  const openRoom = useCallback(
    (roomId: string) => router.push({ pathname: "/chat/[roomId]", params: { roomId } }),
    [router],
  );

  const handlers = {
    onSignOut: confirmSignOut,
    onFrame: () => router.push("/frame"),
    onNew: () => router.push("/new"),
    onOpen: openRoom,
    onFramePhoto: () => {
      if (frame.roomId)
        router.push({ pathname: "/chat/[roomId]", params: { roomId: frame.roomId, attach: "1" } });
    },
    onFrameCall: () => {
      if (frame.roomId)
        router.push({
          pathname: "/call/[roomId]",
          params: { roomId: frame.roomId, video: "1", direction: "out" },
        });
    },
    onRetry: () => void reconnect(sync).catch(() => {}),
    onPair: () => router.push("/pair"),
    onAcceptInvite: (invite: RoomInvite) => answerInvite(invite, true),
    onDeclineInvite: (invite: RoomInvite) => answerInvite(invite, false),
    actionsFor,
    onAction: runAction,
    onFallbackActions: (conversation: ConversationModel) => {
      haptic.press();
      openActionsAlert(conversation.name, actionsFor(conversation), t.cancel, (key) =>
        runAction(key, conversation),
      );
    },
  };

  return (
    <ConversationsView
      me={{ name: localpartOf(identity.userId), tint: tintOf(identity.userId) }}
      frame={card}
      conversations={rows}
      invites={invites}
      busyInviteId={working}
      offline={offline}
      loading={list === null || !frame.loaded}
      frameButton={frame.loaded && frame.manageable && frame.link !== null}
      canPair={frame.loaded && frame.manageable}
      now={Date.now()}
      handlers={handlers}
    />
  );
}

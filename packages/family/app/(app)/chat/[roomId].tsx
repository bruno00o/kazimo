import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert } from "react-native";
import { sendDraft } from "../../../src/composer";
import { useFrame } from "../../../src/frame-context";
import { appStrings } from "../../../src/i18n";
import { blurhashOf, type MediaRef, pickPhoto, preparePhoto } from "../../../src/media";
import { ChatView, type UploadingPhoto } from "../../../src/screens/chat";
import { type Conversation, conversationFor } from "../../../src/session";
import { useSession } from "../../../src/session-context";
import { type ChatItem, openTimeline, type TimelineSource } from "../../../src/timeline";
import type { AvatarLook } from "../../../src/ui";

const t = appStrings();

const READ_RECEIPT_DELAY_MS = 400;
const TYPING_THROTTLE_MS = 4000;
const NEVER_TYPED = 0;
const ATTACH_PARAM = "1";

export default function ChatScreen() {
  const { roomId, attach: attachOnOpen } = useLocalSearchParams<{ roomId: string; attach?: string }>();
  const router = useRouter();
  const { client, link, identity } = useSession();
  const frame = useFrame();

  const source = useRef<TimelineSource | null>(null);
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [items, setItems] = useState<ChatItem[] | null>(null);
  const [opened, setOpened] = useState(false);
  const [draft, setDraft] = useState("");
  const [hasOlder, setHasOlder] = useState(true);
  const [typists, setTypists] = useState<string[]>([]);
  const [uploading, setUploading] = useState<UploadingPhoto | null>(null);
  const loadingOlder = useRef(false);
  const typingSentAt = useRef(NEVER_TYPED);
  const onScreen = useRef(true);
  const attachedOnOpen = useRef(false);

  useEffect(
    () => () => {
      onScreen.current = false;
    },
    [],
  );

  useEffect(() => {
    if (!roomId) return;
    let cancelled = false;
    void conversationFor(client, roomId)
      .then((found) => {
        if (!cancelled) setConversation(found);
      })
      .catch((error) => console.error("conversation not found", error));
    return () => {
      cancelled = true;
    };
  }, [client, roomId]);

  useEffect(() => {
    if (!roomId) return;
    let cancelled = false;
    void openTimeline(client, roomId, identity.userId)
      .then((timeline) => {
        if (!timeline) return;
        if (cancelled) {
          timeline.stop();
          return;
        }
        const show = () => {
          if (timeline.settled()) setItems(timeline.items());
        };
        source.current = timeline;
        setOpened(true);
        show();
        timeline.subscribe(show);
        timeline.subscribeTyping(setTypists);
      })
      .catch((error) => console.error("conversation failed to open", error));
    return () => {
      cancelled = true;
      source.current?.stop();
      source.current = null;
      setOpened(false);
    };
  }, [client, roomId, identity.userId]);

  useEffect(() => {
    if (items === null) return;
    const timer = setTimeout(() => {
      void source.current?.markLatestRead().catch(() => {});
    }, READ_RECEIPT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [items]);

  useEffect(
    () => () => {
      if (typingSentAt.current !== NEVER_TYPED) void source.current?.setTyping(false).catch(() => {});
    },
    [],
  );

  const loadOlder = useCallback(() => {
    const current = source.current;
    if (!current || !hasOlder || loadingOlder.current) return;
    loadingOlder.current = true;
    void current
      .loadOlder()
      .then(setHasOlder)
      .catch(() => {})
      .finally(() => {
        loadingOlder.current = false;
      });
  }, [hasOlder]);

  useEffect(
    () =>
      link.watchOffline((offline) => {
        if (!offline && source.current?.items().length === 0) loadOlder();
      }),
    [link, loadOlder],
  );

  const stopTyping = useCallback(() => {
    if (typingSentAt.current === NEVER_TYPED) return;
    typingSentAt.current = NEVER_TYPED;
    void source.current?.setTyping(false).catch(() => {});
  }, []);

  const edit = useCallback(
    (text: string) => {
      setDraft(text);
      if (!text.trim()) {
        stopTyping();
        return;
      }
      const now = Date.now();
      if (now - typingSentAt.current < TYPING_THROTTLE_MS) return;
      typingSentAt.current = now;
      void source.current?.setTyping(true).catch(() => {});
    },
    [stopTyping],
  );

  const send = useCallback(() => {
    stopTyping();
    void sendDraft(source.current, draft, setDraft);
  }, [draft, stopTyping]);

  const attach = useCallback(async () => {
    const current = source.current;
    if (!current) return;
    try {
      const picked = await pickPhoto();
      if (!picked) return;
      const prepared = await preparePhoto(picked.uri);
      setUploading({ uri: prepared.uri, blurhash: null, width: prepared.width, height: prepared.height });
      const blurhash = await blurhashOf(prepared.uri);
      await current.sendPhoto({ ...prepared, blurhash });
    } catch {
      Alert.alert(t.photoSendFailed);
    } finally {
      if (onScreen.current) setUploading(null);
    }
  }, []);

  useEffect(() => {
    if (attachOnOpen !== ATTACH_PARAM || items === null || attachedOnOpen.current) return;
    attachedOnOpen.current = true;
    void attach();
  }, [attachOnOpen, items, attach]);

  const mediaOf = useCallback(
    (mxc: string): MediaRef => ({ mxc, json: source.current?.mediaSourceOf(mxc) ?? null }),
    [],
  );

  const withFrame = roomId !== undefined && roomId === frame.roomId;
  const { tintOf } = frame;

  const header = useMemo(() => {
    if (!conversation) return null;
    const look: AvatarLook = withFrame
      ? { kind: "frame" }
      : conversation.kind === "group"
        ? {
            kind: "group",
            members: conversation.members.map((member) => ({
              name: member.name,
              tint: tintOf(member.userId),
            })),
          }
        : { kind: "person", tint: tintOf(conversation.otherUserId ?? conversation.id) };
    return {
      name: withFrame && frame.name ? frame.name : conversation.name,
      look,
      avatarUrl: conversation.kind === "person" ? conversation.avatarUrl : null,
      subtitle: withFrame ? t.kazimoFrame : null,
    };
  }, [conversation, withFrame, frame.name, tintOf]);

  const handlers = useMemo(
    () => ({
      onCall: (video: boolean) => {
        if (!roomId) return;
        router.push({
          pathname: "/call/[roomId]",
          params: { roomId, video: video ? "1" : "0", direction: "out" },
        });
      },
      onDraft: edit,
      onSend: send,
      onAttach: () => void attach(),
      onRetry: (itemId: string) => void source.current?.retry(itemId).catch(() => {}),
      onDiscard: (itemId: string) => void source.current?.discard(itemId).catch(() => {}),
      onLoadOlder: loadOlder,
    }),
    [router, roomId, edit, send, attach, loadOlder],
  );

  if (!roomId || !conversation || !header) return null;

  return (
    <ChatView
      header={header}
      items={items}
      group={conversation.kind === "group"}
      readerName={withFrame ? header.name : null}
      typing={typists}
      uploading={uploading}
      draft={draft}
      canSend={opened}
      now={Date.now()}
      mediaOf={mediaOf}
      handlers={handlers}
    />
  );
}

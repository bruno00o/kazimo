import { useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CallView } from "../../../src/CallView";
import { type CallEnding, startsWithVideo } from "../../../src/call-rules";
import type { CallScreen as CallScreenHandle } from "../../../src/call-screens";
import { fill } from "../../../src/format";
import { useFrame } from "../../../src/frame-context";
import { appStrings } from "../../../src/i18n";
import { type CallLook, CallNoAnswerView } from "../../../src/screens/call";
import { conversationFor } from "../../../src/session";
import { useSession } from "../../../src/session-context";

const t = appStrings();

const OUTGOING_PARAM = "out";

const endingText = (ending: CallEnding, name: string): { title: string; body: string } => {
  switch (ending) {
    case "failed":
      return { title: t.callFailed, body: t.callFailedBody };
    case "unprotected":
      return { title: t.callUnprotectedTitle, body: t.callUnprotectedBody };
    case "over":
      return { title: t.callOverTitle, body: fill(t.callOverBody, { name }) };
    case "unanswered":
      return { title: fill(t.noAnswerTitle, { name }), body: fill(t.noAnswerBody, { name }) };
  }
};

export default function CallScreen() {
  const { roomId, video, direction } = useLocalSearchParams<{
    roomId: string;
    video?: string;
    direction?: string;
  }>();
  const router = useRouter();
  const { client, homeserver, center, registerCallScreen } = useSession();
  const frame = useFrame();
  const [ending, setEnding] = useState<CallEnding | null>(null);
  const [otherUserId, setOtherUserId] = useState<string | null>(null);

  useEffect(() => {
    if (!roomId) return;
    let cancelled = false;
    void conversationFor(client, roomId)
      .then((found) => {
        if (!cancelled) setOtherUserId(found?.otherUserId ?? null);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [client, roomId]);

  const screenRef = useRef<CallScreenHandle | null>(null);
  useEffect(() => {
    if (!roomId) return;
    const screen = registerCallScreen(roomId, () => router.back());
    screenRef.current = screen;
    return screen.unregister;
  }, [roomId, registerCallScreen, router]);

  const room = roomId ? client.getRoom(roomId) : undefined;
  const withFrame = roomId !== undefined && roomId === frame.roomId;
  const title = withFrame && frame.name ? frame.name : (room?.displayName() ?? "");
  const { tintOf } = frame;
  const [withVideo] = useState(() => startsWithVideo(video, withFrame));

  const identity = useMemo(() => {
    const lookOf = (userId: string): CallLook =>
      userId === frame.userId ? { kind: "frame" } : { kind: "person", tint: tintOf(userId) };
    const look: CallLook = withFrame
      ? { kind: "frame" }
      : { kind: "person", tint: tintOf(otherUserId ?? roomId ?? "") };
    return {
      title,
      look,
      video: withVideo,
      outgoing: direction === OUTGOING_PARAM,
      lookOf,
    };
  }, [title, withFrame, tintOf, otherUserId, roomId, frame.userId, withVideo, direction]);

  const end = useCallback(
    (reason: CallEnding) => {
      if (roomId && screenRef.current?.isCurrent()) center?.hangup(roomId, withFrame);
      setEnding(reason);
    },
    [center, roomId, withFrame],
  );

  const leave = useCallback(() => {
    if (!roomId || !screenRef.current?.isCurrent()) {
      setEnding("over");
      return;
    }
    center?.hangup(roomId, withFrame);
    router.back();
  }, [center, roomId, withFrame, router]);

  if (!roomId) return null;

  return (
    <>
      {ending ? (
        <CallNoAnswerView
          name={identity.title}
          look={identity.look}
          {...endingText(ending, identity.title)}
          note={null}
          onMessage={() => router.replace({ pathname: "/chat/[roomId]", params: { roomId } })}
          onClose={() => router.back()}
        />
      ) : (
        <CallView
          client={client}
          homeserver={homeserver}
          roomId={roomId}
          identity={identity}
          onLeave={leave}
          onEnd={end}
        />
      )}
      <StatusBar style="light" />
    </>
  );
}

import { useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CallView } from "../../../src/CallView";
import { fill } from "../../../src/format";
import { useFrame } from "../../../src/frame-context";
import { appStrings } from "../../../src/i18n";
import { type CallLook, CallNoAnswerView } from "../../../src/screens/call";
import { conversationFor } from "../../../src/session";
import { useSession } from "../../../src/session-context";

const t = appStrings();

const AUDIO_ONLY_PARAM = "0";
const OUTGOING_PARAM = "out";

export default function CallScreen() {
  const { roomId, video, direction } = useLocalSearchParams<{
    roomId: string;
    video?: string;
    direction?: string;
  }>();
  const router = useRouter();
  const { client, homeserver, center, registerCallDismiss } = useSession();
  const frame = useFrame();
  const [unanswered, setUnanswered] = useState(false);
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

  useEffect(() => {
    if (!roomId) return;
    return registerCallDismiss(roomId, () => router.back());
  }, [roomId, registerCallDismiss, router]);

  const room = roomId ? client.getRoom(roomId) : undefined;
  const withFrame = roomId !== undefined && roomId === frame.roomId;
  const title = withFrame && frame.name ? frame.name : (room?.displayName() ?? "");
  const { tintOf } = frame;

  const identity = useMemo(() => {
    const lookOf = (userId: string): CallLook =>
      userId === frame.userId ? { kind: "frame" } : { kind: "person", tint: tintOf(userId) };
    const look: CallLook = withFrame
      ? { kind: "frame" }
      : { kind: "person", tint: tintOf(otherUserId ?? roomId ?? "") };
    return {
      title,
      look,
      video: video !== AUDIO_ONLY_PARAM,
      outgoing: direction === OUTGOING_PARAM,
      lookOf,
    };
  }, [title, withFrame, tintOf, otherUserId, roomId, frame.userId, video, direction]);

  const leave = useCallback(() => {
    if (roomId) center?.hangup(roomId);
    router.back();
  }, [center, roomId, router]);

  const giveUp = useCallback(() => {
    if (roomId) center?.hangup(roomId);
    setUnanswered(true);
  }, [center, roomId]);

  if (!roomId) return null;

  return (
    <>
      {unanswered ? (
        <CallNoAnswerView
          name={identity.title}
          look={identity.look}
          body={fill(t.noAnswerBody, { name: identity.title })}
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
          onNoAnswer={giveUp}
        />
      )}
      <StatusBar style="light" />
    </>
  );
}

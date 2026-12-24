import type { TrackReference } from "@livekit/components-react";
import {
  useConnectionState,
  useLocalParticipant,
  useParticipants,
  useRoomContext,
  useSpeakingParticipants,
  useTracks,
} from "@livekit/components-react";
import type { AppleAudioCategoryOption, AppleAudioConfiguration } from "@livekit/react-native";
import { AudioSession, LiveKitRoom, VideoTrack } from "@livekit/react-native";
import type { ClientLike } from "@unomed/react-native-matrix-sdk";
import { ConnectionState, type Participant, Room, Track } from "livekit-client";
import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Linking, Platform, StyleSheet } from "react-native";
import { presencePort, rtcFocusUrl, type SfuToken, sfuToken, someoneElseInCall } from "./call";
import { CALL_AUDIO_SESSION } from "./call-audio";
import { createMediaEncryption, type MediaEncryption } from "./call-e2ee";
import { startCallKeys } from "./call-key-channel";
import { openKeyDriver } from "./call-key-driver";
import type { CallKeyChannel } from "./call-keys";
import { openOutgoing } from "./call-outgoing";
import { callPresences } from "./call-presence";
import {
  aloneLimitOf,
  type BlockedDevices,
  type CallEnding,
  callerIsThere,
  permissionDenied,
} from "./call-rules";
import { visibleRemoteCount } from "./callLayout";
import { fill } from "./format";
import { appStrings } from "./i18n";
import {
  type CallControls,
  type CallLook,
  type CallNotice,
  CallRingingView,
  CallStageView,
  type CallTile,
} from "./screens/call";

const t = appStrings();

type VideoInputDevice = MediaDeviceInfo & { facing?: string };

const FRONT_FACING = "front";
const IOS_SPEAKER_OUTPUT = "force_speaker";
const IOS_ROUTED_OUTPUT = "default";
const SPEAKER_CATEGORY_OPTION: AppleAudioCategoryOption = "defaultToSpeaker";
const SPEAKER_CATEGORY_OPTIONS = CALL_AUDIO_SESSION.audioCategoryOptions ?? [];
const ROUTED_CATEGORY_OPTIONS = SPEAKER_CATEGORY_OPTIONS.filter(
  (option) => option !== SPEAKER_CATEGORY_OPTION,
);

const stateLabel: Record<ConnectionState, string | null> = {
  [ConnectionState.Disconnected]: t.stateDisconnected,
  [ConnectionState.Connecting]: t.stateConnecting,
  [ConnectionState.Connected]: null,
  [ConnectionState.Reconnecting]: t.stateReconnecting,
  [ConnectionState.SignalReconnecting]: t.stateReconnecting,
};

const appleAudioConfiguration = (speakerOn: boolean): AppleAudioConfiguration => ({
  ...CALL_AUDIO_SESSION,
  audioCategoryOptions: speakerOn ? SPEAKER_CATEGORY_OPTIONS : ROUTED_CATEGORY_OPTIONS,
});

const applyAudioRoute = async (speakerOn: boolean): Promise<void> => {
  if (Platform.OS !== "ios") return;
  await AudioSession.setAppleAudioConfiguration(appleAudioConfiguration(speakerOn));
  await AudioSession.selectAudioOutput(speakerOn ? IOS_SPEAKER_OUTPUT : IOS_ROUTED_OUTPUT);
};

const startCallAudio = async (speakerOn: boolean): Promise<void> => {
  await AudioSession.startAudioSession();
  await applyAudioRoute(speakerOn);
};

const activeVideoDevice = (
  devices: VideoInputDevice[],
  selectedDeviceId: string | undefined,
): VideoInputDevice | undefined =>
  devices.find((device) => device.deviceId === selectedDeviceId) ??
  devices.find((device) => device.facing === FRONT_FACING) ??
  devices[0];

const nextVideoDevice = (
  devices: VideoInputDevice[],
  selectedDeviceId: string | undefined,
): VideoInputDevice | undefined => {
  const active = activeVideoDevice(devices, selectedDeviceId);
  if (!active) return undefined;
  const opposite = active.facing
    ? devices.find((device) => device.facing !== undefined && device.facing !== active.facing)
    : undefined;
  return opposite ?? devices.find((device) => device.deviceId !== active.deviceId);
};

const openCallKeys = async (client: ClientLike, roomId: string): Promise<CallKeyChannel | null> => {
  try {
    return await startCallKeys(openKeyDriver(client, roomId), roomId, client.session());
  } catch (error) {
    console.log("[e2ee] key channel start failed", String(error));
    return null;
  }
};

const openSettings = (): void => {
  void Linking.openSettings().catch(() => undefined);
};

const noticeOf = (blocked: BlockedDevices | null, name: string): CallNotice | null => {
  if (blocked?.microphone) return { text: fill(t.microphoneBlocked, { name }), onSettings: openSettings };
  if (blocked?.camera) return { text: fill(t.cameraBlocked, { name }), onSettings: openSettings };
  return null;
};

const participantName = (participant: Participant): string => participant.name || participant.identity;

const userIdOfIdentity = (identity: string): string => {
  const deviceSeparator = identity.lastIndexOf(":");
  const serverSeparator = identity.indexOf(":");
  return deviceSeparator > serverSeparator ? identity.slice(0, deviceSeparator) : identity;
};

type CallIdentity = {
  title: string;
  look: CallLook;
  video: boolean;
  outgoing: boolean;
  lookOf: (userId: string) => CallLook;
};

export function CallView({
  client,
  homeserver,
  roomId,
  identity,
  onLeave,
  onEnd,
}: {
  client: ClientLike;
  homeserver: string;
  roomId: string;
  identity: CallIdentity;
  onLeave: () => void;
  onEnd: (ending: CallEnding) => void;
}) {
  const [token, setToken] = useState<SfuToken | null>(null);
  const clientRef = useRef(client);
  clientRef.current = client;
  const endRef = useRef<((ending: CallEnding) => void) | null>(onEnd);
  endRef.current = onEnd;
  const channelRef = useRef<CallKeyChannel | null>(null);
  const [encryption] = useState<MediaEncryption>(createMediaEncryption);
  const initialVideo = identity.video;
  const { outgoing } = identity;

  useEffect(() => {
    void startCallAudio(initialVideo).catch(() => {});
    return () => {
      void AudioSession.stopAudioSession().catch(() => {});
    };
  }, [initialVideo]);

  useEffect(() => () => encryption.dispose(), [encryption]);

  useEffect(
    () => () => {
      endRef.current = null;
    },
    [],
  );

  const fail = useCallback((error: unknown) => {
    console.log("[call] could not start", error instanceof Error ? error.message : String(error));
    endRef.current?.("failed");
  }, []);

  useEffect(() => {
    let cancelled = false;
    const caller = clientRef.current;
    const presence = callPresences.hold(roomId, presencePort(caller, roomId), () => endRef.current?.("over"));
    (async () => {
      try {
        const serviceUrl = await rtcFocusUrl(homeserver);
        const token = await sfuToken(serviceUrl, caller, roomId);
        if (cancelled) return;
        const channel = await openCallKeys(caller, roomId);
        if (cancelled) {
          channel?.stop();
          return;
        }
        if (!channel) {
          endRef.current?.("unprotected");
          return;
        }
        channelRef.current = channel;
        if (!outgoing && !(await callerIsThere(async () => cancelled || someoneElseInCall(caller, roomId)))) {
          endRef.current?.("over");
          return;
        }
        if (cancelled) return;
        await presence.join(serviceUrl);
        if (cancelled) return;
        setToken(token);
      } catch (error) {
        if (!cancelled) fail(error);
      }
    })();
    return () => {
      cancelled = true;
      channelRef.current?.stop();
      channelRef.current = null;
      void presence.release();
    };
  }, [homeserver, roomId, outgoing, fail]);

  if (!token) {
    return (
      <CallRingingView
        name={identity.title}
        look={identity.look}
        video={initialVideo}
        status={t.calling}
        since={null}
        selfView={null}
        controls={null}
        notice={null}
        onHangUp={onLeave}
      />
    );
  }

  return (
    <LiveKitRoom
      serverUrl={token.url}
      token={token.jwt}
      connect
      options={encryption.roomOptions}
      onError={fail}
    >
      <Stage
        identity={identity}
        encryption={encryption}
        channelRef={channelRef}
        onLeave={onLeave}
        onEnd={onEnd}
      />
    </LiveKitRoom>
  );
}

function Stage({
  identity,
  encryption,
  channelRef,
  onLeave,
  onEnd,
}: {
  identity: CallIdentity;
  encryption: MediaEncryption;
  channelRef: RefObject<CallKeyChannel | null>;
  onLeave: () => void;
  onEnd: (ending: CallEnding) => void;
}) {
  const state = useConnectionState();
  const room = useRoomContext();
  const [startedAt] = useState(() => Date.now());
  const [answeredAt, setAnsweredAt] = useState<number | null>(null);

  const [blocked, setBlocked] = useState<BlockedDevices | null>(null);
  const [hungUp] = useState(() => new AbortController());
  const endRef = useRef<((ending: CallEnding) => void) | null>(onEnd);
  endRef.current = onEnd;
  const opened = useRef(false);
  const startVideo = identity.video;

  useEffect(
    () => () => {
      endRef.current = null;
      hungUp.abort();
    },
    [hungUp],
  );

  useEffect(() => encryption.protect(room, () => endRef.current?.("unprotected")), [encryption, room]);

  useEffect(() => {
    if (state === ConnectionState.Disconnected && opened.current) endRef.current?.("over");
    const channel = channelRef.current;
    if (state !== ConnectionState.Connected || !channel) return;
    const media = encryption.sessionFor(room);
    channel.attach(media);
    if (opened.current) return;
    opened.current = true;
    void openOutgoing(() => channel.seal(media), room.localParticipant, startVideo, hungUp.signal)
      .then(setBlocked)
      .catch((error) => {
        console.log("[e2ee] outgoing media not protected", String(error));
        endRef.current?.("unprotected");
      });
  }, [state, room, encryption, channelRef, startVideo, hungUp]);

  const { localParticipant, isMicrophoneEnabled, isCameraEnabled } = useLocalParticipant();
  const tracks = useTracks([Track.Source.Camera], { onlySubscribed: false });
  const participants = useParticipants();
  const speaking = useSpeakingParticipants();
  const local = tracks.find((track) => track.participant.isLocal);

  const remotes = useMemo(() => participants.filter((participant) => !participant.isLocal), [participants]);
  const endedAlone = useRef(false);
  useEffect(() => {
    if (state !== ConnectionState.Connected) return;
    if (remotes.length > 0) {
      setAnsweredAt((current) => current ?? Date.now());
      return;
    }
    if (answeredAt === null || endedAlone.current) return;
    endedAlone.current = true;
    onLeave();
  }, [state, remotes.length, answeredAt, onLeave]);

  useEffect(() => {
    if (answeredAt !== null) return;
    const { afterMs, ending } = aloneLimitOf(identity.outgoing);
    const timer = setTimeout(() => endRef.current?.(ending), Math.max(0, startedAt + afterMs - Date.now()));
    return () => clearTimeout(timer);
  }, [identity.outgoing, answeredAt, startedAt]);

  const speakingIdentities = useMemo(
    () => new Set(speaking.map((participant) => participant.identity)),
    [speaking],
  );
  const cameraTrack = useCallback(
    (participant: Participant): TrackReference | undefined =>
      tracks.find(
        (track) => track.participant.identity === participant.identity && !track.publication.isMuted,
      ),
    [tracks],
  );

  const [speakerOn, setSpeakerOn] = useState(identity.video);
  const [videoDevices, setVideoDevices] = useState<VideoInputDevice[]>([]);
  const [selectedVideoDeviceId, setSelectedVideoDeviceId] = useState<string | undefined>(undefined);
  const switchingCamera = useRef(false);

  useEffect(() => {
    if (!isCameraEnabled) return;
    let cancelled = false;
    const listDevices = async () => {
      const devices = (await Room.getLocalDevices("videoinput", false)) as VideoInputDevice[];
      if (!cancelled) setVideoDevices(devices);
    };
    void listDevices().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isCameraEnabled]);

  const opening = blocked === null;

  const toggleMicrophone = useCallback(() => {
    if (opening) return;
    void permissionDenied(localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled)).then((microphone) =>
      setBlocked((current) => ({ camera: false, ...current, microphone })),
    );
  }, [opening, localParticipant, isMicrophoneEnabled]);

  const toggleCamera = useCallback(() => {
    if (opening) return;
    void permissionDenied(localParticipant.setCameraEnabled(!isCameraEnabled)).then((camera) =>
      setBlocked((current) => ({ microphone: false, ...current, camera })),
    );
  }, [opening, localParticipant, isCameraEnabled]);

  const flipCamera = useCallback(() => {
    if (switchingCamera.current) return;
    const next = nextVideoDevice(videoDevices, selectedVideoDeviceId);
    if (!next) return;
    switchingCamera.current = true;
    void room
      .switchActiveDevice("videoinput", next.deviceId)
      .then(() => setSelectedVideoDeviceId(next.deviceId))
      .catch(() => {})
      .finally(() => {
        switchingCamera.current = false;
      });
  }, [room, videoDevices, selectedVideoDeviceId]);

  const toggleSpeaker = useCallback(() => {
    const next = !speakerOn;
    setSpeakerOn(next);
    void applyAudioRoute(next).catch(() => {});
  }, [speakerOn]);

  const controls: CallControls = {
    micOn: isMicrophoneEnabled,
    cameraOn: isCameraEnabled,
    speakerOn,
    canFlip: isCameraEnabled && videoDevices.length > 1,
    onMic: toggleMicrophone,
    onCamera: toggleCamera,
    onFlip: flipCamera,
    onSpeaker: toggleSpeaker,
  };

  const notice = noticeOf(blocked, identity.title);

  const tileOf = (participant: Participant): CallTile => {
    const track = cameraTrack(participant);
    return {
      id: participant.identity,
      name: participant.isLocal ? t.you : participantName(participant),
      look: identity.lookOf(userIdOfIdentity(participant.identity)),
      video: track ? (
        <VideoTrack trackRef={track} objectFit="cover" mirror={participant.isLocal} style={styles.video} />
      ) : null,
      speaking: speakingIdentities.has(participant.identity),
      micOn: participant.isMicrophoneEnabled,
    };
  };

  const selfView =
    isCameraEnabled && local ? (
      <VideoTrack trackRef={local} objectFit="cover" mirror zOrder={1} style={styles.video} />
    ) : null;

  if (answeredAt === null) {
    return (
      <CallRingingView
        name={identity.title}
        look={identity.look}
        video={identity.video}
        status={stateLabel[state] ?? t.ringing}
        since={startedAt}
        selfView={selfView}
        controls={controls}
        notice={notice}
        onHangUp={onLeave}
      />
    );
  }

  const grouped = remotes.length > 1;
  const group = grouped
    ? [...remotes.slice(0, visibleRemoteCount(remotes.length)), localParticipant].map(tileOf)
    : null;

  return (
    <CallStageView
      title={identity.title}
      look={identity.look}
      since={answeredAt}
      status={stateLabel[state]}
      remote={remotes.slice(0, 1).map(tileOf)}
      group={group}
      selfView={selfView}
      controls={controls}
      notice={notice}
      onHangUp={onLeave}
    />
  );
}

const styles = StyleSheet.create({
  video: {
    flex: 1,
  },
});

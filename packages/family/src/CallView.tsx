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
import { Platform, StyleSheet } from "react-native";
import { joinRtc, leaveRtc, leaveWhenJoinSettles, rtcFocusUrl, type SfuToken, sfuToken } from "./call";
import { CALL_AUDIO_SESSION } from "./call-audio";
import { createMediaEncryption, type MediaEncryption } from "./call-e2ee";
import { startCallKeys } from "./call-key-channel";
import type { CallKeyChannel } from "./call-keys";
import { visibleRemoteCount } from "./callLayout";
import { appStrings } from "./i18n";
import {
  type CallControls,
  type CallLook,
  CallRingingView,
  CallStageView,
  type CallTile,
} from "./screens/call";

const t = appStrings();

type Load = { kind: "loading" } | { kind: "ready"; token: SfuToken } | { kind: "error"; message: string };

type VideoInputDevice = MediaDeviceInfo & { facing?: string };

const NO_ANSWER_AFTER_MS = 60_000;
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
  onNoAnswer,
}: {
  client: ClientLike;
  homeserver: string;
  roomId: string;
  identity: CallIdentity;
  onLeave: () => void;
  onNoAnswer: () => void;
}) {
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const joined = useRef<Promise<void> | null>(null);
  const clientRef = useRef(client);
  clientRef.current = client;
  const channelRef = useRef<CallKeyChannel | null>(null);
  const [encryption] = useState<MediaEncryption>(createMediaEncryption);
  const initialVideo = identity.video;

  useEffect(() => {
    void startCallAudio(initialVideo).catch(() => {});
    return () => {
      void AudioSession.stopAudioSession().catch(() => {});
    };
  }, [initialVideo]);

  useEffect(() => () => encryption.dispose(), [encryption]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const serviceUrl = await rtcFocusUrl(homeserver);
        const token = await sfuToken(serviceUrl, clientRef.current, roomId);
        if (cancelled) return;
        const channel = await startCallKeys(clientRef.current, roomId).catch((error) => {
          console.log("[e2ee] key channel start failed", String(error));
          return null;
        });
        if (cancelled) {
          channel?.stop();
          return;
        }
        channelRef.current = channel;
        const join = joinRtc(clientRef.current, roomId, serviceUrl);
        joined.current = join;
        await join;
        if (cancelled) return;
        setLoad({ kind: "ready", token });
      } catch (error) {
        if (!cancelled) {
          setLoad({ kind: "error", message: error instanceof Error ? error.message : String(error) });
        }
      }
    })();
    return () => {
      cancelled = true;
      channelRef.current?.stop();
      channelRef.current = null;
      const join = joined.current;
      joined.current = null;
      if (!join) return;
      const client = clientRef.current;
      void leaveWhenJoinSettles(join, () => leaveRtc(client, roomId));
    };
  }, [homeserver, roomId]);

  if (load.kind !== "ready") {
    return (
      <CallRingingView
        name={identity.title}
        look={identity.look}
        video={initialVideo}
        status={load.kind === "loading" ? t.calling : t.callFailed}
        since={null}
        selfView={null}
        controls={null}
        onHangUp={onLeave}
      />
    );
  }

  return (
    <LiveKitRoom
      serverUrl={load.token.url}
      token={load.token.jwt}
      connect
      audio
      video={initialVideo}
      options={encryption.roomOptions}
    >
      <Stage
        identity={identity}
        encryption={encryption}
        channelRef={channelRef}
        onLeave={onLeave}
        onNoAnswer={onNoAnswer}
      />
    </LiveKitRoom>
  );
}

function Stage({
  identity,
  encryption,
  channelRef,
  onLeave,
  onNoAnswer,
}: {
  identity: CallIdentity;
  encryption: MediaEncryption;
  channelRef: RefObject<CallKeyChannel | null>;
  onLeave: () => void;
  onNoAnswer: () => void;
}) {
  const state = useConnectionState();
  const room = useRoomContext();
  const [startedAt] = useState(() => Date.now());
  const [answeredAt, setAnsweredAt] = useState<number | null>(null);

  useEffect(() => {
    if (state !== ConnectionState.Connected) return;
    channelRef.current?.attach(encryption.sessionFor(room));
  }, [state, room, encryption, channelRef]);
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
    if (!identity.outgoing || answeredAt !== null) return;
    const timer = setTimeout(onNoAnswer, Math.max(0, startedAt + NO_ANSWER_AFTER_MS - Date.now()));
    return () => clearTimeout(timer);
  }, [identity.outgoing, answeredAt, startedAt, onNoAnswer]);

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

  const toggleMicrophone = useCallback(() => {
    void localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled).catch(() => {});
  }, [localParticipant, isMicrophoneEnabled]);

  const toggleCamera = useCallback(() => {
    void localParticipant.setCameraEnabled(!isCameraEnabled).catch(() => {});
  }, [localParticipant, isCameraEnabled]);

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
      onHangUp={onLeave}
    />
  );
}

const styles = StyleSheet.create({
  video: {
    flex: 1,
  },
});

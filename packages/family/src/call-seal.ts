import type { LocalParticipant, LocalTrackPublication, Track } from "livekit-client";
import { ParticipantEvent } from "livekit-client";

export const silenceUntilSealed = (
  local: LocalParticipant,
  isSealed: (publication: LocalTrackPublication) => boolean,
  onUnsealed: () => void,
): (() => void) => {
  const silence = (_sender: unknown, track: Track) => {
    track.mediaStreamTrack.enabled = false;
  };
  const release = (publication: LocalTrackPublication) => {
    const { track } = publication;
    if (!track) return;
    if (!isSealed(publication)) {
      onUnsealed();
      return;
    }
    track.mediaStreamTrack.enabled = !track.isMuted;
  };
  local.on(ParticipantEvent.LocalSenderCreated, silence);
  local.on(ParticipantEvent.LocalTrackPublished, release);
  return () => {
    local.off(ParticipantEvent.LocalSenderCreated, silence);
    local.off(ParticipantEvent.LocalTrackPublished, release);
  };
};

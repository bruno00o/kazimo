import type { LocalParticipant, LocalTrack } from "livekit-client";
import { type BlockedDevices, permissionDenied } from "./call-rules";

type Publisher = Pick<LocalParticipant, "createTracks" | "publishTrack">;

const publish = async (
  local: Publisher,
  source: { audio: true } | { video: true },
  hungUp: AbortSignal,
): Promise<void> => {
  const tracks: LocalTrack[] = await local.createTracks(source);
  const stop = () => {
    for (const track of tracks) track.stop();
  };
  if (hungUp.aborted) {
    stop();
    return;
  }
  hungUp.addEventListener("abort", stop);
  try {
    for (const track of tracks) await local.publishTrack(track);
  } catch (error) {
    stop();
    throw error;
  }
};

export const openOutgoing = async (
  seal: () => Promise<void>,
  local: Publisher,
  video: boolean,
  hungUp: AbortSignal,
): Promise<BlockedDevices> => {
  await seal();
  if (hungUp.aborted) return { microphone: false, camera: false };
  const [microphone, camera] = await Promise.all([
    permissionDenied(publish(local, { audio: true }, hungUp)),
    video ? permissionDenied(publish(local, { video: true }, hungUp)) : false,
  ]);
  return { microphone, camera };
};

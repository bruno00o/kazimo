import type { Listener } from "./listen";
import { unheardReason } from "./utterance";

const MAX_FOLLOWUP_CHAIN = 3;
const ANSWER_GRACE_WINDOWS = 2;

export interface VoiceTurnDeps {
  listener(): Pick<Listener, "setSuppressed" | "openFollowup" | "rearm" | "cancelCapture"> | null;
  conversationAlive(): boolean;
  awaitingAnswer(): boolean;
  endConversation(): void;
  log(message: string): void;
}

export interface VoiceTurn {
  exchange(): number;
  woke(): void;
  voiceStarted(): void;
  voiceEnded(): void;
  voiceStopped(): void;
  settleNextVoice(settled: boolean): void;
  callChanged(active: boolean): void;
  ringingChanged(ringing: boolean): void;
  admitTranscript(text: string, exchange: number): boolean;
}

export function createVoiceTurn(deps: VoiceTurnDeps): VoiceTurn {
  let voice = false;
  let call = false;
  let ringing = false;
  let settled = false;
  let chain = 0;
  let exchange = 0;
  let rearmed = false;

  const syncSuppression = () => deps.listener()?.setSuppressed(voice || call);

  const openFollowup = () => {
    const listener = deps.listener();
    if (!listener || call || !deps.conversationAlive()) return;
    const awaiting = deps.awaitingAnswer();
    const limit = MAX_FOLLOWUP_CHAIN + (awaiting ? ANSWER_GRACE_WINDOWS : 0);
    if (chain >= limit) {
      deps.log(`follow-up chain limit reached (${limit}); wake word required`);
      return;
    }
    chain += 1;
    deps.log(`follow-up window open (${chain}/${MAX_FOLLOWUP_CHAIN}${awaiting ? ", answer awaited" : ""})`);
    listener.openFollowup();
  };

  const rearmOnce = () => {
    if (rearmed) {
      deps.log("nothing to answer again: back to watching");
      return;
    }
    rearmed = true;
    deps.listener()?.rearm();
  };

  return {
    exchange: () => exchange,
    woke() {
      exchange += 1;
      chain = 0;
      rearmed = false;
    },
    voiceStarted() {
      voice = true;
      syncSuppression();
    },
    voiceEnded() {
      if (!voice) return;
      voice = false;
      syncSuppression();
      const wasSettled = settled;
      settled = false;
      if (wasSettled) deps.log("follow-up skipped: exchange settled");
      else openFollowup();
    },
    voiceStopped() {
      voice = false;
      settled = false;
      exchange += 1;
      syncSuppression();
      deps.log("voice stopped from the dial: no follow-up");
    },
    settleNextVoice(next) {
      settled = next;
    },
    callChanged(active) {
      if (call === active) return;
      call = active;
      chain = 0;
      syncSuppression();
      deps.endConversation();
      deps.log(active ? "call started: conversation closed" : "call ended: no follow-up");
    },
    ringingChanged(next) {
      if (next) deps.endConversation();
      if (ringing === next) return;
      ringing = next;
      if (!next) return;
      exchange += 1;
      deps.listener()?.cancelCapture();
    },
    admitTranscript(text, heardDuring) {
      if (!text.trim()) return false;
      if (heardDuring !== exchange || call) {
        deps.log("transcript dropped: stopped or interrupted meanwhile");
        return false;
      }
      const unheard = unheardReason(text);
      if (!unheard) return true;
      deps.log(`${unheard}: nothing sent to the agent`);
      rearmOnce();
      return false;
    },
  };
}

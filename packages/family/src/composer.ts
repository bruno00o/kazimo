import type { TimelineSource } from "./timeline";

export const sendDraft = async (
  source: Pick<TimelineSource, "send"> | null,
  draft: string,
  setDraft: (update: (typed: string) => string) => void,
): Promise<void> => {
  const body = draft.trim();
  if (source === null || body.length === 0) return;
  setDraft(() => "");
  try {
    await source.send(body);
  } catch {
    setDraft((typed) => (typed.trim().length === 0 ? body : `${body}\n${typed}`));
  }
};

import { requireOptionalNativeModule } from "expo";

type PasteboardModule = {
  copySecret: (text: string, lifetimeSeconds: number) => Promise<void>;
  pasteText: () => Promise<string | null>;
};

const SECRET_LIFETIME_SECONDS = 120;

const pasteboard = requireOptionalNativeModule<PasteboardModule>("KazimoPasteboard");

export const canUsePasteboard = pasteboard !== null;

export const copySecret = async (text: string): Promise<boolean> => {
  if (!pasteboard) return false;
  await pasteboard.copySecret(text, SECRET_LIFETIME_SECONDS);
  return true;
};

export const pasteText = async (): Promise<string | null> => (pasteboard ? pasteboard.pasteText() : null);

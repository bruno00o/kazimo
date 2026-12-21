import { DEFAULT_FRAME_LANGUAGE, type FrameLanguage } from "@kazimo/shared";
import { Context, Effect, Layer } from "effect";
import { daemonConfig } from "./config";
import { FrameIdentity } from "./identity";

export const effectiveLanguage = (pinned: string | null, requested: FrameLanguage | null): string =>
  pinned ?? requested ?? DEFAULT_FRAME_LANGUAGE;

export interface FrameLanguageApi {
  readonly current: () => string;
  readonly pinned: boolean;
  readonly request: (requested: FrameLanguage | null) => boolean;
  readonly onChange: (listener: (lang: string) => void) => void;
}

export const createFrameLanguage = (
  pinned: string | null,
  initial: FrameLanguage | null,
): FrameLanguageApi => {
  let current = effectiveLanguage(pinned, initial);
  const listeners = new Set<(lang: string) => void>();
  return {
    current: () => current,
    pinned: pinned !== null,
    request: (requested) => {
      const next = effectiveLanguage(pinned, requested);
      if (next === current) return false;
      current = next;
      for (const listener of listeners) listener(current);
      return true;
    },
    onChange: (listener) => {
      listeners.add(listener);
    },
  };
};

export class FrameLanguageService extends Context.Service<FrameLanguageService, FrameLanguageApi>()(
  "kazimo/kazimod/FrameLanguage",
) {
  static readonly layer = Layer.effect(
    FrameLanguageService,
    Effect.gen(function* () {
      const config = yield* daemonConfig;
      const identity = yield* FrameIdentity;
      const language = createFrameLanguage(config.pinnedLang, identity.current()?.bootstrap?.lang ?? null);
      yield* Effect.log(
        language.pinned
          ? `frame language pinned by KAZIMO_LANG: ${language.current()}`
          : `frame language ${language.current()}, follows the control room`,
      );
      return FrameLanguageService.of(language);
    }),
  );

  static readonly fromConfig = Layer.effect(
    FrameLanguageService,
    Effect.map(daemonConfig, (config) =>
      FrameLanguageService.of(createFrameLanguage(config.pinnedLang, null)),
    ),
  );
}

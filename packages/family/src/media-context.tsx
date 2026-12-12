import { createContext, type ReactNode, use, useEffect, useState } from "react";
import type { MediaRef } from "./media";

export type MediaResolver = (ref: MediaRef, edge: number | null) => Promise<string | null>;

const NOTHING: MediaResolver = async () => null;

const MediaContext = createContext<MediaResolver>(NOTHING);

export function MediaProvider({ resolve, children }: { resolve: MediaResolver; children: ReactNode }) {
  return <MediaContext value={resolve}>{children}</MediaContext>;
}

export const useMediaUri = (ref: MediaRef | null, edge: number | null): string | null => {
  const resolve = use(MediaContext);
  const [uri, setUri] = useState<string | null>(null);
  const mxc = ref?.mxc ?? null;
  const json = ref?.json ?? null;
  useEffect(() => {
    if (mxc === null) {
      setUri(null);
      return;
    }
    let cancelled = false;
    void resolve({ mxc, json }, edge)
      .then((value) => {
        if (!cancelled) setUri(value);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [resolve, mxc, json, edge]);
  return uri;
};

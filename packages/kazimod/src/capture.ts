import { chmod, mkdir, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const OWNER_ONLY_FILE = 0o600;
const OWNER_ONLY_DIR = 0o700;

export interface CaptureStore {
  prepare(): Promise<void>;
  record(wav: Uint8Array): Promise<void>;
}

export function createCaptureStore(
  enabled: boolean,
  path: string,
  log: (message: string) => void,
): CaptureStore {
  return {
    async prepare() {
      try {
        if (!enabled) await rm(path, { force: true });
        else await chmod(path, OWNER_ONLY_FILE);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") log(`capture cleanup failed: ${error}`);
      }
    },
    async record(wav) {
      if (!enabled) return;
      try {
        await mkdir(dirname(path), { recursive: true, mode: OWNER_ONLY_DIR });
        await rm(path, { force: true });
        await writeFile(path, wav, { mode: OWNER_ONLY_FILE });
      } catch (error) {
        log(`capture write failed: ${error}`);
      }
    },
  };
}

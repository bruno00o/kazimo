export const APP_GROUP = "group.com.kazimo.family";

const DATA_DIR = "matrix-data";
const CACHE_DIR = "matrix-cache";

export type SessionPaths = {
  dataPath: string;
  cachePath: string;
};

export type StoreDirs = {
  document: string;
  cache: string;
  container: string | null;
  exists: (uri: string) => boolean;
  move: (uri: string, into: string) => Promise<void>;
  list: (uri: string) => string[];
  remove: (uri: string) => Promise<void>;
};

export type StoreNames = { data: string; cache: string };

export type StoreOwner = { userId: string; deviceId: string };

const STORE_NAME = new RegExp(`^(${DATA_DIR}|${CACHE_DIR})-`);

export const storeSuffixOf = (value: string): string => value.replace(/[^a-zA-Z0-9]/g, "-");

export const storeNamesOf = ({ userId, deviceId }: StoreOwner): StoreNames => {
  const suffix = `${storeSuffixOf(userId)}--${storeSuffixOf(deviceId)}`;
  return { data: `${DATA_DIR}-${suffix}`, cache: `${CACHE_DIR}-${suffix}` };
};

export const staleStoresOf = (entries: readonly string[], keep: StoreNames | null): string[] =>
  entries.filter((entry) => STORE_NAME.test(entry) && entry !== keep?.data && entry !== keep?.cache);

const trimSlash = (uri: string): string => uri.replace(/\/+$/, "");

const join = (root: string, name: string): string => `${trimSlash(root)}/${name}`;

const stripScheme = (uri: string): string => trimSlash(uri).replace(/^file:\/\//, "");

const adopt = async (dirs: StoreDirs, uri: string, container: string): Promise<void> => {
  if (!dirs.exists(uri)) return;
  await dirs.move(uri, container).catch(() => undefined);
};

const storeRootsOf = (dirs: StoreDirs): string[] => [
  ...new Set([dirs.document, dirs.cache, ...(dirs.container ? [dirs.container] : [])].map(trimSlash)),
];

const entriesOf = (dirs: StoreDirs, root: string): string[] => {
  try {
    return dirs.list(root);
  } catch {
    return [];
  }
};

export const purgeStores = async (dirs: StoreDirs, keep: StoreNames | null): Promise<string[]> => {
  const removed: string[] = [];
  for (const root of storeRootsOf(dirs)) {
    for (const entry of staleStoresOf(entriesOf(dirs, root), keep)) {
      const uri = join(root, entry);
      const gone = await dirs
        .remove(uri)
        .then(() => true)
        .catch(() => false);
      if (gone) removed.push(uri);
    }
  }
  return removed;
};

export const resolveSessionPaths = async (dirs: StoreDirs, owner: StoreOwner): Promise<SessionPaths> => {
  const names = storeNamesOf(owner);
  const sandbox = { data: join(dirs.document, names.data), cache: join(dirs.cache, names.cache) };
  const container = dirs.container;
  if (!container) {
    return { dataPath: stripScheme(sandbox.data), cachePath: stripScheme(sandbox.cache) };
  }
  const shared = { data: join(container, names.data), cache: join(container, names.cache) };
  const paths = { dataPath: stripScheme(shared.data), cachePath: stripScheme(shared.cache) };
  if (dirs.exists(shared.data)) return paths;
  await adopt(dirs, sandbox.data, container);
  await adopt(dirs, sandbox.cache, container);
  return paths;
};

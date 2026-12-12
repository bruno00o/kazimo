const CATEGORY_PREFIX = "NSPrivacyAccessedAPICategory";

const SYMBOL_CATEGORIES: Readonly<Record<string, string>> = {
  _stat: "FileTimestamp",
  _fstat: "FileTimestamp",
  _fstatat: "FileTimestamp",
  _lstat: "FileTimestamp",
  _getattrlist: "FileTimestamp",
  _getattrlistbulk: "FileTimestamp",
  _fgetattrlist: "FileTimestamp",
  _getattrlistat: "FileTimestamp",
  _statfs: "DiskSpace",
  _statvfs: "DiskSpace",
  _fstatfs: "DiskSpace",
  _fstatvfs: "DiskSpace",
  _mach_absolute_time: "SystemBootTime",
  _OBJC_CLASS_$_NSUserDefaults: "UserDefaults",
};

const INODE_SUFFIX = "$INODE64";

const field = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null && key in value
    ? (value as Record<string, unknown>)[key]
    : undefined;

export const usedCategories = (undefinedSymbols: readonly string[]): string[] => {
  const categories = new Set<string>();
  for (const symbol of undefinedSymbols) {
    const category = SYMBOL_CATEGORIES[symbol.trim().replace(INODE_SUFFIX, "")];
    if (category !== undefined) categories.add(`${CATEGORY_PREFIX}${category}`);
  }
  return [...categories].sort();
};

export const declaredCategories = (manifest: unknown): string[] => {
  const types = field(manifest, "NSPrivacyAccessedAPITypes");
  if (!Array.isArray(types)) return [];
  return types.flatMap((entry) => {
    const category = field(entry, "NSPrivacyAccessedAPIType");
    const reasons = field(entry, "NSPrivacyAccessedAPITypeReasons");
    return typeof category === "string" && Array.isArray(reasons) && reasons.length > 0 ? [category] : [];
  });
};

export const privacyProblems = (path: string, used: readonly string[], manifest: unknown): string[] => {
  if (manifest === undefined) return used.length === 0 ? [] : [`${path}: PrivacyInfo.xcprivacy is missing`];
  const declared = new Set(declaredCategories(manifest));
  return used
    .filter((category) => !declared.has(category))
    .map((category) => `${path}: uses ${category} without declaring a reason in PrivacyInfo.xcprivacy`);
};

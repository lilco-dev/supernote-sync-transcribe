import { normalizeOptionalRelativePath } from "../shared/path";

export const resolveSendToSupernoteEnabled = (stored: {
  sendToSupernoteEnabled?: unknown;
  writableSubtreeConfigured?: unknown;
  settings?: unknown;
}): boolean =>
  typeof stored.sendToSupernoteEnabled === "boolean"
    ? stored.sendToSupernoteEnabled
    : typeof stored.writableSubtreeConfigured === "boolean"
      ? stored.writableSubtreeConfigured
      : typeof stored.settings === "object" &&
        stored.settings !== null &&
        "pushFolder" in stored.settings &&
        typeof stored.settings.pushFolder === "string" &&
        Boolean(stored.settings.pushFolder.trim());

export const isInsideSendToSupernoteFolder = (
  remotePath: string,
  folder: string,
): boolean => {
  const normalizedPath = normalizeOptionalRelativePath(remotePath);
  const normalizedFolder = normalizeOptionalRelativePath(folder);
  return Boolean(
    normalizedFolder &&
      (normalizedPath === normalizedFolder ||
        normalizedPath.startsWith(`${normalizedFolder}/`)),
  );
};

// The one-way Mirror never touches the Paired folder's subtree — but only
// while a pair actually exists. Disabling the pair keeps the pushFolder
// setting around for re-enabling later, and that remembered value must not
// keep excluding the folder from mirroring forever (the folder would list
// as mirrored yet silently never download).
export const isMirrorExcludedRemotePath = (
  remotePath: string,
  pushFolder: string,
  pairEnabled: boolean,
): boolean =>
  pairEnabled && isInsideSendToSupernoteFolder(remotePath, pushFolder);

import { normalizeOptionalRelativePath } from "../shared/path";
import type { SyncManifestFile } from "./manifest";

export type AutoTranscribeMode = "off" | "all" | "selected";

type AutoTranscribeEntry = Pick<
  SyncManifestFile,
  "fileName" | "vaultPath" | "md5" | "autoTranscribedMd5"
>;

const isInFolder = (vaultPath: string, folder: string): boolean => {
  const root = normalizeOptionalRelativePath(folder);
  return !root || vaultPath === root || vaultPath.startsWith(`${root}/`);
};

// Mirrored notebooks due for automatic transcription: in scope for the
// configured mode and changed (or never transcribed) since the md5 recorded
// at their last automatic transcription.
export const selectAutoTranscribePaths = (
  files: readonly AutoTranscribeEntry[],
  mode: AutoTranscribeMode,
  folders: readonly string[],
): string[] => {
  if (mode === "off") {
    return [];
  }
  return files
    .filter((file) => file.fileName.toLocaleLowerCase().endsWith(".note"))
    .filter(
      (file) =>
        mode === "all" ||
        folders.some((folder) => isInFolder(file.vaultPath, folder)),
    )
    .filter((file) => file.md5 !== file.autoTranscribedMd5)
    .map((file) => file.vaultPath)
    .sort();
};

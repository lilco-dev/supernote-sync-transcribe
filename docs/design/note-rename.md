# Design: Detecting and handling upstream note renames

## 1. Problem and goal

When a note is renamed on the Supernote device/Cloud ("A1" → "A2"), the sync
engine already keeps the mirrored `.note` file following the new name (see §2),
but everything _around_ the note is left behind: the exported Markdown keeps the
old filename, its `![[old#page=N]]` embeds and footer link now point at a file
that no longer exists, and `transcriptPathFor` resolves to a new, nonexistent
path so auto-transcribe creates a **second** transcript under the new name while
the user's edited transcript sits orphaned under the old one. Goal: when the
Cloud renames a note, carry the export (and its transcripts and links) along
with the mirror, instead of stranding or duplicating them.

## 2. Detection logic — what happens today

The manifest (`src/sync/manifest.ts:18-33`, `SyncManifestFile`) is keyed by
`remoteId` (`manifest.ts:36`), and each entry stores both `remotePath` and the
derived `vaultPath`. A Cloud rename is exactly: **manifest hit on `remoteId`,
`entry.remotePath !== incoming remotePath`**. No heuristics (md5/filename
matching) are needed — the Cloud identity is stable.

The reconciliation loop in `src/main.ts`:

1. Builds `filesToSync` from the Cloud inventory (`main.ts:1908-1917`).
2. Removes manifest entries missing from a complete snapshot via
   `shouldRemoveMissingMirrorEntry` (`src/sync/sync-service.ts:50`, called at
   `main.ts:1957-1963`). A rename does **not** trigger this — the remoteId is
   still present — so a rename is never treated as delete+add at this level.
3. Calls `service.planMirrorPaths(filesToSync.values(), manifest)`
   (`main.ts:1990`), which pre-allocates a collision-free vault path per
   remoteId (`sync-service.ts:184`, `allocateMirrorPaths` at
   `sync-service.ts:100`, using `mirrorFilePath` at `sync-service.ts:68`).
4. Calls `service.mirrorFile(input, manifest)` per file (`main.ts:1991-2010`).

Inside `mirrorFile` (`sync-service.ts:213`):

- `existing = manifest.files[input.file.id]` (`:219`) — the rename detection
  point already exists here.
- Vault path selection (`:224-230`): when `existing.remotePath !== remotePath`,
  the old `existing.vaultPath` is _not_ reused; the freshly planned (new-name)
  path wins.
- **Partial rename handling already exists** (`:229-250`): if the old file's
  bytes still match the baseline md5 and the new path is empty, the bytes are
  copied to the new path and the old file is deleted (`:243-247`), then the
  md5-unchanged skip path (`:285-297`) returns `"skipped"`. So the mirrored
  `.note` _does_ follow a Cloud rename today, without a re-download.
- If the note was also edited (md5 changed), the moved bytes fail the skip check
  and fresh bytes are downloaded to the new path — still correct.

What is **not** handled today:

- The move uses `vault.writeBinary` + `vault.delete` (`:244-245`), **not**
  `vault.rename`, so Obsidian's "automatically update internal links" never
  fires. All `![[old.note#page=N]]` embeds (`src/sync/markdown.ts:93`) and the
  footer `[[old.note|Supernote]]` link (`markdown.ts:127`) in the export break.
- The export `.md` is not renamed. Its path is derived from the note path:
  `exportDirForNote(targetFolder, exportFolder, notePath)` places it in a
  directory mirroring the note's directory
  (`src/export/export-service.ts:101-115`), and the filename is the note's
  basename (`main.ts:2617-2620`, `transcriptPathFor` at `main.ts:429-443`).
  After a rename, `transcriptPathFor(newNotePath)` points at a file that doesn't
  exist.
- Auto-transcribe (`main.ts:2579`, `autoTranscribeAfterSync`) keys targets off
  `entry.vaultPath` and derives the export path the same way (`:2613-2620`);
  seeing no export at the new path, it exports a **new** transcript (`:2639+`),
  orphaning the user's old one (which merge mode at `:2671-2707` will never
  touch again, since it reads the export at the _current_ derived path).

Local renames: the mirror engine does **not** handle a user renaming a mirrored
`.note` locally. The manifest still points at the old `vaultPath`; `localBytes`
at the planned (old-name) path is null, so `mirrorFile` re-downloads the Cloud
copy to the old name and the user's renamed copy is orphaned (a duplicate, not a
conflict). Only the separate Pair folder (`pair-sync-service.ts`) tracks
`movedLocal`/`movedRemote`. Cloud-rename handling must not make this worse; see
§5.

## 3. The rename flow

Insert a rename step in `mirrorFile`'s existing path-change branch
(`sync-service.ts:229-250`), or — cleaner — detect renames in the reconciliation
loop _before_ `planMirrorPaths` and pass them through. The sequence per renamed
note (old vault path `P_old` → `P_new`):

1. **Detect**: `existing.remotePath !== normalized incoming remotePath` while
   `manifest.files[remoteId]` exists. Record
   `{ remoteId, oldVaultPath, newVaultPath, oldExportPath, newExportPath }`.
2. **Rename the mirrored `.note` via `vault.rename`, not copy+delete.**
   `ObsidianVaultStore.move` (`src/sync/obsidian-vault-store.ts:188-196`)
   already wraps `vault.rename` with parent-dir creation; it is not currently on
   the `VaultStore` interface (`src/sync/vault-store.ts`) — add it.
   `vault.rename` triggers Obsidian's link auto-update (subject to the user's
   "Automatically update internal links" setting), which rewrites the
   `![[note#page=N]]` embeds and footer link in _all_ notes, including the
   export. Guard: only rename when the local bytes match the baseline md5 (the
   existing protection at `sync-service.ts:232-238`); if the user edited the
   local copy, keep today's "protected" behavior and skip the rename.
3. **Rename the export `.md`** (`oldExportPath` = `transcriptPathFor`-style
   derivation from `P_old`, `newExportPath` from `P_new`) via the same `move`.
   Do this _after_ the `.note` rename so link auto-update sees the final note
   path. Renaming the export via `vault.rename` also updates any user notes that
   link _to_ the transcript.
4. **Transcripts need no data migration.** Transcript content is keyed by
   per-page fingerprint in the export's frontmatter (`supernote-fingerprints:`,
   `src/export/transcript-merge.ts:56-95`, `storedPageFingerprints` at
   `:100-115`), and merge (`mergeTranscript`, `:287+`; `mergeAutoTranscription`,
   `main.ts:2671-2707`) compares fingerprints, not paths. Renaming the file
   preserves everything; the next merge at the new path just works. `lastExport`
   and `autoTranscribedMd5` live on the manifest entry keyed by remoteId
   (`manifest.ts:27-32`) and are carried over by the existing entry rewrite
   (`sync-service.ts:326-336`) — nothing to do.
5. **Update the manifest entry** (`remotePath`, `fileName`, `vaultPath`) —
   already done by the existing `mirrorFile` entry construction
   (`sync-service.ts:326-342`).
6. **Link rewriting fallback**: do _not_ rely solely on Obsidian's link
   auto-update. It is a user setting (`alwaysUpdateLinks`); when off, embeds
   silently break. Policy: rely on `vault.rename` when the setting is on
   (`this.app.vault.getConfig("alwaysUpdateLinks")`), otherwise rewrite the
   export's embeds/footer explicitly — the export file is plugin-generated and
   its link lines are well-defined (`markdown.ts:93,127`), so a targeted string
   replacement of `[[P_old…]]` → `[[P_new…]]` in the export file is safe and
   cheap. Do not attempt to rewrite _other_ user notes when the setting is off;
   that is Obsidian's job and the user opted out.

Attachments (`Supernote/attachments`, wired via `attachmentPath` at
`main.ts:2735-2745`) are keyed by export directory + filename and referenced as
`![[image.png]]` embeds; a pure basename rename keeps the same export directory
(rename within a folder), so image exports are unaffected. A rename that also
_moves_ the note to another Cloud folder changes the export directory; that is a
move, not a rename, and is out of scope here (same delete+add-ish behavior as
today, minus data loss).

## 4. Rename vs keep-linked: recommendation

**Recommendation: rename the export `.md` to match the note's new basename.**

Rationale:

- The plugin's own contract is name-derived: `transcriptPathFor`
  (`main.ts:429-443`) and auto-transcribe (`main.ts:2617-2620`) both compute the
  export path as `<exportDir>/<noteBasename>.md`. Keeping the old export name
  means every path derivation must grow a manifest lookup, forever.
- The "keep-linked" alternative (leave `A1.md`, let the footer link point at
  `A2.note`) preserves nothing extra: the transcript content is
  fingerprint-keyed, so it survives a file rename intact, and Obsidian updates
  inbound links to the renamed export anyway (or we accept the same link-rewrite
  cost we'd pay either way).
- Renaming keeps `Supernote/export` visually consistent with `Supernote/sync`,
  which is the user's mental model of the mirror.
- Cost is one extra `vault.rename` per renamed note.

The only thing keep-linked buys is stability of user-created links pointing at
the export by its old name — and `vault.rename` already fixes those when link
auto-update is on. Rename wins.

## 5. Edge-case policy

| Case                                                                      | Policy                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Rename collision** (`A2.note` or `A2.md` already exists at destination) | `allocateMirrorPaths` (`sync-service.ts:100-147`) already de-collides mirror paths with a `~<hex-remoteId>` suffix (`withRemoteIdSuffix`, `:90-98`). For the export, if `newExportPath` exists, keep the old export name and log to the activity run; do not overwrite — an existing `.md` may be the user's own note (mirrors the create-once rule at `main.ts:2624-2630`).                                                                                                                                              |
| **Rename + content change in the same sync**                              | Rename first (bytes still match baseline → `move`), then let the normal md5-changed download path (`sync-service.ts:285-305`) write new bytes to the new path. Merge-mode transcription then re-OCRs only changed-fingerprint pages at the new path. This already falls out of the existing flow once the copy+delete becomes a `move`.                                                                                                                                                                                   |
| **Cloud rename vs local rename conflict**                                 | If the local file at `existing.vaultPath` diverges from baseline md5, the existing "protected" branch (`sync-service.ts:232-238`) fires and the rename is skipped entirely — the user's local state wins, Cloud bytes are not downloaded, and the conflict surfaces in `protectedFiles` (`main.ts:1998-1999`). Do not attempt a three-way rename merge.                                                                                                                                                                   |
| **Selective sync / folder not mirrored**                                  | `filesToSync` only contains files under mirrored folders (`main.ts:1911-1915`); a note renamed _out of_ a mirrored folder disappears from the snapshot and is handled by `shouldRemoveMissingMirrorEntry` as today. A rename _into_ the mirrored set is an adopt/new-file. Neither needs new code.                                                                                                                                                                                                                        |
| **Renamed while it has un-transcribed new pages**                         | `autoTranscribedMd5` is carried on the entry (`sync-service.ts:333-335`), and `selectAutoTranscribePaths` re-selects the note because md5 ≠ autoTranscribedMd5. After the export rename, merge mode (`main.ts:2671+`) runs against the _new_ export path with the old fingerprints — new pages get transcribed into the renamed file. Correct with no extra work, **provided** the export rename happens before `autoTranscribeAfterSync` runs (`main.ts:2224`), which it does since renames happen inside the sync loop. |
| **Local rename of a mirrored note**                                       | Still unhandled (re-download duplicate, §2). Out of scope, but the new `VaultStore.move` primitive is the building block for fixing it later; note it in the code.                                                                                                                                                                                                                                                                                                                                                        |
| **Non-`.note` mirrored files**                                            | Same rename logic applies generically (no export step). Keep the export rename gated on `fileName.endsWith(".note")` + `lastExport`/export-existence check.                                                                                                                                                                                                                                                                                                                                                               |

## 6. Implementation plan

1. **Add `move(from, to)` to the `VaultStore` interface**
   (`src/sync/vault-store.ts`) — `ObsidianVaultStore.move` already exists
   (`obsidian-vault-store.ts:188-196`); add a test-fake implementation. **S.**
2. **`SyncService.mirrorFile`: replace copy+delete with `move`** in the
   path-change branch (`sync-service.ts:243-247`), and return rename info:
   extend `MirrorResult` (`sync-service.ts:36-42`) with optional
   `renamedFrom?: string` when `existing.vaultPath` changed. **S.** Testable in
   `tests/sync-service.test.ts`: same remoteId + changed remotePath → single
   `move` call, no download when md5 unchanged, protected when local bytes
   diverge, download-to-new-path when md5 changed.
3. **Export rename in the sync loop** (`src/main.ts`, after the `mirrorFile`
   loop at `:1991-2010`, or inline per result): when `result.renamedFrom` is
   set, compute old/new export paths via `exportDirForNote` + basename (reuse
   `transcriptPathFor`'s derivation — extract a shared helper next to
   `exportDirForNote` in `export-service.ts`), `move` the export if it exists
   and the destination is free, else log. **M.**
4. **Link-rewrite fallback** when `alwaysUpdateLinks` is off: rewrite
   `![[old#page=N]]` / `[[old|Supernote]]` in the renamed export. Small pure
   function in `src/sync/markdown.ts` (it owns the link formats, `:93,127`).
   **S**, unit-testable alongside `tests/markdown.test.ts`.
5. **Activity log lines** for renames (`activity.append` next to
   `main.ts:1996-1997`). **S.**
6. **Tests** (vitest): `tests/sync-service.test.ts` for detection/protection;
   new cases in `tests/markdown.test.ts` for the link rewriter; an export-path
   test next to `tests/export-dir.test.ts` for the shared helper. The vault-fake
   pattern in existing sync-service tests makes 2–4 cheap.

Total: ~M. Steps 1-2 are the load-bearing change; 3-4 are mechanical.

## 7. Upstreamability

Yes. Nothing here is sidebar/region-specific: the detection point
(`mirrorFile`'s remoteId-keyed path-change branch), the `VaultStore.move`
primitive, and the export-rename policy are all in core sync/export code that
upstream (raaneem's plugin) shares and where it has the same gap (upstream also
leaves exports orphaned on Cloud renames). Steps 1-4 carve cleanly into one
upstream PR: "follow Cloud renames: move mirrored note via vault.rename, rename
derived export, rewrite embeds when link auto-update is off." Only the
activity-log wording (step 5) touches fork-specific UI and would need adjustment
on rebase.

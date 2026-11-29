import { readFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";

const source = async (path: string): Promise<string> =>
  readFile(new URL(path, import.meta.url), "utf8");

describe("Sync sidebar", () => {
  it("renders a run-registry activity list instead of bulk export", async () => {
    const view = await source("../src/ui/sync-view.ts");

    expect(view).toContain("renderActivity(");
    expect(view).toContain("groupRunsByNote(this.syncPlugin.recentRuns())");
    expect(view).toContain('text: "No recent activity"');
    expect(view).toContain("durationLabel(group.totalMs)");
    expect(view).not.toContain("recentlyChanged");
    expect(view).not.toContain("exportNotesToVault");
  });

  it("opens the note's transcript or note only when the group has a path", async () => {
    const view = await source("../src/ui/sync-view.ts");
    const main = await source("../src/main.ts");

    expect(view).toContain("if (group.path)");
    expect(view).toContain("this.syncPlugin.openTranscriptOrNote(path)");

    const helper = main.slice(main.indexOf("openTranscriptOrNote("));
    expect(helper).toContain("exportDirForNote(");
    expect(helper).toContain("joinVaultPath(");
    expect(helper).toContain("this.app.vault.getAbstractFileByPath(");
    expect(helper).toContain(
      "this.app.workspace.getLeaf(false).openFile(target)",
    );
  });

  it("keeps the sync controls and account state below the activity list", async () => {
    const view = await source("../src/ui/sync-view.ts");

    for (const kept of [
      "Sync now",
      'aria-label": "Open plugin settings"',
      "Last synced:",
      "Signed in to Supernote Cloud",
    ]) {
      expect(view).toContain(kept);
    }
    expect(view.indexOf("renderActivity(contentEl)")).toBeLessThan(
      view.indexOf("sncloud-sync-controls"),
    );
  });
});

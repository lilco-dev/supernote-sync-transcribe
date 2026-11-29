import { readFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";

const source = async (path: string): Promise<string> =>
  readFile(new URL(path, import.meta.url), "utf8");

describe("Settings dashboard", () => {
  it("lays the settings tab out as five grouped sections", async () => {
    const settings = await source("../src/settings.ts");
    const headings = [
      ...settings.matchAll(/this\.section\(\s*container,\s*"([^"]+)"/g),
    ].map((match) => match[1]);

    expect(headings).toEqual([
      "Account",
      "Syncing",
      "Transcription",
      "Automations",
      "Advanced",
    ]);
    expect(settings).toContain("new SettingGroup(container)");
    expect(settings).toContain("group.addSetting(");
    expect(settings).not.toContain("supernote-sync-setting-group");
    const automations = settings.slice(
      settings.indexOf("private renderAutomations("),
      settings.indexOf("private renderAdvanced("),
    );
    expect(automations).not.toContain(".addText(");
    expect(automations).not.toContain(".addTextArea(");
    expect(automations).not.toContain(".addDropdown(");
    expect(automations).toContain('.setName("Run Automations on this device")');
    expect(automations).toContain('.setButtonText("Add Automation")');
  });

  it("renders account, mirror, and paired folder inline in the settings tab", async () => {
    const settings = await source("../src/settings.ts");

    expect(settings).toContain("renderAccountSection(");
    expect(settings).toContain("renderMirrorRow(");
    expect(settings).toContain('"Sync location"');
    expect(settings).toContain("renderPairedFolderRow(");
    expect(settings).toContain('.setButtonText("Select folders")');
    expect(settings).toContain("previewStopMirroringFolder(");
    expect(settings).toContain("confirmStopMirroring(");
    expect(settings).toContain("stopMirroringFolder(");
  });

  it("gates the sync interval field behind the automatic sync toggle", async () => {
    const settings = await source("../src/settings.ts");

    expect(settings).toContain('.setName("Sync automatically")');
    expect(settings).toContain('.setName("Minutes between syncs")');
    expect(settings).toContain(
      "autoSyncMinutes: value ? this.lastAutoSyncMinutes : 0",
    );
    expect(settings).not.toContain('.setName("Automatic sync")');
  });

  it("keeps the Setup flow to four repair rows plus diagnostics", async () => {
    const setup = await source("../src/ui/setup-flow.ts");
    const flow = setup.slice(setup.indexOf("export const setupFlowView"));

    for (const section of [
      "renderAccountSection(plugin, host, addRow)",
      "renderMirrorRow(plugin, host, addRow)",
      "renderMirroredFoldersRow(plugin, host, addRow)",
      "renderPairedFolderRow(plugin, host, addRow)",
    ]) {
      expect(flow).toContain(section);
    }
    expect(flow).toContain('.setName("Transcription")');
    expect(flow).toContain('.setName("Diagnostics")');
    expect(setup).not.toContain('.setName("Claude Code CLI")');
    expect(setup).not.toContain('.setName("Codex CLI")');
  });

  it("does not expose the retired transfer terminology", async () => {
    const visibleSurfaces = (
      await Promise.all([
        source("../src/settings.ts"),
        source("../src/ui/setup-flow.ts"),
        source("../src/ui/folder-picker-modal.ts"),
        source("../manifest.json"),
        source("../package.json"),
      ])
    ).join("\n");

    expect(visibleSurfaces).not.toMatch(
      /\bwritable subtree\b|\bwritable sync\b|\bpush folder\b|Send to Supernote folder/i,
    );
  });

  it("tests the current draft CLI path and invalidates before activation", async () => {
    const editor = await source("../src/ui/transcription-editor.ts");
    const main = await source("../src/main.ts");
    const updateSettings = main.slice(
      main.indexOf("async updateSettings("),
      main.indexOf("getMirroredNotePaths()"),
    );

    expect(editor).toContain(
      'engine === "claude" ? draft.claudePath : draft.codexPath',
    );
    expect(editor).toMatch(
      /plugin\.testAgentCandidate\(\s*engine,\s*candidatePath,?\s*\)/,
    );
    expect(
      updateSettings.indexOf("this.binaryResolver.invalidate"),
    ).toBeLessThan(
      updateSettings.indexOf("await this.resolveAgentBinary(selectedEngine)"),
    );
  });

  it("keeps an open reader bound to the current Mirror path", async () => {
    const main = await source("../src/main.ts");
    const view = await source("../src/viewer/note-view.ts");
    const reader = await source("../src/viewer/note-reader.ts");

    expect(main).toContain(
      "getTargetFolder: () => this.data.settings.targetFolder",
    );
    expect(view).toContain(
      "getTargetFolder: this.dependencies.getTargetFolder",
    );
    expect(reader).toContain("this.getTargetFolder()");
  });
});

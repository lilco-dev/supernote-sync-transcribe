import { readFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";

const source = async (path: string): Promise<string> =>
  readFile(new URL(path, import.meta.url), "utf8");

describe("Automation editor", () => {
  it("groups the editor with SettingGroup in a stable Name-first order", async () => {
    const editor = await source("../src/ui/automation-editor.ts");

    expect(editor).toContain("new SettingGroup(container)");
    expect(editor).not.toContain('.setName("Basics")');
    expect(editor).not.toContain('.setName("Batch")');
    expect(editor).not.toContain('.setName("Page images")');
    expect(editor).not.toContain('.setName("Retention")');

    const name = editor.indexOf('.setName("Name")');
    const actionType = editor.indexOf('.setName("Action type")');
    const sourceScope = editor.indexOf('.setName("Source")');
    const keepFolder = editor.indexOf('.setName("Output folder")');
    expect(name).toBeGreaterThan(-1);
    expect(name).toBeLessThan(actionType);
    expect(actionType).toBeLessThan(sourceScope);
    expect(sourceScope).toBeLessThan(keepFolder);
  });

  it("folds the batch format into the command action's fields", async () => {
    const editor = await source("../src/ui/automation-editor.ts");

    const commandBranch = editor.indexOf('draft.action === "command"');
    const format = editor.indexOf('.setName("Format")');
    const command = editor.indexOf('.setName("Command")');
    expect(commandBranch).toBeGreaterThan(-1);
    expect(format).toBeGreaterThan(commandBranch);
    expect(command).toBeGreaterThan(format);
  });
});

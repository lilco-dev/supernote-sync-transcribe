import { describe, expect, it } from "vitest";

import { exportDirForNote } from "../src/export/export-service";

describe("exportDirForNote", () => {
  it("maps a note to its source path under the export root", () => {
    expect(
      exportDirForNote("supernote", "Exports", "supernote/Notes/a/b/c.note"),
    ).toBe("Exports/Notes/a/b");
  });

  it("puts a note at the mirror root directly in the export root", () => {
    expect(exportDirForNote("supernote", "Exports", "supernote/c.note")).toBe(
      "Exports",
    );
  });

  it("maps to the source path at the vault root when the export root is empty", () => {
    expect(
      exportDirForNote("supernote", "", "supernote/Notes/a/b/c.note"),
    ).toBe("Notes/a/b");
    expect(exportDirForNote("supernote", "", "supernote/c.note")).toBe("");
  });

  it("falls back to the export root for a note outside the mirror", () => {
    expect(exportDirForNote("supernote", "Exports", "Elsewhere/c.note")).toBe(
      "Exports",
    );
  });

  it("tolerates trailing slashes", () => {
    expect(
      exportDirForNote("supernote/", "Exports/", "supernote/Notes/c.note"),
    ).toBe("Exports/Notes");
  });
});

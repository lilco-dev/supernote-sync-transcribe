import { App, ItemView, TFile, WorkspaceLeaf, setIcon } from "obsidian";

import type SupernoteSyncPlugin from "../main";

export const SYNC_VIEW_TYPE = "supernote-cloud-sync-view";

// app.setting (open the settings window on a specific tab) is real but not
// in obsidian.d.ts; feature-detected at the call site rather than assumed.
interface AppWithSetting extends App {
  setting?: {
    open(): void;
    openTabById(id: string): void;
  };
}

const OUTCOME_LABELS = {
  never: "Never synced",
  succeeded: "Succeeded",
  failed: "Failed",
} as const;

// Right-sidebar view for Cloud sync: live run status while syncing, and the
// sync controls (Sync now, settings, last-synced, account state) pinned to
// the bottom of the pane. Re-renders off the run registry — sync records its
// outcome before finishing its run record, so run signals always arrive
// after the state they should display.
export class SupernoteSyncView extends ItemView {
  // Paths the user unchecked in the recently-changed list. Everything not
  // in here is selected, so newly synced notes start selected by default.
  private deselected = new Set<string>();

  constructor(
    leaf: WorkspaceLeaf,
    private readonly syncPlugin: SupernoteSyncPlugin,
  ) {
    super(leaf);
  }

  getViewType(): string {
    return SYNC_VIEW_TYPE;
  }

  getDisplayText(): string {
    return "Supernote sync";
  }

  getIcon(): string {
    return "cloud";
  }

  async onOpen(): Promise<void> {
    // Run signals drive live labels; the sync-status signal covers the
    // syncInProgress flag, which flips after the last run signal.
    this.register(this.syncPlugin.onRunsChanged(() => this.render()));
    this.register(this.syncPlugin.onSyncStatusChange(() => this.render()));
    this.render();
  }

  // Notes recent syncs downloaded, each with a checkbox (selected by
  // default) — "Add selected to vault" bulk-exports the checked notebooks.
  // The filename leads each row so it stays readable; the folder path
  // trails, dimmed. Clicking the label opens the note in the reader.
  private renderRecentlyChanged(container: HTMLElement): void {
    const recent = this.syncPlugin.recentlyChanged;
    if (recent.length === 0) return;

    const currentPaths = new Set(recent.map((entry) => entry.path));
    for (const path of this.deselected) {
      if (!currentPaths.has(path)) this.deselected.delete(path);
    }
    const selected = recent.filter((entry) => !this.deselected.has(entry.path));

    const header = container.createDiv({ cls: "sncloud-sync-recent-header" });
    header.createDiv({
      cls: "sncloud-sync-recent-title",
      text: "Recently changed",
    });
    const addSelected = header.createEl("button", {
      text: "Add selected to vault",
    });
    addSelected.disabled =
      this.syncPlugin.isSyncRunning || selected.length === 0;
    addSelected.addEventListener("click", () => {
      void this.syncPlugin.exportNotesToVault(
        selected.map((entry) => entry.path),
      );
    });

    const list = container.createDiv({ cls: "sncloud-sync-recent" });
    for (const entry of recent) {
      const row = list.createDiv({ cls: "sncloud-sync-recent-row" });
      row.setAttribute("title", entry.path);

      const checkbox = row.createEl("input", { type: "checkbox" });
      checkbox.checked = !this.deselected.has(entry.path);
      checkbox.addEventListener("change", () => {
        if (checkbox.checked) {
          this.deselected.delete(entry.path);
        } else {
          this.deselected.add(entry.path);
        }
        this.render();
      });

      const slash = entry.path.lastIndexOf("/");
      const folder = slash > 0 ? entry.path.slice(0, slash) : "";
      const name = slash >= 0 ? entry.path.slice(slash + 1) : entry.path;
      const label = row.createSpan({ cls: "sncloud-sync-recent-label" });
      label.createSpan({ cls: "sncloud-sync-recent-name", text: name });
      if (folder) {
        label.createSpan({ cls: "sncloud-sync-recent-folder", text: folder });
      }
      label.addEventListener("click", () => {
        const file = this.app.vault.getAbstractFileByPath(entry.path);
        if (file instanceof TFile) {
          void this.app.workspace.getLeaf(false).openFile(file);
        }
      });
    }
  }

  private render(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("sncloud-sync-view");

    this.renderRecentlyChanged(contentEl);

    const running = this.syncPlugin.isSyncRunning;
    const syncLabel = this.syncPlugin.activeSyncRunLabel;
    const blockingReason = this.syncPlugin.syncBlockingReason;
    const loggedIn = this.syncPlugin.isLoggedIn;

    // Status (flows from the top).
    const statusRow = contentEl.createDiv({ cls: "sncloud-sync-status" });
    const iconEl = statusRow.createSpan({ cls: "sncloud-sync-status-icon" });
    if (running) {
      setIcon(iconEl, "refresh-cw");
      iconEl.addClass("sncloud-sync-spinning");
    } else if (this.syncPlugin.lastSyncOutcome === "failed") {
      setIcon(iconEl, "alert-triangle");
      iconEl.addClass("sncloud-sync-error");
    } else {
      setIcon(iconEl, "check-circle");
    }
    statusRow.createSpan({
      text: running
        ? (syncLabel ?? "Syncing…")
        : OUTCOME_LABELS[this.syncPlugin.lastSyncOutcome],
    });

    contentEl.createDiv({
      cls: "sncloud-sync-meta",
      text: this.syncPlugin.mirroredFoldersDescription,
    });
    if (this.syncPlugin.sendToSupernoteEnabled) {
      contentEl.createDiv({
        cls: "sncloud-sync-meta",
        text: `Paired: "${this.syncPlugin.settings.pushFolder}" ↔ Cloud (two-way)`,
      });
    }

    // Controls (pinned to the bottom via margin-top: auto in CSS).
    const controls = contentEl.createDiv({ cls: "sncloud-sync-controls" });
    const syncButton = controls.createEl("button", {
      cls: "sncloud-sync-now mod-cta",
      text: running ? "Syncing…" : "Sync now",
    });
    syncButton.disabled = Boolean(blockingReason);
    if (blockingReason) {
      syncButton.setAttribute("title", blockingReason);
    }
    syncButton.addEventListener("click", () => {
      void this.syncPlugin.syncMirroredNotebooks();
    });
    const gear = controls.createEl("button", {
      cls: "sncloud-sync-gear clickable-icon",
      attr: { "aria-label": "Open plugin settings" },
    });
    setIcon(gear, "settings");
    gear.addEventListener("click", () => {
      const setting = (this.app as AppWithSetting).setting;
      if (setting) {
        setting.open();
        setting.openTabById(this.syncPlugin.manifest.id);
      }
    });

    contentEl.createDiv({
      cls: "sncloud-sync-meta",
      text: this.syncPlugin.lastSyncAt
        ? `Last synced: ${new Date(this.syncPlugin.lastSyncAt).toLocaleString()}`
        : "Not synced yet",
    });

    // Account state — this plugin's equivalent of a connection indicator:
    // everything depends on being signed in to Supernote Cloud.
    const account = contentEl.createDiv({ cls: "sncloud-sync-connection" });
    const accountIcon = account.createSpan({
      cls: "sncloud-sync-connection-icon",
    });
    if (loggedIn) {
      setIcon(accountIcon, "check-circle");
      accountIcon.addClass("sncloud-sync-connected");
      account.createSpan({ text: "Signed in to Supernote Cloud" });
    } else {
      setIcon(accountIcon, "x-circle");
      accountIcon.addClass("sncloud-sync-unreachable");
      const open = account.createSpan({
        cls: "sncloud-sync-open-setup",
        text: "Not signed in — open setup",
      });
      open.addEventListener("click", () => this.syncPlugin.openSetupFlow());
    }
  }
}

import { App, ItemView, WorkspaceLeaf, setIcon } from "obsidian";

import type SupernoteSyncPlugin from "../main";
import { durationLabel, groupRunsByNote } from "../run/run-format";
import type { RunStatus } from "../run/run-registry";

export const SYNC_VIEW_TYPE = "supernote-sync-transcribe-view";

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

const STATUS_ICONS: Record<RunStatus, string> = {
  running: "refresh-cw",
  succeeded: "check-circle",
  failed: "alert-triangle",
  "timed-out": "alert-triangle",
  cancelled: "x-circle",
};

// Right-sidebar view for Cloud sync: an activity list of active + recent
// runs (mirroring the run console) above the sync controls (Sync now,
// settings, last-synced, account state) pinned to the bottom of the pane.
// Re-renders off the run registry — sync records its outcome before
// finishing its run record, so run signals always arrive after the state
// they should display.
export class SupernoteSyncView extends ItemView {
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
    // Registry signals don't tick while a run is in flight, so poll once a
    // second to keep running rows' elapsed time live.
    this.registerInterval(
      window.setInterval(() => {
        if (
          this.syncPlugin.recentRuns().some((run) => run.status === "running")
        ) {
          this.render();
        }
      }, 1_000),
    );
    this.render();
  }

  // One row per note: kind icon, note name, aggregated status, and the
  // summed processing time across all of that note's runs. Note rows open
  // the transcript (or the note itself) on click; the aggregated "Sync"
  // row (path-less batch runs) is not clickable.
  private renderActivity(container: HTMLElement): void {
    const groups = groupRunsByNote(this.syncPlugin.recentRuns());
    const section = container.createDiv({ cls: "sncloud-activity" });
    section.createDiv({ cls: "sncloud-activity-title", text: "Activity" });

    if (groups.length === 0) {
      section.createDiv({
        cls: "sncloud-activity-empty",
        text: "No recent activity",
      });
      return;
    }

    const list = section.createDiv({ cls: "sncloud-activity-list" });
    for (const group of groups) {
      const row = list.createDiv({ cls: "sncloud-activity-row" });

      const kindIcon = row.createSpan({ cls: "sncloud-activity-kind" });
      setIcon(kindIcon, group.path ? "file-text" : "cloud");

      const label = row.createSpan({
        cls: "sncloud-activity-label",
        text: group.label,
      });
      label.setAttribute("title", group.path ?? group.label);

      const statusIcon = row.createSpan({
        cls: `sncloud-activity-status sncloud-activity-status-${group.status}`,
      });
      setIcon(statusIcon, STATUS_ICONS[group.status]);
      if (group.status === "running") {
        statusIcon.addClass("sncloud-sync-spinning");
      }

      row.createSpan({
        cls: "sncloud-activity-time",
        text: durationLabel(group.totalMs),
      });

      if (group.path) {
        const path = group.path;
        row.addClass("sncloud-activity-open");
        row.addEventListener("click", () =>
          this.syncPlugin.openTranscriptOrNote(path),
        );
      }
    }
  }

  private render(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("sncloud-sync-view");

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

    this.renderActivity(contentEl);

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

    if (blockingReason) {
      contentEl.createDiv({
        cls: "sncloud-sync-meta sncloud-sync-blocking-reason",
        text: blockingReason,
      });
    }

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

import { App, Notice, Platform, PluginSettingTab, Setting } from "obsidian";

import type SupernoteSyncPlugin from "./main";
import { DEFAULT_SETTINGS } from "./main";
import { sortAutomationList } from "./settings-ux/automation-draft";
import type { WatchHookDefinition } from "./sync/watch-hooks";
import { automationEditorView } from "./ui/automation-editor";
import { confirmStopMirroring } from "./ui/folder-picker-modal";
import type { MirroredCloudFolder } from "./ui/mirrored-folder-policy";
import {
  ConfirmActionModal,
  SettingsFlowModal,
  type SettingsFlowView,
} from "./ui/settings-flow-modal";
import {
  renderAccountSection,
  renderMirrorRow,
  renderPairedFolderRow,
  type SectionHost,
} from "./ui/setup-flow";
import { transcriptionEditorView } from "./ui/transcription-editor";

const actionLabel = (action: WatchHookDefinition["action"]): string =>
  action === "claude"
    ? "Claude Code"
    : action === "codex"
      ? "Codex CLI"
      : "Custom command";

const syncOutcomeLabel = (
  outcome: SupernoteSyncPlugin["lastSyncOutcome"],
): string =>
  outcome === "succeeded"
    ? "Succeeded"
    : outcome === "failed"
      ? "Failed"
      : "Never run";

export class SupernoteSyncSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly syncPlugin: SupernoteSyncPlugin,
  ) {
    super(app, syncPlugin);
  }

  private open(view: SettingsFlowView): void {
    new SettingsFlowModal(this.app, view, () => this.display()).open();
  }

  private sectionHost(): SectionHost {
    return {
      refresh: () => this.display(),
      confirm: (title, desc, cta, onConfirm) =>
        new ConfirmActionModal(
          this.app,
          title,
          desc,
          cta,
          onConfirm,
          "Cancel",
        ).open(),
      openFlow: (view) => this.open(view),
    };
  }

  private renderAccount(container: HTMLElement): void {
    new Setting(container).setName("Account").setHeading();
    renderAccountSection(
      this.syncPlugin,
      this.sectionHost(),
      container,
      this.syncPlugin.isLoggedIn ? "Supernote Cloud" : "Sign in",
    );
  }

  private renderSyncing(container: HTMLElement): void {
    const host = this.sectionHost();
    new Setting(container)
      .setName("Syncing")
      .setHeading()
      .setDesc(
        "What downloads from Supernote Cloud, and how it stays up to date.",
      );

    renderMirrorRow(this.syncPlugin, host, container, "Sync location");

    const folders = this.syncPlugin.mirroredFolders;
    const browseReason = this.syncPlugin.isLoggedIn
      ? null
      : "Sign in to Supernote Cloud first.";
    new Setting(container)
      .setName("Folders to sync")
      .setDesc(
        folders.length === 0
          ? "No Cloud folders selected — nothing downloads yet."
          : "Cloud folders that download into the Mirror. One-way: vault edits are not uploaded.",
      )
      .addButton((button) => {
        button
          .setButtonText("Select folders")
          .setDisabled(Boolean(browseReason))
          .onClick(() =>
            this.syncPlugin.openCloudBrowser(() => this.display()),
          );
        if (browseReason) {
          button.setTooltip(browseReason);
        }
      });
    for (const folder of folders) {
      new Setting(container).setName(folder.remotePath).addButton((button) =>
        button
          .setIcon("trash-2")
          .setTooltip("Stop mirroring this folder")
          .onClick(() => void this.removeMirroredFolder(folder)),
      );
    }

    renderPairedFolderRow(this.syncPlugin, host, container);

    new Setting(container)
      .setName("Automatic sync")
      .setDesc("Minutes between syncs. Use 0 to turn it off.")
      .addText((text) => {
        text.inputEl.type = "number";
        text.inputEl.min = "0";
        text
          .setValue(String(this.syncPlugin.autoSyncMinutes))
          .onChange(async (value) => {
            const interval = Number(value);
            if (Number.isFinite(interval) && interval >= 0) {
              await this.syncPlugin.updateInstanceExecutionSettings({
                autoSyncMinutes: interval,
              });
            }
          });
      });
    new Setting(container)
      .setName("Run Automations on this device")
      .setDesc("Not synced — applies after automatic and manual sync here.")
      .addToggle((toggle) =>
        toggle
          .setValue(this.syncPlugin.runAutomationsOnThisDevice)
          .onChange((value) =>
            this.syncPlugin.updateInstanceExecutionSettings({
              runAutomationsOnThisDevice: value,
            }),
          ),
      );
    new Setting(container)
      .setName("Default export folder")
      .setDesc(
        "Vault folder exports are written into by default. Each note exports to its source path (relative to the Mirror folder) underneath it. Leave empty to export to the source path at the vault root.",
      )
      .addText((text) =>
        text
          .setPlaceholder(DEFAULT_SETTINGS.exportFolder)
          .setValue(this.syncPlugin.settings.exportFolder)
          .onChange(async (value) => {
            await this.syncPlugin.updateSettings({ exportFolder: value });
          }),
      );
  }

  private async removeMirroredFolder(
    folder: MirroredCloudFolder,
  ): Promise<void> {
    try {
      const preview = await this.syncPlugin.previewStopMirroringFolder(
        folder.directoryId,
        folder.remotePath,
      );
      if (
        !(await confirmStopMirroring(
          this.app,
          folder.remotePath,
          preview.remoteIds.length,
        ))
      ) {
        return;
      }
      await this.syncPlugin.stopMirroringFolder(
        folder.directoryId,
        folder.remotePath,
        preview,
      );
    } catch (error) {
      new Notice(
        error instanceof Error ? error.message : "Could not stop mirroring.",
      );
    }
    this.display();
  }

  private renderTranscription(container: HTMLElement): void {
    new Setting(container)
      .setName("Transcription")
      .setHeading()
      .setDesc("Turn handwriting in synced notebooks into text.");
    const row = this.syncPlugin
      .setupPrerequisites()
      .find((prerequisite) => prerequisite.id === "transcription");
    const configuredEngine = this.syncPlugin.settings.transcriptionEngine;
    const engine = Platform.isDesktopApp ? configuredEngine : "api";
    const model =
      engine === "api"
        ? this.syncPlugin.settings.transcriptionApiModel
        : engine === "claude"
          ? this.syncPlugin.settings.transcriptionClaudeModel
          : engine === "codex"
            ? this.syncPlugin.settings.transcriptionCodexModel
            : "";
    const label =
      engine === "api"
        ? "OpenAI-compatible API"
        : engine === "claude"
          ? "Claude Code"
          : engine === "codex"
            ? "Codex CLI"
            : "Custom command";
    new Setting(container)
      .setName(label)
      .setDesc(
        [
          model ? `Model: ${model}` : null,
          row?.detail ?? "Configure Transcription.",
        ]
          .filter(Boolean)
          .join(" · "),
      )
      .addButton((button) =>
        button
          .setButtonText("Configure")
          .onClick(() => this.open(transcriptionEditorView(this.syncPlugin))),
      );
  }

  private renderAutomations(container: HTMLElement): void {
    new Setting(container)
      .setName("Automations")
      .setHeading()
      .setDesc("Deliver changed notebook pages to a command or agent.");
    const mirroredNotes = this.syncPlugin.getMirroredNotePaths();
    const automations = sortAutomationList(
      this.syncPlugin.settings.watchHooks,
      (automation) =>
        this.syncPlugin.getAutomationBlockingReason(automation, mirroredNotes),
    );
    if (automations.length === 0) {
      new Setting(container)
        .setName("No Automations")
        .setDesc("Create an Automation to deliver changed notebook pages.");
    }
    for (const item of automations) {
      const { automation, blockingReason } = item;
      new Setting(container)
        .setName(automation.name || "Untitled Automation")
        .setDesc(
          [
            automation.sourceNote || "No source notebook",
            actionLabel(automation.action),
            blockingReason ?? "Ready",
          ].join(" · "),
        )
        .addButton((button) => {
          button
            .setButtonText("Run now")
            .setDisabled(Boolean(blockingReason))
            .onClick(async () => {
              button.setDisabled(true).setButtonText("Running…");
              await this.syncPlugin.runWatchHookManually(automation.id);
              this.display();
            });
          if (blockingReason) {
            button.setTooltip(blockingReason);
          }
        })
        .addButton((button) =>
          button
            .setButtonText("Edit")
            .onClick(() =>
              this.open(automationEditorView(this.syncPlugin, automation)),
            ),
        );
    }
    new Setting(container).addButton((button) =>
      button
        .setButtonText("Add Automation")
        .onClick(() => this.open(automationEditorView(this.syncPlugin))),
    );
  }

  private renderStatus(container: HTMLElement): void {
    new Setting(container).setName("Status").setHeading();
    new Setting(container)
      .setName("Last sync")
      .setDesc(
        this.syncPlugin.lastSyncAt
          ? `${syncOutcomeLabel(this.syncPlugin.lastSyncOutcome)} — ${new Date(
              this.syncPlugin.lastSyncAt,
            ).toLocaleString()}`
          : syncOutcomeLabel(this.syncPlugin.lastSyncOutcome),
      );
    const syncReason = this.syncPlugin.syncBlockingReason;
    new Setting(container)
      .setName("Sync now")
      .setDesc(
        syncReason ??
          "Download Mirror changes and synchronize the optional Paired folder.",
      )
      .addButton((button) => {
        button
          .setCta()
          .setButtonText("Sync now")
          .setDisabled(Boolean(syncReason))
          .onClick(async () => {
            button.setDisabled(true).setButtonText("Syncing…");
            await this.syncPlugin.syncMirroredNotebooks();
            this.display();
          });
        if (syncReason) {
          button.setTooltip(syncReason);
        }
      });
    new Setting(container)
      .setName("Diagnostics")
      .setDesc("Copy a secret-free report for a bug report.")
      .addButton((button) =>
        button
          .setButtonText("Copy diagnostics")
          .onClick(() => void this.syncPlugin.copyDiagnostics()),
      );
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    this.renderAccount(containerEl);
    this.renderSyncing(containerEl);
    this.renderTranscription(containerEl);
    this.renderAutomations(containerEl);
    this.renderStatus(containerEl);
  }
}

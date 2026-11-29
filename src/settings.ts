import {
  App,
  Notice,
  Platform,
  PluginSettingTab,
  SettingGroup,
} from "obsidian";

import type SupernoteSyncPlugin from "./main";
import { DEFAULT_SETTINGS } from "./main";
import { sortAutomationList } from "./settings-ux/automation-draft";
import type { AutoTranscribeMode } from "./sync/auto-transcribe";
import type { WatchHookDefinition } from "./sync/watch-hooks";
import { automationEditorView } from "./ui/automation-editor";
import { confirmStopMirroring } from "./ui/folder-picker-modal";
import type { MirroredCloudFolder } from "./ui/mirrored-folder-policy";
import {
  ConfirmActionModal,
  SettingsFlowModal,
  type SettingsFlowView,
} from "./ui/settings-flow-modal";
import { VaultFolderPickerModal } from "./ui/vault-folder-picker-modal";
import {
  renderAccountSection,
  renderMirrorRow,
  renderPairedFolderRow,
  type SectionHost,
  type SettingRowSink,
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

const DEFAULT_AUTO_SYNC_MINUTES = 15;

export class SupernoteSyncSettingTab extends PluginSettingTab {
  // Restored when automatic sync is toggled back on after being off.
  private lastAutoSyncMinutes = DEFAULT_AUTO_SYNC_MINUTES;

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

  private section(
    container: HTMLElement,
    name: string,
    desc?: string,
  ): SettingGroup {
    const group = new SettingGroup(container);
    if (desc) {
      group.setHeading(
        createFragment((fragment) => {
          fragment.createSpan({ text: name });
          fragment.createDiv({
            cls: "setting-item-description",
            text: desc,
          });
        }),
      );
    } else {
      group.setHeading(name);
    }
    return group;
  }

  private groupRows(group: SettingGroup): SettingRowSink {
    return (render) => group.addSetting(render);
  }

  private renderAccount(container: HTMLElement): void {
    const group = this.section(container, "Account");
    renderAccountSection(
      this.syncPlugin,
      this.sectionHost(),
      this.groupRows(group),
      this.syncPlugin.isLoggedIn ? "Supernote Cloud" : "Sign in",
    );
    const syncReason = this.syncPlugin.syncBlockingReason;
    group.addSetting((setting) =>
      setting
        .setName("Last sync")
        .setDesc(
          this.syncPlugin.lastSyncAt
            ? `${syncOutcomeLabel(this.syncPlugin.lastSyncOutcome)} — ${new Date(
                this.syncPlugin.lastSyncAt,
              ).toLocaleString()}`
            : syncOutcomeLabel(this.syncPlugin.lastSyncOutcome),
        )
        .addButton((button) => {
          button
            .setCta()
            .setButtonText("Sync now")
            .setDisabled(Boolean(syncReason))
            .setTooltip(syncReason ?? "Sync now")
            .onClick(async () => {
              button.setDisabled(true).setButtonText("Syncing…");
              await this.syncPlugin.syncMirroredNotebooks();
              this.display();
            });
        }),
    );
  }

  private renderSyncing(container: HTMLElement): void {
    const host = this.sectionHost();
    const group = this.section(
      container,
      "Syncing",
      "What downloads from Supernote Cloud, and how it stays up to date.",
    );

    renderMirrorRow(
      this.syncPlugin,
      host,
      this.groupRows(group),
      "Sync location",
    );

    const folders = this.syncPlugin.mirroredFolders;
    const browseReason = this.syncPlugin.isLoggedIn
      ? null
      : "Sign in to Supernote Cloud first.";
    group.addSetting((setting) =>
      setting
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
        }),
    );
    for (const folder of folders) {
      group.addSetting((setting) => {
        setting.settingEl.addClass("supernote-sync-compact-row");
        setting.setName(folder.remotePath).addButton((button) =>
          button
            .setIcon("trash-2")
            .setTooltip("Stop mirroring this folder")
            .onClick(() => void this.removeMirroredFolder(folder)),
        );
      });
    }

    renderPairedFolderRow(this.syncPlugin, host, this.groupRows(group));

    const minutes = this.syncPlugin.autoSyncMinutes;
    if (minutes > 0) {
      this.lastAutoSyncMinutes = minutes;
    }
    group.addSetting((setting) =>
      setting
        .setName("Sync automatically")
        .setDesc("Sync in the background on a schedule.")
        .addToggle((toggle) =>
          toggle.setValue(minutes > 0).onChange(async (value) => {
            await this.syncPlugin.updateInstanceExecutionSettings({
              autoSyncMinutes: value ? this.lastAutoSyncMinutes : 0,
            });
            this.display();
          }),
        ),
    );
    if (minutes > 0) {
      group.addSetting((setting) =>
        setting.setName("Minutes between syncs").addText((text) => {
          text.inputEl.type = "number";
          text.inputEl.min = "1";
          text.setValue(String(minutes)).onChange(async (value) => {
            const interval = Number(value);
            if (Number.isFinite(interval) && interval >= 1) {
              this.lastAutoSyncMinutes = interval;
              await this.syncPlugin.updateInstanceExecutionSettings({
                autoSyncMinutes: interval,
              });
            }
          });
        }),
      );
    }

    group.addSetting((setting) =>
      setting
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
        ),
    );
    group.addSetting((setting) =>
      setting
        .setName("Default attachment folder")
        .setDesc(
          "Vault folder exported images and PDFs are written into. Each note's attachments go to its source path (relative to the Mirror folder) underneath it.",
        )
        .addText((text) =>
          text
            .setPlaceholder(DEFAULT_SETTINGS.attachmentFolder)
            .setValue(this.syncPlugin.settings.attachmentFolder)
            .onChange(async (value) => {
              await this.syncPlugin.updateSettings({ attachmentFolder: value });
            }),
        ),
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
    const group = this.section(
      container,
      "Transcription",
      "Turn handwriting in synced notebooks into text.",
    );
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
        ? "Cloud models"
        : engine === "claude"
          ? "Claude Code"
          : engine === "codex"
            ? "Codex CLI"
            : "Custom command";
    group.addSetting((setting) =>
      setting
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
        ),
    );

    const mode = this.syncPlugin.settings.autoTranscribe;
    group.addSetting((setting) =>
      setting
        .setName("Automatically transcribe after syncing")
        .setDesc(
          "Export changed notebooks with the configured engine after each sync.",
        )
        .addDropdown((dropdown) =>
          dropdown
            .addOption("off", "Off")
            .addOption("all", "For all notes")
            .addOption("selected", "For selected folders")
            .setValue(mode)
            .onChange(async (value) => {
              await this.syncPlugin.updateSettings({
                autoTranscribe: value as AutoTranscribeMode,
              });
              this.display();
            }),
        ),
    );
    if (mode !== "selected") {
      return;
    }
    const folders = this.syncPlugin.settings.autoTranscribeFolders;
    group.addSetting((setting) =>
      setting
        .setName("Folders to transcribe")
        .setDesc(
          folders.length === 0
            ? "No folders selected — nothing transcribes automatically."
            : "Mirror folders whose changed notebooks transcribe after each sync.",
        )
        .addButton((button) =>
          button.setButtonText("Add folder").onClick(() => {
            new VaultFolderPickerModal(
              this.app,
              "",
              (path) => {
                void this.syncPlugin
                  .updateSettings({
                    autoTranscribeFolders: folders.includes(path)
                      ? folders
                      : [...folders, path],
                  })
                  .then(() => this.display());
              },
              { includeRoot: false, placeholder: "Choose a mirror folder" },
            ).open();
          }),
        ),
    );
    for (const folder of folders) {
      group.addSetting((setting) => {
        setting.settingEl.addClass("supernote-sync-compact-row");
        setting.setName(folder).addButton((button) =>
          button
            .setIcon("trash-2")
            .setTooltip("Stop transcribing this folder")
            .onClick(async () => {
              await this.syncPlugin.updateSettings({
                autoTranscribeFolders: folders.filter(
                  (candidate) => candidate !== folder,
                ),
              });
              this.display();
            }),
        );
      });
    }
  }

  private renderAutomations(container: HTMLElement): void {
    const group = this.section(
      container,
      "Automations",
      "Deliver changed notebook pages to a command or agent.",
    );
    const mirroredNotes = this.syncPlugin.getMirroredNotePaths();
    const automations = sortAutomationList(
      this.syncPlugin.settings.watchHooks,
      (automation) =>
        this.syncPlugin.getAutomationBlockingReason(automation, mirroredNotes),
    );
    group.addSetting((setting) =>
      setting
        .setName(
          automations.length > 0 ? "Automations configured" : "Automations",
        )
        .addButton((button) =>
          button
            .setButtonText("Add Automation")
            .onClick(() => this.open(automationEditorView(this.syncPlugin))),
        ),
    );
    if (automations.length === 0) {
      group.addSetting((setting) =>
        setting
          .setName("No automations configured")
          .setDesc("Create an Automation to deliver changed notebook pages."),
      );
    }
    for (const item of automations) {
      const { automation, blockingReason } = item;
      group.addSetting((setting) =>
        setting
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
          ),
      );
    }
    group.addSetting((setting) =>
      setting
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
        ),
    );
  }

  private renderAdvanced(container: HTMLElement): void {
    const group = this.section(container, "Advanced");
    group.addSetting((setting) =>
      setting
        .setName("Diagnostics")
        .setDesc("Copy a secret-free report for a bug report.")
        .addButton((button) =>
          button
            .setButtonText("Copy diagnostics")
            .onClick(() => void this.syncPlugin.copyDiagnostics()),
        ),
    );
    group.addSetting((setting) =>
      setting.setName("Report a problem").setDesc(
        createFragment((fragment) => {
          fragment.appendText("Found a bug or have an idea? ");
          fragment.createEl("a", {
            text: "File an issue on GitHub",
            href: "https://github.com/pgebheim/supernote-cloud-sync/issues",
          });
          fragment.appendText(".");
        }),
      ),
    );
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    this.renderAccount(containerEl);
    this.renderSyncing(containerEl);
    this.renderTranscription(containerEl);
    this.renderAutomations(containerEl);
    this.renderAdvanced(containerEl);
  }
}

import { Notice, Setting } from "obsidian";

import type SupernoteSyncPlugin from "../main";
import type {
  SetupPrerequisite,
  SetupPrerequisiteId,
} from "../onboarding/setup";
import { SupernoteVerificationModal } from "./verification-modal";
import { VaultFolderPickerModal } from "./vault-folder-picker-modal";
import { transcriptionEditorView } from "./transcription-editor";
import { confirmPairLocalRemoval } from "./send-to-supernote-modal";
import type {
  SettingsFlowModal,
  SettingsFlowView,
} from "./settings-flow-modal";

// Lets the section renderers below run both inside the setup flow modal
// (renderCurrent/confirm/push) and inline in the settings tab.
export interface SectionHost {
  refresh(): void;
  confirm(
    title: string,
    desc: string,
    cta: string,
    onConfirm: () => void | Promise<void>,
  ): void;
  openFlow(view: SettingsFlowView): void;
}

export const flowSectionHost = (modal: SettingsFlowModal): SectionHost => ({
  refresh: () => modal.renderCurrent(),
  confirm: (title, desc, cta, onConfirm) =>
    modal.confirm(title, desc, cta, onConfirm),
  openFlow: (view) => modal.push(view),
});

// Renders one setting row: `new Setting(container)` in the setup flow modal,
// `group.addSetting(...)` in the settings tab's SettingGroups.
export type SettingRowSink = (render: (setting: Setting) => void) => void;

export const containerRowSink =
  (container: HTMLElement): SettingRowSink =>
  (render) => {
    render(new Setting(container));
  };

const prerequisite = (
  plugin: SupernoteSyncPlugin,
  id: SetupPrerequisiteId,
): SetupPrerequisite =>
  plugin.setupPrerequisites().find((candidate) => candidate.id === id) ?? {
    id,
    state: "missing",
    detail: "This setup item needs attention.",
  };

const chooseMirrorFolder = (
  plugin: SupernoteSyncPlugin,
  host: SectionHost,
  move: boolean,
): void => {
  new VaultFolderPickerModal(
    plugin.app,
    move ? plugin.settings.targetFolder : "",
    (path) => {
      if (!path) {
        new Notice("Choose a folder below the vault root.");
        return;
      }
      if (!move) {
        void plugin.chooseMirrorFolder(path).then((selected) => {
          if (selected) {
            host.refresh();
          }
        });
        return;
      }
      host.confirm(
        "Move Mirror?",
        `Move the Mirror from “${plugin.settings.targetFolder}” to “${path}”? The destination must be empty.`,
        "Move Mirror",
        async () => {
          if (await plugin.moveMirror(path)) {
            host.refresh();
          }
        },
      );
    },
    {
      includeRoot: false,
      placeholder: move
        ? "Choose an empty destination for the Mirror"
        : "Choose the Supernote Mirror folder",
    },
  ).open();
};

export const renderAccountSection = (
  plugin: SupernoteSyncPlugin,
  host: SectionHost,
  addRow: SettingRowSink,
  rowName = "Account",
): void => {
  let email = "";
  let password = "";
  let passwordInput: HTMLInputElement | null = null;
  // Supernote accounts are region-locked: an account registered on the
  // Chinese deployment does not exist on the international one (and vice
  // versa), so the region must be right before signing in. Hidden once
  // signed in — changing it signs you out (see updateSettings).
  if (!plugin.isLoggedIn) {
    addRow((setting) =>
      setting
        .setName("Server region")
        .setDesc(
          "Where your Supernote account was registered. Pick China if your account was created on cloud.supernote.com.cn — the wrong region looks like a wrong password.",
        )
        .addDropdown((dropdown) =>
          dropdown
            .addOption("international", "International")
            .addOption("china", "China")
            .setValue(plugin.settings.cloudRegion)
            .onChange((value) => {
              void plugin.updateSettings({
                cloudRegion: value === "china" ? "china" : "international",
              });
            }),
        ),
    );
  }
  addRow((setting) =>
    setting
      .setName(rowName)
      .setDesc(prerequisite(plugin, "account").detail)
      .addText((text) => {
        text.inputEl.hidden = plugin.isLoggedIn;
        text.setPlaceholder("Email").onChange((value) => {
          email = value;
        });
      })
      .addText((text) => {
        text.inputEl.hidden = plugin.isLoggedIn;
        text.inputEl.type = "password";
        passwordInput = text.inputEl;
        text.setPlaceholder("Password").onChange((value) => {
          password = value;
        });
      })
      .addButton((button) => {
        if (plugin.isLoggedIn) {
          button.setButtonText("Log out").onClick(async () => {
            await plugin.logout();
            host.refresh();
          });
          return;
        }
        button
          .setCta()
          .setButtonText("Sign in")
          .onClick(async () => {
            button.setDisabled(true).setButtonText("Signing in…");
            try {
              const result = await plugin.login(email, password);
              password = "";
              if (passwordInput) {
                passwordInput.value = "";
              }
              if (result?.status === "verification-required") {
                new SupernoteVerificationModal(
                  plugin.app,
                  plugin,
                  result.challenge,
                  () => host.refresh(),
                ).open();
              } else {
                host.refresh();
              }
            } catch {
              button.setDisabled(false).setButtonText("Sign in");
            }
          });
      }),
  );
};

export const renderMirrorRow = (
  plugin: SupernoteSyncPlugin,
  host: SectionHost,
  addRow: SettingRowSink,
  rowName = "Mirror",
): void => {
  const mirror = prerequisite(plugin, "mirror");
  const mirrorBusyReason =
    plugin.isSyncRunning ||
    plugin.isAutomationRunning ||
    plugin.isMirrorMoveRunning
      ? "Wait for the current sync, Automation run, or Mirror move to finish."
      : null;
  addRow((setting) =>
    setting
      .setName(rowName)
      .setDesc(mirrorBusyReason ?? mirror.detail)
      .addButton((button) =>
        button
          .setButtonText(
            mirror.state === "satisfied" ? "Move Mirror" : "Choose",
          )
          .setDisabled(Boolean(mirrorBusyReason))
          .setTooltip(
            mirrorBusyReason ?? "Choose the vault folder used for the Mirror.",
          )
          .onClick(() =>
            chooseMirrorFolder(plugin, host, mirror.state === "satisfied"),
          ),
      ),
  );
};

export const renderMirroredFoldersRow = (
  plugin: SupernoteSyncPlugin,
  host: SectionHost,
  addRow: SettingRowSink,
): void => {
  const browseReason = !plugin.isLoggedIn
    ? "Sign in to Supernote Cloud first."
    : null;
  addRow((setting) =>
    setting
      .setName("Mirrored Cloud folders")
      .setDesc(
        `${plugin.mirroredFoldersDescription} One-way: Cloud changes download into the Mirror folder; vault edits are not uploaded.`,
      )
      .addButton((button) => {
        button
          .setButtonText("Browse cloud")
          .setDisabled(Boolean(browseReason))
          .onClick(() => plugin.openCloudBrowser(() => host.refresh()));
        if (browseReason) {
          button.setTooltip(browseReason);
        }
      }),
  );
};

export const renderPairedFolderRow = (
  plugin: SupernoteSyncPlugin,
  host: SectionHost,
  addRow: SettingRowSink,
): void => {
  const send = prerequisite(plugin, "send-to-supernote");
  const sendReason = !plugin.isLoggedIn
    ? "Sign in to Supernote Cloud first."
    : plugin.isSyncRunning || plugin.isMirrorMoveRunning
      ? "Wait for the current sync or Mirror move to finish."
      : null;
  addRow((setting) => {
    setting.setName("Paired folder").setDesc(sendReason ?? send.detail);
    if (!plugin.sendToSupernoteEnabled) {
      setting.addButton((button) =>
        button
          .setButtonText("Enable")
          .setDisabled(Boolean(sendReason))
          .setTooltip(sendReason ?? "Choose a Supernote Cloud folder.")
          .onClick(() =>
            plugin.openSendToSupernoteFolderPicker(() => host.refresh()),
          ),
      );
      return;
    }
    setting
      .addButton((button) =>
        button
          .setButtonText("Change folder")
          .setDisabled(Boolean(sendReason))
          .onClick(() =>
            plugin.openSendToSupernoteFolderPicker(() => host.refresh()),
          ),
      )
      .addButton((button) =>
        button
          .setWarning()
          .setButtonText("Disable")
          .setDisabled(Boolean(sendReason))
          .onClick(async () => {
            const preview = await plugin.previewDisablePair();
            if (!preview.coveredByMirror && preview.localFiles.length > 0) {
              if (
                !(await confirmPairLocalRemoval(
                  plugin.app,
                  preview.localFiles.length,
                  "Disable",
                ))
              ) {
                return;
              }
              await plugin.disableSendToSupernote(preview);
              host.refresh();
              return;
            }
            host.confirm(
              "Disable Paired folder?",
              "Two-way synchronization will stop. Supernote Cloud will not change.",
              "Disable",
              async () => {
                await plugin.disableSendToSupernote(preview);
                host.refresh();
              },
            );
          }),
      );
  });
};

export const setupFlowView = (
  plugin: SupernoteSyncPlugin,
): SettingsFlowView => ({
  id: "setup",
  title: "Supernote setup",
  render: (modal, container) => {
    const host = flowSectionHost(modal);
    const addRow = containerRowSink(container);
    renderAccountSection(plugin, host, addRow);
    renderMirrorRow(plugin, host, addRow);
    renderMirroredFoldersRow(plugin, host, addRow);
    renderPairedFolderRow(plugin, host, addRow);

    new Setting(container)
      .setName("Transcription")
      .setDesc(prerequisite(plugin, "transcription").detail)
      .addButton((button) =>
        button
          .setButtonText("Configure")
          .onClick(() => host.openFlow(transcriptionEditorView(plugin))),
      );

    new Setting(container)
      .setName("Diagnostics")
      .setDesc("Copy a secret-free report for a bug report.")
      .addButton((button) =>
        button
          .setButtonText("Copy diagnostics")
          .onClick(() => void plugin.copyDiagnostics()),
      );
  },
});

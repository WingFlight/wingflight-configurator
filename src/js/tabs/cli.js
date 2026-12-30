import * as clipboard from "@/js/clipboard.js";
import * as filesystem from '@/js/filesystem.js';
import CliEngine from '@/js/cli_engine.js';
import {
    BACKUP_TYPES,
    runBackupCommand,
    saveBackupToFile,
    replayBackup,
    backupPredatesDampedBaseMode,
    backupPredatesFirmware,
} from '@/js/cli_backup.js';
import { backupUsesRateMode } from '@/js/cli_backup_migrate.js';
import { radioTrimChecklistHtml } from '@/js/radio_trim_upgrade.js';

const tab = {
    tabName: 'cli',
    cliEngine: null,
    GUI: {
        snippetPreviewWindow: null,
        copyButton: null,
        window: null,
        windowWrapper: null,
        textarea: null,
    },
};

async function copyToClipboard(text) {
    try {
        await clipboard.writeText(text);
        const button = tab.GUI.copyButton;
        const origText = button.text();
        const origWidth = button.css("width");
        button.text(i18n.getMessage("cliCopySuccessful"));
        button.css({
            width: origWidth,
            textAlign: "center",
        });
        setTimeout(() => {
            button.text(origText);
            button.css({
                width: "",
                textAlign: "",
            });
        }, 1500);
    } catch (err) {
        console.warn(err);
    }
}

tab.initialize = function (callback) {
    const self = this;

    if (GUI.active_tab !== 'cli') {
        GUI.active_tab = 'cli';
    }

    self.cliEngine = new CliEngine();

    $('#content').load(`${import.meta.env.BASE_URL}src/tabs/cli.html`, function () {

        // translate to user-selected language
        i18n.localizePage();

        tab.adaptPhones();

        self.GUI.copyButton = $('.tab-cli .copy');
        self.GUI.window = $('.tab-cli .window');
        self.GUI.windowWrapper = $('.tab-cli .window .wrapper');
        self.GUI.textarea = $('.tab-cli textarea[name="commands"]');

        $('.tab-cli .save').on('click', async function () {
            const prefix = 'cli';
            const suffix = 'txt';

            try {
              await filesystem.writeTextFile(self.cliEngine.outputHistory, {
                  suggestedName: generateFilename(prefix, suffix),
                  description: `${suffix.toUpperCase()} files`,
              });
            } catch (err) {
                console.log('Failed to save config', err);
            }
        });

        $('.tab-cli .clear').on("click", function () {
            self.cliEngine.clearOutputHistory();
        });

        const backupDialog = $('.dialogCliBackupChoice')[0];

        async function runBackupAndSave(backupType) {
            backupDialog.close();
            GUI.log(i18n.getMessage('cliBackupInProgress'));

            // Start from a clean slate so the saved file (and the captured
            // text) is just the dump/diff output, not whatever was already
            // in the terminal from earlier in the session.
            self.cliEngine.clearOutputHistory();

            const text = await runBackupCommand(self.cliEngine, backupType);

            try {
                await saveBackupToFile(text, `cli_backup_${backupType}`);
            } catch (err) {
                console.log('Failed to save backup', err);
            }
        }

        $('.tab-cli .backup').on('click', function () {
            backupDialog.showModal();
        });

        $('.cliBackupDiffBtn').on('click', () => runBackupAndSave(BACKUP_TYPES.DIFF));
        $('.cliBackupDumpBtn').on('click', () => runBackupAndSave(BACKUP_TYPES.DUMP));

        self.GUI.copyButton.click(function() {
            copyToClipboard(self.cliEngine.outputHistory);
        });

        $('.tab-cli .load').on('click', async function () {
            const previewArea = $("#snippetpreviewcontent textarea#preview");

            function executeSnippet() {
                const commands = previewArea.val();
                // A full backup capture ends with `save`, which this FC's
                // CLI can refuse the first attempt at -- see replayBackup()
                // for why. Loading a backup this way is exactly what that
                // helper is for, same as the Firmware Flasher wizard's
                // automatic restore. An older backup was previewed with its
                // warning, so this is the user explicitly going ahead with it.
                replayBackup(self.cliEngine, commands);
                self.GUI.snippetPreviewWindow.close();
            }

            function previewCommands(result, fileName) {
                if (!self.GUI.snippetPreviewWindow) {
                    self.GUI.snippetPreviewWindow = new jBox("Modal", {
                        id: "snippetPreviewWindow",
                        width: 'auto',
                        height: 'auto',
                        closeButton: 'title',
                        animation: false,
                        isolateScroll: false,
                        title: i18n.getMessage("cliConfirmSnippetDialogTitle", { fileName: fileName }),
                        content: $('#snippetpreviewcontent'),
                        onCreated: () =>
                            $("#snippetpreviewcontent a.confirm").on('click', () => executeSnippet(fileName))
                        ,
                    });
                }

                const parsedLines = result.split('\n').map(line => {
                    const lowerLine = line.toLowerCase().trim();
                    if (
                        lowerLine.startsWith('dump') ||
                        lowerLine.startsWith('diff') ||
                        lowerLine.startsWith('exit')
                    ) {
                        return `# ${line}`;
                    } else {
                        return line;
                    }
                }).join('\n');
                previewArea.val(parsedLines);
                const reSetupWarning = $('#cliBackupReSetupWarning');
                const needsDampedWarning = backupPredatesDampedBaseMode(result);
                reSetupWarning.toggleClass('upgrade-warning', needsDampedWarning);
                if (needsDampedWarning) {
                    reSetupWarning.html(
                        i18n.getMessage('backupPreDampedBaseModeWarning') +
                        radioTrimChecklistHtml((key) => i18n.getMessage(key)),
                    ).show();
                } else if (backupUsesRateMode(result)) {
                    reSetupWarning.html(i18n.getMessage('backupRateModeRemoved')).show();
                } else if (backupPredatesFirmware(result, FC.CONFIG.apiVersion)) {
                    reSetupWarning.html(i18n.getMessage('backupOldFirmwareWarning')).show();
                } else {
                    reSetupWarning.hide();
                }
                self.GUI.snippetPreviewWindow.open();
            }

            try {
                const file = await filesystem.readTextFile({
                    description: "Config files",
                    extensions: [".txt", ".config"],
                });
                if (!file) return;
                previewCommands(file.content, file.name);
            } catch (err) {
                console.log("Failed to load config", err);
            }
        });

        self.exit = function (callback) {
            // In CLI-only fallback mode (unsupported/unrecognised firmware, see
            // connectCli() in serial_backend.js) the CLI is the only tab, so the
            // only way a switch away from it can be requested is the header Flash
            // button. Blocking that behind "type exit" left users stuck: typing
            // exit reboots the FC, and auto-reconnect lands them straight back in
            // the CLI. Let it through -- tab cleanup still sends `exit` (changes
            // are discarded), then the tab switch disconnects and opens the
            // flasher, which suppresses auto-connect while it's active.
            const cliOnlyMode = !GUI.allowedTabs.some((tabName) => tabName !== 'cli');

            if (CONFIGURATOR.cliEngineActive && !cliOnlyMode) {
                const dialog = $('.dialogCLIExit')[0];

                // This tab's own confirm-exit dialog isn't guaranteed
                // to still be in the DOM here -- e.g. #content can get
                // cleared/replaced by something else (a disconnect, a
                // reboot-driven reconnect re-navigating tabs, another
                // tab's own mount) without this tab ever getting a
                // chance to re-render it. There's nothing to show a
                // confirmation in at that point, so exit the CLI
                // session directly (the same close() tab.cleanup()
                // itself calls once this function's callback fires
                // normally) rather than throwing here -- an uncaught
                // exception would abort the whole tab-switch chain and
                // leave the flight controller stuck in CLI mode with
                // nothing left to ever close it.
                if (!dialog) {
                    self.cliEngine.close(callback);
                    return;
                }

                $('.cliExitBackBtn').click(function () {
                    $('.cliExitBackBtn').off('click');
                    dialog.close();
                });

                dialog.showModal();
            }
            else {
                callback?.();
            }
        };

        self.activateCli();

        GUI.saveDefaultTab('status');

        GUI.content_ready(callback);
    });
};

tab.activateCli = function () {
    return new Promise(resolve => {
        CONFIGURATOR.cliEngineActive = true;
        CONFIGURATOR.cliTab = 'cli';
        this.cliEngine.setUi(this.GUI.window, this.GUI.windowWrapper, this.GUI.textarea);
        this.cliEngine.initializeAutoComplete();
        this.cliEngine.enterCliMode();

        const waitForValidCliEngine = setInterval(() => {
            if (CONFIGURATOR.cliEngineValid) {
                clearInterval(waitForValidCliEngine);
                GUI.timeout_add('enter_cli', () => {
                    resolve();
                }, 500);
            }
        }, 500);
    });
};

tab.adaptPhones = function () {
    if ($(window).width() < 575) {
        const backdropHeight = $('.note').height() + 22 + 38;
        $('.backdrop').css('height', `calc(100% - ${backdropHeight}px)`);
    }

    if (GUI.isCordova()) {
        UI_PHONES.initToolbar();
    }
};

tab.read = function (readInfo) {
    this.cliEngine.readSerial(readInfo);
};

tab.cleanup = function (callback) {
    if (tab.GUI.snippetPreviewWindow) {
        tab.GUI.snippetPreviewWindow.destroy();
        tab.GUI.snippetPreviewWindow = null;
    }

    if (!(CONFIGURATOR.connectionValid && CONFIGURATOR.cliEngineValid && CONFIGURATOR.cliEngineActive)) {
        callback?.();
        return;
    }
    this.cliEngine.close(callback);

    CliAutoComplete.cleanup();
    $(CliAutoComplete).off();
};

TABS[tab.tabName] = tab;

if (import.meta.hot) {
    import.meta.hot.accept((newModule) => {
        if (newModule && GUI.active_tab === tab.tabName) {
            TABS[tab.tabName].initialize();
        }
    });

    import.meta.hot.dispose(() => {
        tab.cleanup();
    });
}

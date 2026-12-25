// Shared helpers for running a CLI-based configuration backup (`dump all` /
// `diff all`) and, symmetrically, replaying a previously captured backup back
// into the CLI to restore it. Used by the CLI tab's "Backup" button (where a
// CliEngine + window is already wired up and the serial port is already
// connected) and by the Firmware Flasher's "Backup before flashing" option
// (where neither is true, so this also has to open/close the serial
// connection itself).
import CliEngine from "@/js/cli_engine.js";
import { CONFIGURATOR } from "@/js/configurator.svelte.js";
import { generateFilename } from "@/js/main.js";
import { writeTextFile } from "@/js/filesystem.js";
import { migrateBackupForDampedBaseMode } from "@/js/cli_backup_migrate.js";

export const BACKUP_TYPES = {
  DIFF: "diff",
  DUMP: "dump",
};

const BACKUP_COMMANDS = {
  [BACKUP_TYPES.DIFF]: "diff all",
  [BACKUP_TYPES.DUMP]: "dump all",
};

// What a board with no published target (a DIY build, say) needs carried
// across a flash in place of one: its pins, timers, DMA and other hardware
// settings. `bare` diffs against the plain MCU build's defaults rather than
// whatever custom defaults the board was last flashed with -- otherwise a
// board that already carries its config as custom defaults would diff as
// empty. It also skips the `batch start`/`batch end` wrapper, so the output
// reads like a wingflight-targets .config. A diff rather than a dump, since
// it has to fit the custom defaults area (6K on F405/F411/F722).
const HARDWARE_CONFIG_COMMAND = "diff hardware bare";

// Both `dump all` and `diff all` open with cli.c's printVersion() banner --
// "# Wingflight / <target> (...) <version> ...". A board still running
// Rotorflight, Betaflight, or anything else prints its own firmware name
// there instead, which is what this checks for: the settings a `dump`/`diff`
// captures aren't guaranteed to mean the same thing (or even parse) once
// replayed into Wingflight's CLI after the flash, so a backup that doesn't
// match shouldn't be trusted for an automatic restore -- see its one caller
// in FirmwareFlasher.svelte.
const WINGFLIGHT_VERSION_BANNER = /^#\s*Wingflight\s*\//m;

export function isWingflightBackup(text) {
  return !!text && WINGFLIGHT_VERSION_BANNER.test(text);
}

// Firmware before MSP API 22.16 kept bus servos in slots of their own: S9-S32
// were bus channels 1-24, and `bus_servo_clone_pwm` copied the PWM servos
// onto the bus. From 22.16 servo N is sent on PWM output N and on bus channel
// N alike, so a `servo`, `servo trim` or `mixer rule` line that names servo 9
// or above from an older backup now means a servo 8 channels away. Replayed
// as it is, it would move the wrong servo, so those lines are left out (as a
// comment saying so) and that part is set up again by hand. Servos 1-8 mean
// the same as before. The API version is in the banner `dump`/`diff` open
// with ("... MSP API: 22.15"); text without one is replayed as it is.
const SERVO_LIST_API = { major: 22, minor: 16 };
const DAMPED_BASE_MODE_API = { major: 22, minor: 17 };
const BACKUP_API_VERSION = /^#.*\bMSP API:\s*(\d+)\.(\d+)/m;
const OLD_BUS_SERVO_LINES = [
  /^servo\s+(trim\s+)?(9|[12]\d|3[0-2])\b/i,
  /^mixer\s+rule\s+\d+\s+\S+\s+\S+\s+S(9|[12]\d|3[0-2])\b/i,
  /^set\s+bus_servo_clone_pwm\b/i,
];
// Lines that go as well, but with nothing to set up again by hand: servos 9
// and above never had a pin, yet a `dump` lists `resource SERVO 9 NONE` to 32,
// which 22.16 rejects (and a rejected line blocks the save). And copying the
// PWM servos onto the bus is what 22.16 always does.
const OLD_SERVO_LINES_WITHOUT_EFFECT = [
  /^resource\s+SERVO\s+(9|[12]\d|3[0-2])\s+NONE$/i,
  /^set\s+bus_servo_clone_pwm\s*=\s*ON$/i,
];

function backupApiVersion(text) {
  const match = text ? BACKUP_API_VERSION.exec(text) : null;
  if (!match) {
    return null;
  }
  return { major: Number(match[1]), minor: Number(match[2]) };
}

function parseApiVersion(version) {
  const match = version ? /^(\d+)\.(\d+)/.exec(version) : null;
  if (!match) {
    return null;
  }
  return { major: Number(match[1]), minor: Number(match[2]) };
}

function apiVersionPredates(version, api) {
  return (
    !!version &&
    !!api &&
    (version.major < api.major ||
      (version.major === api.major && version.minor < api.minor))
  );
}

function backupApiPredates(text, api) {
  return apiVersionPredates(backupApiVersion(text), api);
}

export function backupPredatesServoList(text) {
  return backupApiPredates(text, SERVO_LIST_API);
}

// MSP API 22.17 replaced the always-on RATE loop with DAMPED as the base
// mode, made RATE a switch, retired TRADITIONAL, read the F gain as a 0-200
// percent match instead of a gain and added throws and per-axis damping.
// Settings in an older backup don't mean the same thing once replayed into
// 22.17 firmware, so the UI warns before replaying it and tells the user to
// double-check every setting. The API version is in the banner `dump`/`diff`
// open with; text without one is not flagged here.
export function backupPredatesDampedBaseMode(text) {
  return backupApiPredates(text, DAMPED_BASE_MODE_API);
}

// Backups from early 22.17 builds can also carry the now-removed
// `rate_default` setting. Replaying it would be a CLI error (which blocks
// save), and the restore removes the line and forces DAMPED, so warn for
// those too.
export function backupNeedsDampedBaseModeWarning(text) {
  return (
    backupPredatesDampedBaseMode(text) ||
    (Boolean(text) && /^\s*set\s+rate_default\s*=/im.test(text))
  );
}

// True when the backup's MSP API is older than the firmware it is being
// restored into (e.g. "22.17.0"). A backup with no version banner is not
// judged here.
export function backupPredatesFirmware(text, apiVersion) {
  return apiVersionPredates(backupApiVersion(text), parseApiVersion(apiVersion));
}

// Returns the text to replay and the lines that were left out of it and need
// setting up again by hand.
export function adaptBackupForServoList(text) {
  if (!backupPredatesServoList(text)) {
    return { text, skipped: [] };
  }
  const skipped = [];
  const lines = text.split("\n").map((line) => {
    const command = line.trim();
    if (OLD_SERVO_LINES_WITHOUT_EFFECT.some((pattern) => pattern.test(command))) {
      return `# skipped, no longer needed from MSP API 22.16: ${command}`;
    }
    if (OLD_BUS_SERVO_LINES.some((pattern) => pattern.test(command))) {
      skipped.push(command);
      return `# skipped, bus servos are numbered differently from MSP API 22.16: ${command}`;
    }
    return line;
  });
  return { text: lines.join("\n"), skipped };
}

const CLI_ENTER_TIMEOUT_MS = 8000;
const CLI_IDLE_MS = 750;
// A freshly-flashed wing FC has a lot more to bring up on boot (servo mixer,
// gyro RPM notch filters, etc.) than a simple quad, and how long that takes
// varies with the board and firmware. These used to allow ~28s of total
// retry budget (3 attempts, 2s apart), which was routinely not enough --
// the FC just wasn't back on the bus yet, so every attempt failed and the
// wizard fell back to "Skip", pushing the user to a manual CLI restore
// instead. Retrying more, and for longer between attempts, costs nothing
// when the FC comes back quickly and saves the manual fallback when it
// doesn't.
const CLI_RECONNECT_ATTEMPTS = 8;
const CLI_RECONNECT_DELAY_MS = 3000;

// See replayBackup() below for what this is working around.
const SAVE_RETRY_ATTEMPTS = 2;

// This firmware's CLI has no "just switch back to MSP" exit -- both `exit`
// and `save` always end in a real cliReboot() (see cliExit()/cliSave() in
// cli.c). Whatever comes next on this port (the Firmware Flasher's own MSP
// reconnect, for one) needs the flight controller to have actually finished
// rebooting -- sensors reinitialised, USB/UART back up -- or it'll find
// nothing answering and time out. This is a blind wait (there's no reliable
// "boot finished" signal to listen for), sized generously for that.
const CLI_REBOOT_WAIT_MS = 3000;

// CliEngine writes its output straight into jQuery GUI elements. When there's
// no visible CLI tab/dialog to give it (e.g. running from the Firmware
// Flasher), hand it detached ones so it can still run.
function headlessCliEngine() {
  const cliEngine = new CliEngine();
  cliEngine.setUi($("<div>"), $("<div>"), $("<textarea>"));
  return cliEngine;
}

function waitForCliValid(timeoutMs) {
  return new Promise((resolve) => {
    if (CONFIGURATOR.cliEngineValid) {
      resolve(true);
      return;
    }
    const timeout = setTimeout(() => {
      clearInterval(poll);
      resolve(false);
    }, timeoutMs);
    const poll = setInterval(() => {
      if (CONFIGURATOR.cliEngineValid) {
        clearInterval(poll);
        clearTimeout(timeout);
        resolve(true);
      }
    }, 200);
  });
}

// Resolves once no CLI response has arrived for `idleMs` -- used to detect
// that a `dump all`/`diff all` has finished printing.
function waitForIdle(cliEngine, idleMs) {
  return new Promise((resolve) => {
    let lastReceived = performance.now();
    cliEngine.subscribeResponseCallback(() => {
      lastReceived = performance.now();
    });
    const check = setInterval(() => {
      if (performance.now() - lastReceived > idleMs) {
        clearInterval(check);
        cliEngine.unsubscribeResponseCallback();
        resolve();
      }
    }, 200);
  });
}

function openSerial(port, baud) {
  return new Promise((resolve) => {
    serial.connect(port, { bitrate: baud }, (openInfo) => resolve(!!openInfo));
  });
}

function closeSerial() {
  return new Promise((resolve) => {
    if (serial.connected || serial.connectionId) {
      serial.disconnect(() => resolve());
    } else {
      resolve();
    }
  });
}

/**
 * Sends a `dump all`/`diff all` on an already-connected, already-in-CLI-mode
 * `cliEngine` and resolves with the captured output once it settles.
 */
export async function runBackupCommand(cliEngine, backupType) {
  return runCliCommand(cliEngine, BACKUP_COMMANDS[backupType]);
}

async function runCliCommand(cliEngine, command) {
  cliEngine.sendLine(command);
  await waitForIdle(cliEngine, CLI_IDLE_MS);
  return cliEngine.outputHistory;
}

// True if `text`'s last command is a bare `save` -- i.e. it looks like a full
// `dump all`/`diff all` backup capture rather than some other snippet (a
// handful of `set`s, say) that was never meant to save/reboot anything.
// Gates replayBackup()'s save-retry below: resending `save` after a snippet
// that doesn't end with one would just be sending a command that was never
// part of what was loaded.
//
// Blank and `#` lines are skipped -- the CLI treats `#` lines as comments,
// and a capture straight off the FC (backupOverSerial()/runBackupCommand())
// always ends with the CLI's own "# " prompt after the `save`. Checking only
// the last non-blank line saw that prompt, never matched, and silently
// skipped the save-retry for every restore.
function endsWithSave(text) {
  const lines = text.split("\n").map((line) => line.trim());
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i].length === 0 || lines[i].startsWith("#")) continue;
    return lines[i].toLowerCase() === "save";
  }
  return false;
}

/**
 * Executes `commandsText` on an already-connected, already-in-CLI-mode
 * `cliEngine`, same as `cliEngine.executeCommands()` -- except that when
 * the text looks like a full backup capture (see endsWithSave() above), it
 * also makes sure the trailing `save` actually takes.
 *
 * This firmware's cliSave() refuses to actually persist/reboot if any CLI
 * error was recorded earlier in the session -- and `defaults nosave`, which
 * every replayed backup starts with, reliably raises a spurious one of its
 * own (`###ERROR IN map: PARSING FAILED###`, an artifact of the FC's own
 * internal reset -- see cli_engine.js's #defaultsDelayMs comment). So the
 * `save` a backup ends with routinely gets rejected ("...PLEASE FIX ERRORS
 * THEN 'SAVE'###") instead of acted on, leaving the FC sitting in CLI mode
 * -- never rebooting. Resending a bare `save` is what clears it in
 * practice, so this keeps resending (up to SAVE_RETRY_ATTEMPTS extra times)
 * until the FC actually reboots -- readSerial() sees "Rebooting" and flips
 * cliEngineValid off.
 *
 * Resolves true if nothing needed confirming, or a reboot was observed;
 * false if the text looked like a backup but the FC never rebooted after
 * all the retries.
 */
export async function replayBackup(cliEngine, backupText) {
  const { text: servoText, skipped } = adaptBackupForServoList(backupText);
  if (skipped.length > 0) {
    console.warn(
      `Restore: left out ${skipped.length} bus servo line(s) from a backup made before MSP API 22.16`,
      skipped,
    );
    // Shown in the log, which is on screen in the CLI tab and the flasher.
    GUI.log(i18n.getMessage("backupOldBusServosSkipped", [skipped.length]));
  }

  const {
    text: commandsText,
    migrated,
    bidirectional,
    rateAdded,
    dropped = [],
  } = migrateBackupForDampedBaseMode(servoText);
  if (migrated) {
    GUI.log(i18n.getMessage("backupMigratedDampedBaseMode"));
  }
  if (bidirectional) {
    GUI.log(
      i18n.getMessage(
        rateAdded ? "backupMigrated4dRate" : "backupMigrated4d",
      ),
    );
  }
  if (dropped.length > 0) {
    GUI.log(i18n.getMessage("backupMigratedDropped", [dropped.join(", ")]));
  }

  await cliEngine.executeCommands(commandsText);

  if (!endsWithSave(commandsText)) {
    return true;
  }

  let rebooted = false;
  for (let attempt = 0; attempt <= SAVE_RETRY_ATTEMPTS; attempt++) {
    await waitForIdle(cliEngine, CLI_IDLE_MS);
    rebooted = !CONFIGURATOR.cliEngineValid;
    if (rebooted || attempt === SAVE_RETRY_ATTEMPTS) break;

    console.log(
      `Restore: FC did not reboot after 'save' -- resending (attempt ${attempt + 1}/${SAVE_RETRY_ATTEMPTS})`,
    );
    cliEngine.sendLine("save");
  }

  return rebooted;
}

/**
 * Connects to `port`, enters CLI mode, runs a `dump all`/`diff all` backup
 * and disconnects again -- headless, no CLI tab/dialog needs to be mounted.
 * Resolves with the captured CLI text, or null if it couldn't connect/enter
 * CLI mode. `onStatus`, if given, is called with "connecting" then "running"
 * as the backup progresses -- for a caller (e.g. a wizard dialog) that wants
 * to show live status.
 */
export async function backupOverSerial(port, baud, backupType, onStatus) {
  return captureOverSerial(port, baud, BACKUP_COMMANDS[backupType], onStatus);
}

/**
 * Same as backupOverSerial(), but captures the board's hardware config (see
 * HARDWARE_CONFIG_COMMAND above) instead of a full backup -- for flashing a
 * board that has no published target.
 */
export async function readHardwareConfigOverSerial(port, baud, onStatus) {
  return captureOverSerial(port, baud, HARDWARE_CONFIG_COMMAND, onStatus);
}

async function captureOverSerial(port, baud, command, onStatus) {
  CONFIGURATOR.cliEngineValid = false;
  onStatus?.("connecting");

  const opened = await openSerial(port, baud);
  if (!opened) return null;

  const cliEngine = headlessCliEngine();
  const onReceive = (info) => cliEngine.readSerial(info);
  serial.onReceive.addListener(onReceive);
  CONFIGURATOR.cliTab = "firmware_flasher";
  cliEngine.enterCliMode();

  const valid = await waitForCliValid(CLI_ENTER_TIMEOUT_MS);
  if (!valid) {
    serial.onReceive.removeListener(onReceive);
    await closeSerial();
    return null;
  }

  onStatus?.("running");
  const text = await runCliCommand(cliEngine, command);

  // Leaving CLI mode (however we do it) reboots the flight controller -- see
  // CLI_REBOOT_WAIT_MS above -- so disconnect first and then wait, rather
  // than holding this connection open across a reset we can't observe.
  await new Promise((resolve) => cliEngine.close(resolve));
  serial.onReceive.removeListener(onReceive);
  await closeSerial();
  await new Promise((resolve) => setTimeout(resolve, CLI_REBOOT_WAIT_MS));

  return text;
}

/**
 * Reconnects to `port` (retrying a few times while a freshly-flashed board
 * boots) and replays a previously-captured `dump all`/`diff all` backup via
 * replayBackup() above -- see there for why its trailing `save` can need
 * resending. Resolves true only once a reboot was actually observed; false
 * if the replay couldn't be sent at all, or the FC never rebooted after it.
 * `onStatus`, if given, is called with "connecting" then "running".
 */
export async function restoreOverSerial(port, baud, backupText, onStatus) {
  let valid = false;
  let cliEngine;
  let onReceive;

  onStatus?.("connecting");

  for (let attempt = 0; attempt < CLI_RECONNECT_ATTEMPTS && !valid; attempt++) {
    if (attempt > 0) {
      await new Promise((resolve) =>
        setTimeout(resolve, CLI_RECONNECT_DELAY_MS),
      );
    }

    CONFIGURATOR.cliEngineValid = false;

    const opened = await openSerial(port, baud);
    if (!opened) {
      console.log(
        `Restore: reconnect attempt ${attempt + 1}/${CLI_RECONNECT_ATTEMPTS} -- port not open yet, retrying`,
      );
      continue;
    }

    cliEngine = headlessCliEngine();
    onReceive = (info) => cliEngine.readSerial(info);
    serial.onReceive.addListener(onReceive);
    CONFIGURATOR.cliTab = "firmware_flasher";
    cliEngine.enterCliMode();

    valid = await waitForCliValid(CLI_ENTER_TIMEOUT_MS);
    if (!valid) {
      console.log(
        `Restore: reconnect attempt ${attempt + 1}/${CLI_RECONNECT_ATTEMPTS} -- port opened but FC never entered CLI mode, retrying`,
      );
      serial.onReceive.removeListener(onReceive);
      await closeSerial();
    }
  }

  if (!valid) return false;

  onStatus?.("running");
  const rebooted = await replayBackup(cliEngine, backupText);

  if (!rebooted) {
    console.log(
      "Restore: FC never rebooted after replaying the backup -- treating restore as failed",
    );
    serial.onReceive.removeListener(onReceive);
    await closeSerial();
    return false;
  }

  // the FC is rebooting (or about to) -- like `exit`, that's not instant, so
  // give it the same window CLI_REBOOT_WAIT_MS elsewhere allows for it to
  // actually finish before we disconnect.
  await new Promise((resolve) => setTimeout(resolve, CLI_REBOOT_WAIT_MS));

  serial.onReceive.removeListener(onReceive);
  await closeSerial();

  return true;
}

// Best-effort save -- failure (including the user cancelling the file
// picker) is left for the caller to decide whether it matters.
export async function saveBackupToFile(text, prefix) {
  return writeTextFile(text, {
    suggestedName: generateFilename(prefix, "txt"),
    description: "TXT files",
  });
}

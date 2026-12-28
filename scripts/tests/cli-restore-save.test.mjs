import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';
import { migrateBackupForDampedBaseMode } from '../../src/js/cli_backup_migrate.js';

// Exercise the real replayBackup()/endsWithSave() with the CLI engine stubbed
// (cli_backup.js itself pulls in browser-only modules).
const source = readFileSync(new URL('../../src/js/cli_backup.js', import.meta.url), 'utf8');
// replayBackup() first drops bus servo lines from backups made before MSP API
// 22.16 (adaptBackupForServoList()), so that helper and its constants come too.
const servoListConstants = source.match(/^const SERVO_LIST_API[^]*?\n\];\n[^]*?\n\];/m);
assert.ok(servoListConstants, 'servo list constants');
const functions = [
    servoListConstants[0],
    ...[
        'parseApiVersion',
        'apiVersionPredates',
        'backupApiVersion',
        'backupApiPredates',
        'backupPredatesServoList',
        'backupPredatesDampedBaseMode',
        'backupNeedsDampedBaseModeWarning',
        'backupPredatesFirmware',
        'adaptBackupForServoList',
        'endsWithSave',
        'replayBackup',
    ].map((name) => {
        const match = source.match(new RegExp(`^(?:export )?(?:async )?function ${name}\\([^]*?\\n}`, 'm'));
        assert.ok(match, name);
        return match[0].replace('export ', '');
    }),
].join('\n');

// Tail of a real `diff all` capture: the FC prints `save` and then its prompt.
const capture = [
    '# diff all',
    '# version',
    '# Wingflight / STM32H743 (SH74) 4.6.0-0.0.26',
    'batch start',
    'defaults nosave',
    'set some_renamed_setting = 5',
    '# save configuration',
    'save',
    '# ',
].join('\r\n');

// Simulated FC: rejects the first `save` if any line errored (as cliSave()'s
// tryPrepareSave() does), accepts the next one.
function setup({ erroringLines = [] } = {}) {
    const sent = [];
    const context = {
        SAVE_RETRY_ATTEMPTS: 2, CLI_IDLE_MS: 0, console: { log() {}, warn() {} },
        CONFIGURATOR: { cliEngineValid: true },
        waitForIdle: async () => {},
        logged: [],
        i18n: { getMessage: (key, args) => (args === undefined ? key : `${key}:${args}`) },
        migrateBackupForDampedBaseMode,
    };
    context.GUI = { log: (message) => context.logged.push(message) };
    let batchError = false;
    const fc = (line) => {
        sent.push(line);
        if (erroringLines.includes(line)) batchError = true;
        if (line === 'save') {
            if (batchError) batchError = false;
            else context.CONFIGURATOR.cliEngineValid = false; // "Rebooting"
        }
    };
    context.cliEngine = {
        executeCommands: async (text) => text.split('\n').map((l) => l.trim()).filter(Boolean).forEach(fc),
        sendLine: fc,
    };
    vm.createContext(context);
    vm.runInContext(functions, context);
    return { context, sent };
}

test('a capture ending in the CLI prompt still counts as ending with save', () => {
    const { context } = setup();
    assert.equal(context.endsWithSave(capture), true);
    assert.equal(context.endsWithSave('set a = 1\n# comment\n'), false);
});

test('a save rejected because of CLI errors is resent until the FC reboots', async () => {
    const { context, sent } = setup({ erroringLines: ['set some_renamed_setting = 5'] });
    assert.equal(await context.replayBackup(context.cliEngine, capture), true);
    assert.deepEqual(sent.filter((l) => l === 'save'), ['save', 'save']);
});

test('reports failure when the FC never reboots', async () => {
    const { context } = setup();
    context.cliEngine.sendLine = () => {};
    context.cliEngine.executeCommands = async () => {};
    assert.equal(await context.replayBackup(context.cliEngine, capture), false);
});

// Bus servos were S9-S32 before MSP API 22.16; those lines would now move the wrong servo.
function withLines(apiVersion, lines) {
    return capture
        .replace('# version', `# version\r\n# MSP API: ${apiVersion}`)
        .replace('defaults nosave', ['defaults nosave', ...lines].join('\r\n'));
}

test('a backup from before MSP API 22.16 has its bus servo lines left out when replayed', async () => {
    const { context, sent } = setup();
    const backup = withLines('22.15', ['servo 1 1500 1000 2000', 'servo 9 1500 1000 2000', 'set bus_servo_clone_pwm = ON']);
    assert.equal(await context.replayBackup(context.cliEngine, backup), true);
    assert.ok(sent.includes('servo 1 1500 1000 2000'));
    assert.ok(!sent.includes('servo 9 1500 1000 2000'));
    assert.ok(!sent.includes('set bus_servo_clone_pwm = ON'));
    // Copying the PWM servos onto the bus is what 22.16 does anyway: nothing to set up again.
    assert.deepEqual(context.logged, ['backupOldBusServosSkipped:1', 'backupMigratedDampedBaseMode']);
});

test('a dump from before MSP API 22.16 restores without a rejected servo resource', async () => {
    const resources = Array.from({ length: 32 }, (_, i) => `resource SERVO ${i + 1} ${i < 2 ? `B0${i + 4}` : 'NONE'}`);
    // MSP API 22.16 has pins for servos 1-8 only and answers the others with an error.
    const { context, sent } = setup({ erroringLines: resources.slice(8) });
    const backup = withLines('22.15', [...resources, 'set bus_servo_clone_pwm = ON']);
    assert.equal(await context.replayBackup(context.cliEngine, backup), true);
    assert.deepEqual(sent.filter((l) => l.startsWith('resource')), resources.slice(0, 8));
    assert.deepEqual(sent.filter((l) => l === 'save'), ['save']); // taken the first time
    // no request to set up servos by hand: none were in use
    assert.deepEqual(context.logged, ['backupMigratedDampedBaseMode']);
});

test('bus servos that did not copy the PWM servos are still reported', async () => {
    const { context, sent } = setup();
    const backup = withLines('22.15', ['set bus_servo_clone_pwm = OFF']);
    assert.equal(await context.replayBackup(context.cliEngine, backup), true);
    assert.ok(!sent.some((l) => l.includes('bus_servo_clone_pwm') && !l.startsWith('#')));
    assert.deepEqual(context.logged, ['backupOldBusServosSkipped:1', 'backupMigratedDampedBaseMode']);
});

test('a backup from MSP API 22.16 on keeps its bus servo lines', async () => {
    const { context, sent } = setup();
    const backup = withLines('22.16', ['servo 9 1500 1000 2000']);
    assert.equal(await context.replayBackup(context.cliEngine, backup), true);
    assert.ok(sent.includes('servo 9 1500 1000 2000'));
    assert.deepEqual(context.logged, ['backupMigratedDampedBaseMode']);
});

test('a backup from before MSP API 22.17 is restored with the warning helpers flagging it', async () => {
    const { context, sent } = setup();
    const backup = withLines('22.16', ['set some_renamed_setting = 5']);
    assert.equal(context.backupPredatesDampedBaseMode(backup), true);
    assert.equal(context.backupPredatesDampedBaseMode(withLines('22.17', [])), false);
    assert.equal(context.backupPredatesDampedBaseMode(capture), false);
    assert.equal(context.backupNeedsDampedBaseModeWarning(backup), true);
    assert.equal(context.backupNeedsDampedBaseModeWarning(withLines('22.17', ['set rate_default = ON'])), true);
    assert.equal(context.backupNeedsDampedBaseModeWarning(withLines('22.17', [])), false);
    assert.equal(context.backupPredatesFirmware(backup, '22.17.0'), true);
    assert.equal(context.backupPredatesFirmware(withLines('22.17', []), '22.17.0'), false);
    assert.equal(context.backupPredatesFirmware(capture, '22.17.0'), false);

    assert.equal(await context.replayBackup(context.cliEngine, backup), true);
    assert.ok(sent.includes('set some_renamed_setting = 5'));
    assert.ok(sent.includes('save'));
    assert.deepEqual(context.logged, ['backupMigratedDampedBaseMode']);
});

test('a removed rate_default setting is stripped when replaying', async () => {
    const { context, sent } = setup();
    const backup = withLines('22.17', ['set rate_default = ON']);
    assert.equal(await context.replayBackup(context.cliEngine, backup), true);
    assert.ok(!sent.includes('set rate_default = ON'));
    assert.ok(sent.includes('save'));
    assert.deepEqual(context.logged, ['backupMigratedDampedBaseMode']);
});

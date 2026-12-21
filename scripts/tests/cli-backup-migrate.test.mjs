import assert from 'node:assert/strict';
import { test } from 'node:test';
import { migrateBackupForDampedBaseMode } from '../../src/js/cli_backup_migrate.js';

function oldBackup(body, { api = '22.16', title = '# diff all' } = {}) {
    return [
        title,
        '# version',
        `# Wingflight / STM32H743 (SH74) 4.6.0-0.0.16 2026-11-01 / 00:00:00 (abc) MSP API: ${api}`,
        'batch start',
        'defaults nosave',
        ...body,
        '# save configuration',
        'save',
        '# ',
    ].join('\r\n');
}

function outputLines(result) {
    return result.text.split(/\r?\n/);
}

test('a pre-22.17 backup gets the throws, expo and F gain translated and forces DAMPED', () => {
    const result = migrateBackupForDampedBaseMode(oldBackup([
        'set some_setting = 7',
        'profile 0',
        '# profile 0',
        'set roll_f_gain = 65',
        'set pitch_f_gain = 65',
        'set yaw_f_gain = 65',
        'profile 1',
        '# profile 1',
        'set roll_f_gain = 100',
        '# restore original profile selection',
        'profile 0',
        'rateprofile 0',
        '# rateprofile 0',
        'set roll_rc_rate = 50',
        'set pitch_rc_rate = 40',
        'set yaw_rc_rate = 30',
        'set roll_expo = 30',
        'set pitch_expo = 30',
        'set yaw_expo = 30',
        'set roll_srate = 5',
        'set pitch_srate = 5',
        'set yaw_srate = 5',
        'rateprofile 1',
        '# rateprofile 1',
        'set roll_rc_rate = 80',
        'set roll_expo = 40',
        'set roll_srate = 20',
        '# restore original rateprofile selection',
        'rateprofile 0',
    ]));

    assert.equal(result.migrated, true);
    const lines = outputLines(result);
    assert.ok(!lines.some((line) => line.startsWith('set rate_default')));
    assert.equal(lines.filter((line) => line === 'set gyro_authority = 40,40,40').length, 2);
    assert.equal(lines.filter((line) => line === 'set iterm_stick_limit = 0,0,0').length, 2);

    assert.ok(lines.includes('set roll_f_gain = 99'));
    assert.ok(lines.includes('set pitch_f_gain = 98'));
    assert.ok(lines.includes('set yaw_f_gain = 81'));
    assert.ok(lines.includes('set roll_f_gain = 152'));
    assert.equal(lines.filter((line) => line.startsWith('set roll_f_gain')).length, 2);

    assert.ok(lines.includes('set throw = 41,33,30'));
    assert.ok(lines.includes('set throw = 65,33,30'));
    // Default expo/shape stays at the default expo; the custom Shape is folded in.
    assert.ok(lines.includes('set roll_expo = 30'));
    assert.ok(lines.includes('set roll_expo = 42'));
    assert.ok(lines.includes('set pitch_expo = 30'));
    assert.ok(lines.includes('set yaw_expo = 30'));
    assert.ok(!lines.some((line) => line.includes('_srate')));
    // The old selection restore is not given a second set of generated values.
    assert.equal(lines.filter((line) => line === 'set throw = 41,33,30').length, 1);
});

test('an old TRADITIONAL switch is dropped and gyro authority is opened up', () => {
    const result = migrateBackupForDampedBaseMode(oldBackup([
        'aux 0 65 4 1300 1700 0 0',
        'aux 1 1 5 1300 1700 0 65',
        'aux 2 0 0 900 900 0 0',
    ]));

    const lines = outputLines(result);
    assert.ok(!lines.some((line) => line.startsWith('aux 0 ')));
    assert.ok(!lines.some((line) => line.startsWith('aux 1 ')));
    assert.ok(lines.includes('aux 2 0 0 900 900 0 0'));
    assert.ok(!lines.some((line) => line.startsWith('aux') && line.includes(' 66 ')));
    assert.ok(lines.includes('set gyro_authority = 100,100,100'));
    assert.ok(result.notes.some((note) => note.includes('TRADITIONAL')));
});

test('old saved servo trims are folded into servo centers and drop the trim lines', () => {
    const result = migrateBackupForDampedBaseMode(oldBackup([
        'servo 1 1500 -600 600 500 500 0 0',
        'servo trim 1 50',
        'servo trim 2 -25',
        'servo trim 3 0',
    ]));

    const lines = outputLines(result);
    assert.ok(lines.includes('servo 1 1550 -650 550 500 500 0 0'));
    assert.ok(lines.includes('servo 2 1475 -575 625 500 500 0 0'));
    assert.ok(!lines.some((line) => line.startsWith('servo trim ')));
});

test('removed adjustments are dropped and F-gain adjustment ranges are converted', () => {
    const result = migrateBackupForDampedBaseMode(oldBackup([
        'adjfunc 0 17 0 1300 1700 0 1300 1700 1300 1700 1 50 150',
        'adjfunc 1 5 0 1300 1700 0 1300 1700 1300 1700 1 0 100',
        'adjfunc 2 89 0 1300 1700 0 1300 1700 1300 1700 1 -10 10',
    ]));

    const lines = outputLines(result);
    assert.ok(lines.includes('adjfunc 0 17 0 1300 1700 0 1300 1700 1300 1700 1 76 200'));
    assert.ok(!lines.some((line) => line.startsWith('adjfunc 1 ')));
    assert.ok(!lines.some((line) => line.startsWith('adjfunc 2 ')));
});

test('22.17 and unversioned text without rate_default are left alone', () => {
    const current = oldBackup(['profile 0', 'set roll_expo = 30'], { api: '22.17' });
    assert.deepEqual(migrateBackupForDampedBaseMode(current), { text: current, migrated: false, notes: [] });

    const unversioned = '# diff all\nprofile 0\nset roll_expo = 30\n';
    assert.deepEqual(migrateBackupForDampedBaseMode(unversioned), { text: unversioned, migrated: false, notes: [] });
});

test('a removed rate_default line is stripped from any backup', () => {
    const current = oldBackup(['set rate_default = ON', 'profile 0', 'set roll_expo = 30'], { api: '22.17' });
    const result = migrateBackupForDampedBaseMode(current);

    assert.equal(result.migrated, true);
    const lines = outputLines(result);
    assert.ok(!lines.some((line) => line.startsWith('set rate_default')));
    assert.ok(lines.includes('set roll_expo = 30'));
    assert.ok(result.notes.some((note) => note.includes('rate_default')));
});

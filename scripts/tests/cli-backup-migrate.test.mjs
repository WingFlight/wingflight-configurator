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

test('a servo line with an update rate keeps its speed and flags when a trim is folded in', () => {
    const result = migrateBackupForDampedBaseMode(oldBackup([
        'servo 1 1580 -420 470 500 500 333 0 1',
        'servo 2 1500 -500 500 500 500 50 120 0',
        'servo trim 1 20',
        'servo trim 2 -10',
    ]));

    const lines = outputLines(result);
    assert.ok(lines.includes('servo 1 1600 -440 450 500 500 0 1'));
    assert.ok(lines.includes('servo 2 1490 -490 510 500 500 120 0'));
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
    assert.deepEqual(migrateBackupForDampedBaseMode(current), { text: current, migrated: false, rateRemoved: false, notes: [] });

    const unversioned = '# diff all\nprofile 0\nset roll_expo = 30\n';
    assert.deepEqual(migrateBackupForDampedBaseMode(unversioned), { text: unversioned, migrated: false, rateRemoved: false, notes: [] });
});

test('a removed rate_default line is stripped from any backup', () => {
    const current = oldBackup(['set rate_default = ON', 'profile 0', 'set roll_expo = 30'], { api: '22.17' });
    const result = migrateBackupForDampedBaseMode(current);

    assert.equal(result.rateRemoved, true);
    const lines = outputLines(result);
    assert.ok(!lines.some((line) => line.startsWith('set rate_default')));
    assert.ok(lines.includes('set roll_expo = 30'));
    assert.ok(result.notes.some((note) => note.includes('RATE')));
});

// A diff of a 4D model flown in rate mode: F 65 at 500/400/300 deg/s.
const BODY_4D = [
    'aux 0 0 2 900 1500 0 0',
    'aux 1 59 1 900 1250 0 0',
    'aux 4 63 0 900 2100 0 0',
    'set throttle_mode = BIDIRECTIONAL',
    'set reverse_surface_gain = 100',
    'set reverse_coupled_axes = 4',
    'profile 0',
    'set roll_f_gain = 65',
    'set pitch_f_gain = 65',
    'set yaw_f_gain = 65',
    'set p_setpoint_weight = 100,100,100',
    'rateprofile 0',
    'set roll_rc_rate = 100',
    'set pitch_rc_rate = 80',
    'set yaw_rc_rate = 60',
];

test('a 4D backup gets per-axis gyro reversal and flies DAMPED', () => {
    const result = migrateBackupForDampedBaseMode(oldBackup(BODY_4D));
    const lines = outputLines(result);

    assert.equal(result.bidirectional, true);
    assert.deepEqual(result.dropped, []);
    assert.ok(!lines.some((line) => /^aux \d+ 66 /.test(line)));
    assert.ok(lines.includes('aux 4 63 0 875 2125 0 0'));
    assert.ok(lines.includes('aux 1 59 1 900 1250 0 0'));
    assert.ok(lines.includes('set reverse_yaw_gyro = THRUST'));
    assert.ok(!lines.some((line) => /reverse_(roll|pitch)_gyro|coupled|surface_gain|p_setpoint/.test(line)));
    assert.ok(lines.includes('set throttle_mode = BIDIRECTIONAL'));
    assert.ok(lines.includes('set throw = 81,65,49'));
});

test('4D throws follow the F gain of the active profile, 30% at least', () => {
    const result = migrateBackupForDampedBaseMode(oldBackup([
        'set throttle_mode = BIDIRECTIONAL',
        'profile 0',
        'set roll_f_gain = 65',
        'profile 1',
        'set roll_f_gain = 18',
        'set pitch_f_gain = 50',
        'set yaw_f_gain = 0',
        '# restore original profile selection',
        'profile 1',
        'rateprofile 0',
        'set roll_rc_rate = 144',
        'set pitch_rc_rate = 100',
        'set yaw_rc_rate = 100',
    ]));
    const lines = outputLines(result);
    assert.ok(lines.includes('set throw = 32,63,30') || lines.includes('set throw = 32,62,30'));
    assert.ok(lines.includes('set roll_f_gain = 101'));
    assert.ok(lines.includes('set yaw_f_gain = 0'));
    assert.ok(!lines.some((line) => line.startsWith('aux ')));
});

test('the removed RATE mode is left out of any backup, Trim Capture is kept', () => {
    for (const version of ['22.17', '22.14']) {
        const text = [
            `# Wingflight / STM32F7X2 0.0.47 MSP API: ${version}`,
            'aux 0 0 0 1700 2100 0 0',
            'aux 1 66 1 1700 2100 0 0',
            'aux 2 60 2 1700 2100 0 0',
            'aux 3 6 0 900 900 0 66', // ATT HOLD linked to RATE
            'aux 4 6 3 1660 2100 0 0', // values that only look like the box IDs
            'profile 0',
            'set roll_rate_mode = OFF',
            'set trim_capture_yaw = 12',
            'set rate_default = ON',
            'set yaw_p_gain = 66',
            'save',
        ].join('\r\n');
        const result = migrateBackupForDampedBaseMode(text);
        const lines = outputLines(result);
        assert.equal(result.rateRemoved, true);
        assert.equal(result.migrated, version === '22.14');
        assert.deepEqual(lines.filter((line) => line.startsWith('aux ')), [
            'aux 0 0 0 1700 2100 0 0',
            'aux 2 60 2 1700 2100 0 0',
            'aux 4 6 3 1660 2100 0 0',
        ]);
        assert.ok(!lines.some((line) => /rate_mode|rate_default/.test(line)));
        assert.ok(lines.includes('set trim_capture_yaw = 12'));
        assert.ok(lines.includes('set yaw_p_gain = 66'));
        assert.equal(lines.at(-1), 'save');
    }
    const current = '# Wingflight MSP API: 22.17\naux 0 0 0 1700 2100 0 0\nset roll_rc_rate = 50\nsave';
    assert.equal(migrateBackupForDampedBaseMode(current).text, current);
    assert.equal(migrateBackupForDampedBaseMode(current).rateRemoved, false);
});

test('a backup with Trim Capture is kept as it is', () => {
    const text = [
        '# Wingflight MSP API: 22.17',
        'aux 0 0 0 1700 2100 0 0',
        'aux 1 60 2 1700 2100 0 0',
        'aux 2 6 3 900 2100 0 60',
        'set trim_capture_roll = -25',
        'save',
    ].join('\n');
    const result = migrateBackupForDampedBaseMode(text);
    assert.equal(result.text, text);
    assert.equal(result.migrated, false);
    assert.equal(result.rateRemoved, false);
});

test('a 4D setup keeps the update rate all its servos had', () => {
    const migrate = (...body) => outputLines(migrateBackupForDampedBaseMode(oldBackup([
        ...body, 'set throttle_mode = BIDIRECTIONAL',
    ]))).filter((line) => line.startsWith('set servo_pwm_rate'));
    const servo = (n, rate) => `servo ${n} 1500 -500 500 500 500 ${rate} 0 0`;
    const rule = (n, dst) => `mixer rule ${n} set SR ${dst} 1000 0 1000 0 0 0 0`;

    assert.deepEqual(migrate(servo(1, 333), servo(2, 333), rule(0, 'S1'), rule(1, 'S2'), rule(2, 'M1')),
        ['set servo_pwm_rate = 333']);
    // the slowest servo in the mix decides; one outside the mix doesn't
    assert.deepEqual(migrate(servo(1, 333), servo(2, 165), servo(3, 60), rule(0, 'S1'), rule(1, 'S2')),
        ['set servo_pwm_rate = 165']);
    // a mixed servo without a line has the default rate
    assert.deepEqual(migrate(servo(1, 333), rule(0, 'S1'), rule(1, 'S2')), []);
    // default mix: servos 1-4
    assert.deepEqual(migrate(servo(1, 333), servo(2, 333), servo(3, 333)), []);
    assert.deepEqual(migrate(servo(1, 333), servo(2, 333), servo(3, 333), servo(4, 333)),
        ['set servo_pwm_rate = 333']);
});

test('removed 4D settings that had an effect are reported', () => {
    const result = migrateBackupForDampedBaseMode(oldBackup([
        'set throttle_mode = BIDIRECTIONAL',
        'set reverse_surface_gain = 140',
        'set reverse_coupled_axes = 3',
        'set reverse_roll_gyro = MOTION',
        'profile 0',
        'set p_setpoint_weight = 100,80,100',
    ]));
    assert.deepEqual(result.dropped, ['reverse_surface_gain = 140', 'p_setpoint_weight = 100,80,100']);
    const lines = outputLines(result);
    // a per-axis setting in the backup wins over the coupled mask
    assert.ok(lines.includes('set reverse_roll_gyro = MOTION'));
    assert.ok(!lines.includes('set reverse_roll_gyro = THRUST'));
    assert.ok(lines.includes('set reverse_pitch_gyro = THRUST'));
});

test('an axis flown damped in a 4D setup keeps its uncapped damper, per profile', () => {
    const result = migrateBackupForDampedBaseMode(oldBackup([
        'set throttle_mode = BIDIRECTIONAL',
        'profile 0',
        'set p_setpoint_weight = 0,100,100',
        'profile 1',
        'set p_setpoint_weight = 100, 0, 0',
        'set gyro_authority = 60,70,80',
        'profile 2',
        'set p_setpoint_weight = 100,100,100',
    ]));
    assert.deepEqual(result.dropped, []);
    const lines = outputLines(result);
    const profile = (n) => {
        const from = lines.indexOf(`profile ${n}`);
        const to = lines.findIndex((line, i) => i > from && /^(profile|rateprofile|save)/.test(line));
        return lines.slice(from, to < 0 ? undefined : to);
    };
    assert.ok(!lines.some((line) => line.includes('_rate_mode')));
    // no cap by default for the damper, the backup's own caps last
    const caps = (n) => profile(n).filter((line) => line.startsWith('set gyro_authority'));
    assert.deepEqual(caps(0), ['set gyro_authority = 100,40,40']);
    assert.equal(caps(1).at(-1), 'set gyro_authority = 60,70,80');
    assert.ok(!lines.some((line) => line.includes('p_setpoint_weight')));
});

test('a damper weight between 0 and 100 is reported', () => {
    const result = migrateBackupForDampedBaseMode(oldBackup([
        'set throttle_mode = BIDIRECTIONAL',
        'profile 0',
        'set p_setpoint_weight = 0,50,100',
    ]));
    assert.deepEqual(result.dropped, ['p_setpoint_weight = 0,50,100']);
});

test('normal throttle gets the default throws', () => {
    const result = migrateBackupForDampedBaseMode(oldBackup([
        ...BODY_4D.filter((line) => !line.includes('throttle_mode')),
        'set throttle_mode = NORMAL',
    ].map((line) => line.replace('_f_gain = 65', '_f_gain = 30'))));
    const lines = outputLines(result);
    assert.equal(result.bidirectional, false);
    assert.ok(!lines.some((line) => line.startsWith('aux') && line.includes(' 66 ')));
    assert.ok(lines.includes('aux 4 63 0 900 2100 0 0'));
    assert.ok(lines.includes('set throw = 81,65,49'));
});

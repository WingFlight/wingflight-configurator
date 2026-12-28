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

test('a 4D backup gets an always-on RATE mode and per-axis gyro reversal', () => {
    const result = migrateBackupForDampedBaseMode(oldBackup(BODY_4D));
    const lines = outputLines(result);

    assert.equal(result.bidirectional, true);
    assert.equal(result.rateAdded, true);
    assert.deepEqual(result.dropped, []);
    // the first free slot, with the other modes and before the profiles
    assert.equal(lines.filter((line) => line.startsWith('aux 2 ')).length, 1);
    assert.ok(lines.includes('aux 2 66 0 875 2125 0 0'));
    assert.ok(lines.indexOf('aux 2 66 0 875 2125 0 0') < lines.indexOf('profile 0'));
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
    // no mode lines at all: RATE still comes before the profiles
    assert.ok(lines.indexOf('aux 0 66 0 875 2125 0 0') >= 0);
    assert.ok(lines.indexOf('aux 0 66 0 875 2125 0 0') < lines.indexOf('profile 0'));
});

// Rate and PID profiles as two 4D models had them on one switch. Active: rate profile 0.
function switchedProfiles(adjustments, { pid, rates, activeProfile }) {
    const axes = ['roll', 'pitch', 'yaw'];
    const result = migrateBackupForDampedBaseMode(oldBackup([
        ...adjustments,
        'set throttle_mode = BIDIRECTIONAL',
        ...pid.flatMap((gains, i) => [`profile ${i}`, ...axes.map((axis, a) => `set ${axis}_f_gain = ${gains[a]}`)]),
        '# restore original profile selection',
        `profile ${activeProfile}`,
        ...rates.flatMap((rate, i) => [`rateprofile ${i}`, ...axes.map((axis, a) => `set ${axis}_rc_rate = ${rate[a]}`)]),
        '# restore original rateprofile selection',
        'rateprofile 0',
    ]));
    const lines = outputLines(result);
    const gains = axes.map((axis) => lines.filter((l) => l.startsWith(`set ${axis}_f_gain`)).map((l) => Number(l.split('= ')[1])));
    return {
        throws: lines.filter((l) => l.startsWith('set throw =')).map((l) => l.split('= ')[1]),
        fGains: pid.map((_, i) => gains.map((axis) => axis[i])),
    };
}

test('4D profiles selected together on one switch are translated as a pair', () => {
    const setup = { pid: [[40, 50, 50], [50, 50, 50]], rates: [[100, 100, 100], [144, 144, 144]], activeProfile: 0 };
    const pidSwitch = 'adjfunc 4 2 255 1500 1500 0 970 2095 1450 1550 0 1 2';
    const rateSwitch = 'adjfunc 5 1 255 1500 1500 0 1000 2015 1450 1550 0 1 2';

    // Old MANUAL travel and F-term at full stick with the second pair: 90 % on all axes.
    assert.deepEqual(switchedProfiles([pidSwitch, rateSwitch], setup),
        { throws: ['50,63,63', '90,90,90'], fGains: [[100, 99, 99], [100, 100, 100]] });

    // Not known to be flown together: the active profile's F gain for both.
    const unpaired = { throws: ['50,63,63', '72,90,90'], fGains: [[100, 99, 99], [125, 99, 99]] };
    assert.deepEqual(switchedProfiles([rateSwitch], setup), unpaired);
    assert.deepEqual(switchedProfiles([pidSwitch.replace(' 0 970', ' 3 970'), rateSwitch], setup), unpaired);
    assert.deepEqual(switchedProfiles([pidSwitch.replace(' 255 ', ' 2 '), rateSwitch], setup), unpaired);
});

test('4D profiles are translated as before unless one switch clearly pairs them', () => {
    const pid = [[50, 50, 50], [100, 100, 100]];
    const rate = 'adjfunc 0 1 255 1500 1500 0 1000 2000 1450 1550 0 1 2';
    const pidSelector = 'adjfunc 1 2 255 1500 1500 0 1000 2000 1450 1550 0 1 2';
    const translate = (...adjustments) => switchedProfiles(adjustments, { pid, rates: [[80, 80, 80], [80, 80, 80]], activeProfile: 0 });
    const asBefore = { throws: ['50,50,50', '50,50,50'], fGains: [[100, 100, 100], [200, 200, 200]] };

    assert.deepEqual(translate(rate, pidSelector),
        { throws: ['50,50,50', '100,100,100'], fGains: [[100, 100, 100], [100, 100, 100]] });
    // rate profile 1 with PID profile 0 at 1200 and 1400 (6 positions), with 1 at 1500 (3 positions)
    assert.deepEqual(translate(rate.replace('1000 2000', '1000 1400'), pidSelector.replace('1000 2000', '1300 1700')), asBefore);
    // PID profile left alone at the high end, with rate profile 1 selected
    assert.deepEqual(translate(rate, pidSelector.replace('1000 2000', '1450 1550')), asBefore);
    // a second PID selector: conditional, on another channel, stepped
    assert.deepEqual(translate(rate, pidSelector, 'adjfunc 2 2 1 1700 2125 0 1000 2000 1450 1550 0 1 2'), asBefore);
    assert.deepEqual(translate(rate, pidSelector, 'adjfunc 2 2 255 1500 1500 4 1000 2000 1450 1550 0 1 2'), asBefore);
    assert.deepEqual(translate(rate, pidSelector, 'adjfunc 2 2 255 1500 1500 4 900 1200 1800 2100 1 1 2'), asBefore);
    // PID profile 1 at every position
    assert.deepEqual(translate(rate, pidSelector.replace('0 1 2', '0 2 2')), asBefore);
});

test('a PID profile shared by rate profiles that convert differently keeps the conversion it had', () => {
    // Rate profiles 1 and 2 with PID profile 1. Rate profile 1 alone would raise its throw to
    // the 30 % minimum and lower the F gain rate profile 2 needs.
    assert.deepEqual(switchedProfiles([
        'adjfunc 0 1 255 1500 1500 0 1000 2000 1450 1550 0 1 3',
        'adjfunc 1 2 255 1500 1500 0 875 1700 1450 1550 0 1 2',
    ], { pid: [[50, 50, 50], [50, 50, 50]], rates: [[80, 80, 80], [20, 20, 20], [80, 80, 80]], activeProfile: 0 }),
    { throws: ['50,50,50', '30,30,30', '50,50,50'], fGains: [[100, 100, 100], [100, 100, 100]] });
});

test('an axis whose F gain is adjusted in flight has one conversion for all profiles', () => {
    const switches = [
        'adjfunc 0 1 255 1500 1500 0 1000 2000 1450 1550 0 1 2',
        'adjfunc 1 2 255 1500 1500 0 1000 2000 1450 1550 0 1 2',
    ];
    const setup = { pid: [[50, 50, 50], [100, 100, 100]], rates: [[80, 80, 80], [80, 80, 80]], activeProfile: 0 };
    const adjustment = 'adjfunc 6 21 0 1700 2125 1 1000 2000 1450 1550 0 50 60';
    // Roll: the range below fits both profiles. Pitch and yaw are translated as pairs.
    assert.deepEqual(switchedProfiles([...switches, adjustment], setup),
        { throws: ['50,50,50', '50,100,100'], fGains: [[100, 100, 100], [200, 100, 100]] });
    assert.ok(outputLines(migrateBackupForDampedBaseMode(oldBackup([
        ...switches, adjustment, 'set throttle_mode = BIDIRECTIONAL', 'profile 0', 'set roll_f_gain = 50',
        'profile 1', 'set roll_f_gain = 100', '# restore original profile selection', 'profile 0',
        'rateprofile 0', 'set roll_rc_rate = 80', 'rateprofile 1', 'set roll_rc_rate = 80',
        '# restore original rateprofile selection', 'rateprofile 0',
    ]))).includes('adjfunc 6 21 0 1700 2125 1 1000 2000 1450 1550 0 100 120'));
});

test('a PID profile flown with two rate profiles keeps the feedforward of the active one', () => {
    // The low position changes the rate profile only, the middle one selects PID profile 1 again.
    assert.deepEqual(switchedProfiles([
        'adjfunc 0 1 255 1500 1500 5 875 1500 1450 1550 0 1 2',
        'adjfunc 1 2 255 1500 1500 5 1450 1550 1450 1550 0 1 2',
    ], { pid: [[50, 60, 160], [50, 85, 80]], rates: [[80, 80, 60], [84, 120, 120]], activeProfile: 1 }),
    { throws: ['50,85,60', '53,100,100'], fGains: [[100, 71, 200], [100, 100, 100]] });
});

test('a 4D dump reuses an empty mode slot, and an assigned RATE is kept', () => {
    const dump = migrateBackupForDampedBaseMode(oldBackup([
        'aux 0 0 0 1700 2100 0 0',
        'aux 1 0 0 900 900 0 0',
        'aux 2 0 0 900 900 0 0',
        'set throttle_mode = BIDIRECTIONAL',
    ], { title: '# dump all' }));
    const aux = outputLines(dump).filter((line) => line.startsWith('aux '));
    assert.deepEqual(aux, [
        'aux 0 0 0 1700 2100 0 0',
        'aux 1 66 0 875 2125 0 0',
        'aux 2 0 0 900 900 0 0',
    ]);

    const assigned = migrateBackupForDampedBaseMode(oldBackup([
        'aux 0 66 3 1700 2100 0 0',
        'set throttle_mode = BIDIRECTIONAL',
    ]));
    assert.equal(assigned.rateAdded, false);
    assert.equal(outputLines(assigned).filter((line) => line.startsWith('aux ')).length, 1);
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

test('an axis flown damped in a 4D setup stays DAMPED in RATE, per profile', () => {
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
    assert.equal(result.rateAdded, true);
    const lines = outputLines(result);
    const profile = (n) => {
        const from = lines.indexOf(`profile ${n}`);
        const to = lines.findIndex((line, i) => i > from && /^(profile|rateprofile|save)/.test(line));
        return lines.slice(from, to < 0 ? undefined : to);
    };
    const modes = (n) => profile(n).filter((line) => line.includes('_rate_mode'));
    assert.deepEqual(modes(0), ['set roll_rate_mode = OFF']);
    assert.deepEqual(modes(1), ['set pitch_rate_mode = OFF', 'set yaw_rate_mode = OFF']);
    assert.deepEqual(modes(2), []);
    // no cap by default for the damper, the backup's own caps last
    const caps = (n) => profile(n).filter((line) => line.startsWith('set gyro_authority'));
    assert.deepEqual(caps(0), ['set gyro_authority = 100,40,40']);
    assert.equal(caps(1).at(-1), 'set gyro_authority = 60,70,80');
    assert.ok(!lines.some((line) => line.includes('p_setpoint_weight')));
});

test('a damper weight between 0 and 100 is reported, the axis flies RATE', () => {
    const result = migrateBackupForDampedBaseMode(oldBackup([
        'set throttle_mode = BIDIRECTIONAL',
        'profile 0',
        'set p_setpoint_weight = 0,50,100',
    ]));
    assert.deepEqual(result.dropped, ['p_setpoint_weight = 0,50,100']);
    assert.deepEqual(outputLines(result).filter((line) => line.includes('_rate_mode')),
        ['set roll_rate_mode = OFF']);
});

test('normal throttle gets no RATE mode and the default throws', () => {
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

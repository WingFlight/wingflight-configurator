// MSP2_WING_BASE_MODE_CONFIG (0x5F3E) / MSP2_WING_SET_BASE_MODE_CONFIG
// (0x5F3F): the throws of the current rate profile and the per-axis damping
// of the current PID profile. The read reply is payload version 4 plus the
// settings of the current profiles and read-only status; the write is the
// settings alone, 9 bytes, in the same order without the version byte or
// status. Firmware built before payload version 4 replies version 3, which
// still carries the removed rate_default byte; it is read for compatibility
// and written back as 0 so saving migrates the board to DAMPED. The throws
// share the axis expo from MSP_RC_TUNING.
//
// Payload version 5 appends the DAMPED lock of the current PID profile
// (flight/damped_lock.c) after the status byte: strength, leak time, deadband
// and relax time, one byte each. The write then takes 13 bytes with the lock
// in the same order. It is only sent to firmware that replied version 5, so
// older firmware still gets the 9 bytes it accepts.
//
// Newer firmware appends the per-axis rate mode (bit 0 roll, 1 pitch, 2 yaw:
// the RATE switch applies to the axis, else it stays DAMPED) to the version 5
// reply after the lock, and takes it as a 14th byte of the write.
//
// Firmware newer still appends damped_stick_rate (U16 x3, deg/s: how fast the
// aircraft turns at full stick in DAMPED, 0 = off) after the rate mode, and
// takes it at the end of the write, 20 bytes in all.

export const STICK_THROW_MIN = 10;
export const STICK_THROW_MAX = 100;
export const GYRO_AUTHORITY_MIN = 5;
export const DAMPED_LOCK_MAX = 100;
export const DAMPED_LOCK_LEAK_TIME_MIN = 5;
export const DAMPED_LOCK_RELAX_TIME_MIN = 1;
export const DAMPED_STICK_RATE_MAX = 2000;

export const BASE_MODE_DEFAULTS = {
    stick_throw: [41, 33, 30],
    gyro_authority: [40, 40, 40],
    iterm_stick_limit: [0, 0, 0],
    // DAMPED lock: strength (percent, 0 = off), leak time (0.1 s), deadband
    // (percent of stick) and relax time (10 ms), as pg/pid.c resets them
    damped_lock: 0,
    damped_lock_leak_time: 30,
    damped_lock_deadband: 5,
    damped_lock_relax_time: 20,
    rate_mode: [true, true, true],
    damped_stick_rate: [0, 0, 0],
};

export function createBaseModeConfig() {
    return {
        ...BASE_MODE_DEFAULTS,
        stick_throw: [...BASE_MODE_DEFAULTS.stick_throw],
        gyro_authority: [...BASE_MODE_DEFAULTS.gyro_authority],
        iterm_stick_limit: [...BASE_MODE_DEFAULTS.iterm_stick_limit],
        rate_mode: [...BASE_MODE_DEFAULTS.rate_mode],
        damped_stick_rate: [...BASE_MODE_DEFAULTS.damped_stick_rate],
        // The firmware has damped_stick_rate
        hasStickRate: false,
        // The firmware has rate_mode; without it every axis follows the switch
        hasRateMode: false,
        // false until firmware that has MSP2_WING_BASE_MODE_CONFIG replies
        hasBaseMode: false,
        // false until firmware that replies payload version 5 does
        hasDampedLock: false,
        // Read-only status from the last reply
        rate_flown: false,
        rate_selected: false,
        // Payload version of the last reply (3 = legacy with rate_default)
        payloadVersion: 4,
    };
}

export function readBaseModeConfig(data, config) {
    config.hasBaseMode = false;
    config.hasDampedLock = false;
    config.hasRateMode = false;
    config.hasStickRate = false;
    config.payloadVersion = 4;
    const version = data.readU8();
    if (version === 3) {
        if (data.remaining() < 11) {
            return;
        }
        data.readU8(); // legacy rate_default: ignored, saving writes DAMPED
    } else if (version === 4) {
        if (data.remaining() < 10) {
            return;
        }
    } else if (version === 5) {
        if (data.remaining() < 14) {
            return;
        }
    } else {
        return;
    }

    for (let i = 0; i < 3; i++) config.stick_throw[i] = data.readU8();
    for (let i = 0; i < 3; i++) config.gyro_authority[i] = data.readU8();
    for (let i = 0; i < 3; i++) config.iterm_stick_limit[i] = data.readU8();

    const status = data.readU8();
    config.rate_flown = Boolean(status & 1);
    config.rate_selected = Boolean(status & 2);
    if (version >= 5) {
        config.damped_lock = data.readU8();
        config.damped_lock_leak_time = data.readU8();
        config.damped_lock_deadband = data.readU8();
        config.damped_lock_relax_time = data.readU8();
        config.hasDampedLock = true;
    }
    config.payloadVersion = version;
    config.hasRateMode = version === 5 && data.remaining() >= 1;
    const rateMode = config.hasRateMode ? data.readU8() : 7;
    config.rate_mode = [0, 1, 2].map((i) => Boolean(rateMode & (1 << i)));
    config.hasStickRate = config.hasRateMode && data.remaining() >= 6;
    config.damped_stick_rate = [0, 1, 2].map(() => (config.hasStickRate ? data.readU16() : 0));
    config.hasBaseMode = true;
}

export function writeBaseModeConfig(buffer, config) {
    if (config.payloadVersion === 3) {
        buffer.push8(0); // legacy rate_default: force DAMPED
    }
    for (let i = 0; i < 3; i++) buffer.push8(config.stick_throw[i]);
    for (let i = 0; i < 3; i++) buffer.push8(config.gyro_authority[i]);
    for (let i = 0; i < 3; i++) buffer.push8(config.iterm_stick_limit[i]);
    if (config.payloadVersion >= 5 && config.hasDampedLock) {
        buffer.push8(config.damped_lock)
            .push8(config.damped_lock_leak_time)
            .push8(config.damped_lock_deadband)
            .push8(config.damped_lock_relax_time);
        if (config.hasRateMode) {
            buffer.push8(config.rate_mode.reduce((mask, on, i) => mask | (on ? 1 << i : 0), 0));
            if (config.hasStickRate) {
                for (let i = 0; i < 3; i++) buffer.push16(config.damped_stick_rate[i]);
            }
        }
    }
}

// True when RATE can be flown: the firmware offers the RATE mode (`boxNames` are the
// names it reports), or is older than the base modes and always flies it.
export function rateModeOffered(config, boxNames) {
    return !config.hasBaseMode || Boolean(boxNames?.includes('RATE'));
}

// The firmware refuses MSP2_WING_SET_BASE_MODE_CONFIG while armed (and for a
// wrong payload length) with an MSP error reply, which the transport reports
// as unsupported; virtual mode resolves with no reply at all.
export function baseModeWriteRefused(response) {
    return Boolean(response && (response.unsupported || response.crcError));
}

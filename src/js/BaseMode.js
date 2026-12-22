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
// Newer firmware appends the per-axis rate mode (bit 0 roll, 1 pitch, 2 yaw:
// the RATE switch applies to the axis, else it stays DAMPED) to the version 4
// reply after the status, and takes it as a 10th byte of the write.

export const STICK_THROW_MIN = 10;
export const STICK_THROW_MAX = 100;
export const GYRO_AUTHORITY_MIN = 5;

export const BASE_MODE_DEFAULTS = {
    stick_throw: [41, 33, 30],
    gyro_authority: [40, 40, 40],
    iterm_stick_limit: [0, 0, 0],
    rate_mode: [true, true, true],
};

export function createBaseModeConfig() {
    return {
        ...BASE_MODE_DEFAULTS,
        stick_throw: [...BASE_MODE_DEFAULTS.stick_throw],
        gyro_authority: [...BASE_MODE_DEFAULTS.gyro_authority],
        iterm_stick_limit: [...BASE_MODE_DEFAULTS.iterm_stick_limit],
        rate_mode: [...BASE_MODE_DEFAULTS.rate_mode],
        // The firmware has rate_mode; without it every axis follows the switch
        hasRateMode: false,
        // false until firmware that has MSP2_WING_BASE_MODE_CONFIG replies
        hasBaseMode: false,
        // Read-only status from the last reply
        rate_flown: false,
        rate_selected: false,
        // Payload version of the last reply (3 = legacy with rate_default)
        payloadVersion: 4,
    };
}

export function readBaseModeConfig(data, config) {
    config.hasBaseMode = false;
    config.hasRateMode = false;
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
    } else {
        return;
    }

    for (let i = 0; i < 3; i++) config.stick_throw[i] = data.readU8();
    for (let i = 0; i < 3; i++) config.gyro_authority[i] = data.readU8();
    for (let i = 0; i < 3; i++) config.iterm_stick_limit[i] = data.readU8();

    const status = data.readU8();
    config.rate_flown = Boolean(status & 1);
    config.rate_selected = Boolean(status & 2);
    config.payloadVersion = version;
    config.hasRateMode = version === 4 && data.remaining() >= 1;
    const rateMode = config.hasRateMode ? data.readU8() : 7;
    config.rate_mode = [0, 1, 2].map((i) => Boolean(rateMode & (1 << i)));
    config.hasBaseMode = true;
}

export function writeBaseModeConfig(buffer, config) {
    if (config.payloadVersion === 3) {
        buffer.push8(0); // legacy rate_default: force DAMPED
    }
    for (let i = 0; i < 3; i++) buffer.push8(config.stick_throw[i]);
    for (let i = 0; i < 3; i++) buffer.push8(config.gyro_authority[i]);
    for (let i = 0; i < 3; i++) buffer.push8(config.iterm_stick_limit[i]);
    if (config.hasRateMode) {
        buffer.push8(config.rate_mode.reduce((mask, on, i) => mask | (on ? 1 << i : 0), 0));
    }
}

// The firmware refuses MSP2_WING_SET_BASE_MODE_CONFIG while armed (and for a
// wrong payload length) with an MSP error reply, which the transport reports
// as unsupported; virtual mode resolves with no reply at all.
export function baseModeWriteRefused(response) {
    return Boolean(response && (response.unsupported || response.crcError));
}

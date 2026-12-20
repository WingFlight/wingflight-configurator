// MSP2_WING_BASE_MODE_CONFIG (0x5F3E) / MSP2_WING_SET_BASE_MODE_CONFIG
// (0x5F3F): the base mode (DAMPED or RATE), the flap interlock, the throws of
// the current rate profile and the per-axis damping of the current PID
// profile. The read reply is payload version 1 plus the settings of the
// current profiles and read-only status; the write is the settings alone, 16
// bytes, in the same order without the version byte or status.

export const FLAP_CHANNEL_AUTO = 0;
export const FLAP_CHANNEL_NONE = 255;

export const STICK_THROW_MIN = 10;
export const STICK_THROW_MAX = 100;
export const THROW_EXPO_MAX = 100;
export const GYRO_AUTHORITY_MIN = 5;
export const FLAP_THRESHOLD_MIN = 1;
export const FLAP_THRESHOLD_MAX = 100;

export const BASE_MODE_DEFAULTS = {
    rate_default: 0,
    flap_channel: FLAP_CHANNEL_AUTO,
    flap_retracted: -100,
    flap_threshold: 10,
    stick_throw: [41, 33, 30],
    throw_expo: [30, 30, 30],
    gyro_authority: [40, 40, 40],
    iterm_stick_limit: [0, 0, 0],
};

export function createBaseModeConfig() {
    return {
        ...BASE_MODE_DEFAULTS,
        stick_throw: [...BASE_MODE_DEFAULTS.stick_throw],
        throw_expo: [...BASE_MODE_DEFAULTS.throw_expo],
        gyro_authority: [...BASE_MODE_DEFAULTS.gyro_authority],
        iterm_stick_limit: [...BASE_MODE_DEFAULTS.iterm_stick_limit],
        // false until firmware that has MSP2_WING_BASE_MODE_CONFIG replies
        hasBaseMode: false,
        // Read-only status from the last reply
        rate_flown: false,
        rate_selected: false,
        rate_blocked: false,
        flaps_deployed: false,
        flap_channel_known: false,
        flap_position: 0,
    };
}

export function readBaseModeConfig(data, config) {
    config.hasBaseMode = false;
    const version = data.readU8();
    if (version !== 1 || data.remaining() < 18) {
        return;
    }

    config.rate_default = data.readU8() ? 1 : 0;
    config.flap_channel = data.readU8();
    config.flap_retracted = data.read8();
    config.flap_threshold = data.readU8();
    for (let i = 0; i < 3; i++) config.stick_throw[i] = data.readU8();
    for (let i = 0; i < 3; i++) config.throw_expo[i] = data.readU8();
    for (let i = 0; i < 3; i++) config.gyro_authority[i] = data.readU8();
    for (let i = 0; i < 3; i++) config.iterm_stick_limit[i] = data.readU8();

    const status = data.readU8();
    config.rate_flown = Boolean(status & 1);
    config.rate_selected = Boolean(status & 2);
    config.rate_blocked = Boolean(status & 4);
    config.flaps_deployed = Boolean(status & 8);
    config.flap_channel_known = Boolean(status & 16);
    config.flap_position = data.read8();
    config.hasBaseMode = true;
}

export function writeBaseModeConfig(buffer, config) {
    buffer
        .push8(config.rate_default ? 1 : 0)
        .push8(config.flap_channel)
        .push8(config.flap_retracted)
        .push8(config.flap_threshold);
    for (let i = 0; i < 3; i++) buffer.push8(config.stick_throw[i]);
    for (let i = 0; i < 3; i++) buffer.push8(config.throw_expo[i]);
    for (let i = 0; i < 3; i++) buffer.push8(config.gyro_authority[i]);
    for (let i = 0; i < 3; i++) buffer.push8(config.iterm_stick_limit[i]);
}

// The firmware refuses MSP2_WING_SET_BASE_MODE_CONFIG while armed (and for a
// wrong payload length) with an MSP error reply, which the transport reports
// as unsupported; virtual mode resolves with no reply at all.
export function baseModeWriteRefused(response) {
    return Boolean(response && (response.unsupported || response.crcError));
}

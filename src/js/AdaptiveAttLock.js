// MSP_PID_PROFILE's Adaptive Attitude Lock (AAL) tail: the stick
// moves a reference attitude and a bounded spring pulls the aircraft back to it.
// It follows the prop-hang relax tail, so it is only written when that was read
// too. The firmware only reads it when all 11 bytes are present.
export const AAL_TAIL_BYTES = 11;

export function readAdaptiveAttLock(data, profile) {
    profile.hasAal = profile.hasPropHang && data.remaining() >= AAL_TAIL_BYTES;
    if (!profile.hasAal) return;
    profile.aalGainRoll = data.readU8();
    profile.aalGainPitch = data.readU8();
    profile.aalGainYaw = data.readU8();
    profile.aalDeadband = data.readU8();
    profile.aalAuthorityMin = data.readU8();
    profile.aalMaxError = data.readU8();
    profile.aalRelaxTime = data.readU8();
    profile.aalCaptureTime = data.readU16();
    profile.aalMaxRate = data.readU16();
}

export function writeAdaptiveAttLock(buffer, profile) {
    if (!profile.hasPropHang || !profile.hasAal) return;
    buffer.push8(profile.aalGainRoll)
        .push8(profile.aalGainPitch)
        .push8(profile.aalGainYaw)
        .push8(profile.aalDeadband)
        .push8(profile.aalAuthorityMin)
        .push8(profile.aalMaxError)
        .push8(profile.aalRelaxTime)
        .push16(profile.aalCaptureTime)
        .push16(profile.aalMaxRate);
}

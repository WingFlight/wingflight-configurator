// Radio changes needed when a backup from before MSP API 22.17 is restored.
//
// Old firmware always flew RATE and kept its own servo trims, so radios were
// set up with the trims taken off the main aileron/elevator/rudder mixes and
// sent to the flight controller on separate mixer lines (driving the Servo
// Trim adjustments). That firmware trim is gone: in DAMPED and MANUAL the
// radio's own trims on the main mix move the surfaces, and RATE uses TRIM
// CAPTURE. A radio left with the old set-up has trims that do nothing (or
// drive an unused channel), so the restore must tell the user to change it.
//
// Shared by the flasher's restore step (RadioTrimChecklist.svelte) and the
// CLI tab's backup preview (radioTrimChecklistHtml).

export const RADIO_TRIM_STEPS = [
    "radioTrimUpgradeStep1",
    "radioTrimUpgradeStep2",
    "radioTrimUpgradeStep3",
    "radioTrimUpgradeStep4",
];

export function radioTrimChecklistHtml(t) {
    const steps = RADIO_TRIM_STEPS.map((key) => `<li>${t(key)}</li>`).join("");
    return (
        `<div class="radio-trim-checklist">` +
        `<p class="radio-trim-title">${t("radioTrimUpgradeTitle")}</p>` +
        `<p>${t("radioTrimUpgradeIntro")}</p>` +
        `<ol>${steps}</ol>` +
        `</div>`
    );
}

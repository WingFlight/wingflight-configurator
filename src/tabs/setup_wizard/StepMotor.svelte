<script>
  import { getContext, onDestroy } from "svelte";

  import { FC } from "@/js/fc.svelte.js";
  import { i18n } from "@/js/i18n.js";
  import { MSPCodes } from "@/js/msp/MSPCodes.js";

  import motorState from "@/tabs/motors/state.svelte.js";
  import {
    THROTTLE_MODE_NORMAL,
    THROTTLE_MODE_BIDIRECTIONAL,
    motorMaskForThrottleMode,
    escNeutralPulse,
    escNeutralAuto,
    ESC_NEUTRAL_AUTO,
    ESC_NEUTRAL_MIN,
    ESC_NEUTRAL_MAX,
  } from "@/js/ReverseFlight.js";

  import MotorArt from "./MotorArt.svelte";

  const wiz = getContext("setupWizard");

  // The usual protocols as tiles; anything else (no motor, OneShot, ...) from
  // the Other list. DShot600 is in the list: it is fussy about long, noisy
  // ESC leads. Telemetry, PWM rate and throttle endpoints stay on the Motors
  // tab.
  const CHOICES = [
    { key: "pwm", protocol: "PWM" },
    { key: "dshot150", protocol: "DSHOT150" },
    { key: "dshot300", protocol: "DSHOT300" },
  ];

  // Spin test throttle choices (percent), all low: this is a direction and
  // response check with the propeller off.
  const TEST_THROTTLES = [5, 10, 20];
  const KEEPALIVE_MS = 250;

  function indexOf(protocol) {
    return motorState.throttleProtocols.indexOf(protocol);
  }

  let current = $derived(
    motorState.throttleProtocols[FC.MOTOR_CONFIG.motor_pwm_protocol],
  );
  let currentChoice = $derived(
    CHOICES.find((c) => c.protocol === current)?.key ?? null,
  );
  let protocols = $derived(
    motorState.throttleProtocols
      .map((name, index) => ({ name, index }))
      .filter((p) => p.name),
  );
  let changed = $state(false);

  let propOff = $state(false);
  let testThrottle = $state(10);
  let spinning = $state(false);
  let keepalive;

  let motorCount = $derived(FC.CONFIG.motorCount ?? 0);

  //// Bidirectional (4D) throttle: zero thrust at mid stick, the motor spins
  //// both ways. Null on firmware without it, which hides the choice.
  const THROTTLE_CHOICES = [
    { key: "normal", mode: THROTTLE_MODE_NORMAL },
    { key: "bidirectional", mode: THROTTLE_MODE_BIDIRECTIONAL },
  ];
  let reverseFlight = $derived(FC.REVERSE_FLIGHT_CONFIG);
  let bidirectional = $derived(
    reverseFlight?.throttle_mode === THROTTLE_MODE_BIDIRECTIONAL,
  );
  // What the motor driver runs now: motor modes apply at boot, so a reverse
  // spin test only makes sense once a bidirectional setup has been saved and
  // the board restarted.
  const runningBidirectional =
    FC.REVERSE_FLIGHT_CONFIG?.throttle_mode === THROTTLE_MODE_BIDIRECTIONAL &&
    (FC.REVERSE_FLIGHT_CONFIG?.motor_bidir_mask & 1) === 1;
  let throttleChanged = $state(false);
  let testReverse = $state(false);

  // Live throttle stick position for the 4D mid-stick check: arming needs the
  // stick inside the deadband around the neutral point.
  let statusTimer;
  let statusStopped = false;
  async function pollStatus() {
    if (statusStopped) return;
    if (bidirectional) {
      await MSP.promise(MSPCodes.MSP2_WING_REVERSE_FLIGHT_STATUS);
    }
    if (!statusStopped) statusTimer = setTimeout(pollStatus, 150);
  }
  if (FC.REVERSE_FLIGHT_CONFIG) pollStatus();

  let stick = $derived.by(() => {
    const status = FC.REVERSE_FLIGHT_STATUS;
    if (!bidirectional || !status || !status.throttleChannel) return null;
    const offset = status.throttleChannel - reverseFlight.throttle_neutral;
    return {
      channel: status.throttleChannel,
      offset,
      inDeadband: Math.abs(offset) <= reverseFlight.throttle_deadband,
    };
  });

  function setThrottleMode(mode) {
    if (!reverseFlight || reverseFlight.throttle_mode === mode) return;
    reverseFlight.throttle_mode = mode;
    // Bidirectional throttle needs every motor bidirectional (the FC refuses
    // to arm otherwise), so they go together.
    reverseFlight.motor_bidir_mask = motorMaskForThrottleMode(
      mode,
      reverseFlight.motor_count || motorCount,
    );
    throttleChanged = true;
    wiz.markChanged();
  }

  //// ESC neutral (esc_neutral): the pulse for zero thrust, which the FC also
  //// sends while disarmed. A 3D ESC initialises only if it sees its own
  //// neutral at power-up, so this is the arming point. Analog protocols only:
  //// DShot carries zero thrust as a command, not a pulse width.
  const NEUTRAL_PROTOCOLS = [
    "PWM",
    "ONESHOT125",
    "ONESHOT42",
    "MULTISHOT",
    "CASTLE",
  ];
  const NEUTRAL_STEP_US = 1;
  const NEUTRAL_SEND_DELAY_MS = 100;

  let showNeutral = $derived(
    bidirectional &&
      reverseFlight?.has_esc_neutral &&
      NEUTRAL_PROTOCOLS.includes(current),
  );
  let neutralIsAuto = $derived(reverseFlight?.esc_neutral === ESC_NEUTRAL_AUTO);
  let neutralPulse = $derived(escNeutralPulse(FC.MOTOR_CONFIG, reverseFlight));
  let neutralChanged = $state(false);
  // Sends each change straight away, so the ESC sees it while disarmed. Only
  // while the motor driver already runs bidirectional and nothing on this
  // step waits for a reboot: before that the motor isn't sent a neutral.
  let neutralLive = $state(false);
  let neutralLiveAvailable = $derived(
    runningBidirectional && !changed && !throttleChanged,
  );
  let neutralTimer;

  function sendReverseFlightConfig() {
    return MSP.promise(
      MSPCodes.MSP2_WING_SET_REVERSE_FLIGHT_CONFIG,
      mspHelper.crunch(MSPCodes.MSP2_WING_SET_REVERSE_FLIGHT_CONFIG),
    );
  }

  function sendNeutralSoon() {
    if (!neutralLive || !neutralLiveAvailable || wiz.armed) return;
    clearTimeout(neutralTimer);
    neutralTimer = setTimeout(sendReverseFlightConfig, NEUTRAL_SEND_DELAY_MS);
  }

  function setNeutral(value) {
    if (!reverseFlight) return;
    reverseFlight.esc_neutral =
      value === ESC_NEUTRAL_AUTO
        ? ESC_NEUTRAL_AUTO
        : Math.min(
            ESC_NEUTRAL_MAX,
            Math.max(ESC_NEUTRAL_MIN, Math.round(value)),
          );
    neutralChanged = true;
    wiz.markChanged();
    sendNeutralSoon();
  }

  function setNeutralLive(on) {
    neutralLive = on;
    if (on && neutralChanged) sendNeutralSoon();
  }

  function choose(choice) {
    setProtocol(indexOf(choice.protocol));
  }

  function setProtocol(index) {
    if (index < 0 || index === FC.MOTOR_CONFIG.motor_pwm_protocol) return;
    FC.MOTOR_CONFIG.motor_pwm_protocol = index;
    // DShot150 has no bidirectional RPM telemetry, and an ESC that doesn't
    // answer bidirectional requests may not arm, so turn it off. It goes out
    // with MSP_SET_MOTOR_CONFIG on commit.
    if (motorState.isDshot && !motorState.bidirCapable) {
      FC.MOTOR_CONFIG.use_dshot_telemetry = false;
    }
    changed = true;
    wiz.markChanged();
  }

  wiz.setCommit(async () => {
    if (changed) {
      await MSP.promise(
        MSPCodes.MSP_SET_MOTOR_CONFIG,
        mspHelper.crunch(MSPCodes.MSP_SET_MOTOR_CONFIG),
      );
    }
    if ((throttleChanged || neutralChanged) && FC.REVERSE_FLIGHT_CONFIG) {
      clearTimeout(neutralTimer);
      await sendReverseFlightConfig();
    }
  });

  // The FC drops a motor override 1 s after the last one it received
  // (MOTOR_OVERRIDE_TIMEOUT in flight/motors.h) and ignores it while armed,
  // so the motor runs only while the button is held and the link is up.
  function setAll(value) {
    for (let i = 0; i < motorCount; i++) {
      FC.MOTOR_OVERRIDE[i] = value;
      mspHelper.sendMotorOverride(i);
    }
  }

  function startSpin() {
    if (!propOff || spinning || wiz.armed) return;
    spinning = true;
    // Negative is reverse on a bidirectional motor (flight/motors.c).
    const value = testThrottle * 10 * (testReverse ? -1 : 1);
    setAll(value);
    keepalive = setInterval(() => setAll(value), KEEPALIVE_MS);
  }

  function stopSpin() {
    if (!spinning) return;
    spinning = false;
    clearInterval(keepalive);
    setAll(0);
  }

  onDestroy(() => {
    stopSpin();
    statusStopped = true;
    clearTimeout(statusTimer);
    // A change still waiting is sent, so the FC holds what the step showed
    // (Save writes it, Revert sends the snapshot back).
    if (neutralTimer && neutralLive && neutralLiveAvailable) {
      clearTimeout(neutralTimer);
      sendReverseFlightConfig();
    }
  });
</script>

<div class="intro">
  <MotorArt />
  <p>{$i18n.t("setupWizardMotorIntro")}</p>
</div>

<fieldset class="choices">
  <legend>{$i18n.t("setupWizardMotorProtocolTitle")}</legend>
  {#each CHOICES as choice (choice.key)}
    <label class={["choice", currentChoice === choice.key && "selected"]}>
      <input
        type="radio"
        name="motor-protocol"
        value={choice.key}
        checked={currentChoice === choice.key}
        onchange={() => choose(choice)}
      />
      <span class="choice-name">
        {$i18n.t(`setupWizardMotor_${choice.key}`)}
        {#if currentChoice === choice.key}
          <i class="fas fa-check-circle" aria-hidden="true"></i>
        {/if}
      </span>
      <span class="muted">{$i18n.t(`setupWizardMotorHelp_${choice.key}`)}</span>
    </label>
  {/each}
</fieldset>
<div class="actions">
  <span class="muted">{$i18n.t("setupWizardMotorOther")}</span>
  <select
    value={FC.MOTOR_CONFIG.motor_pwm_protocol}
    onchange={(e) => setProtocol(Number(e.target.value))}
  >
    {#each protocols as p (p.index)}
      <option value={p.index}>{p.name}</option>
    {/each}
  </select>
</div>
{#if current === "DISABLED"}
  <p class="muted">{$i18n.t("setupWizardMotorHelp_none")}</p>
{:else if motorState.isDshot && !motorState.bidirCapable}
  <p class="muted">{$i18n.t("setupWizardMotorDshot150NoRpm")}</p>
{/if}

{#if reverseFlight}
  <fieldset class="choices">
    <legend>{$i18n.t("setupWizardMotorThrottleTitle")}</legend>
    {#each THROTTLE_CHOICES as choice (choice.key)}
      {@const selected = reverseFlight.throttle_mode === choice.mode}
      <label class={["choice", selected && "selected"]}>
        <input
          type="radio"
          name="throttle-mode"
          value={choice.mode}
          checked={selected}
          onchange={() => setThrottleMode(choice.mode)}
        />
        <span class="choice-name">
          {$i18n.t(`setupWizardMotorThrottle_${choice.key}`)}
          {#if selected}
            <i class="fas fa-check-circle" aria-hidden="true"></i>
          {/if}
        </span>
        <span class="muted"
          >{$i18n.t(`setupWizardMotorThrottleHelp_${choice.key}`)}</span
        >
      </label>
    {/each}
  </fieldset>
  {#if bidirectional}
    <p class="muted">
      {#if motorState.isDshot}
        {$i18n.t("setupWizardMotorBidirectionalDshot")}
      {:else}
        {$i18n.t("setupWizardMotorBidirectionalPwm", {
          1: neutralPulse,
        })}
      {/if}
    </p>
    {#if showNeutral}
      <section class="neutral">
        <strong>{$i18n.t("setupWizardMotorNeutralTitle")}</strong>
        <p class="muted">{$i18n.t("setupWizardMotorNeutralHelp")}</p>
        <div class="neutral-row">
          <button
            class="btn"
            aria-label="−{NEUTRAL_STEP_US} µs"
            disabled={wiz.armed}
            onclick={() => setNeutral(neutralPulse - NEUTRAL_STEP_US)}>−</button
          >
          <input
            type="range"
            aria-label={$i18n.t("setupWizardMotorNeutralTitle")}
            min={ESC_NEUTRAL_MIN}
            max={ESC_NEUTRAL_MAX}
            step={NEUTRAL_STEP_US}
            value={neutralPulse}
            disabled={wiz.armed}
            oninput={(e) => setNeutral(Number(e.target.value))}
          />
          <button
            class="btn"
            aria-label="+{NEUTRAL_STEP_US} µs"
            disabled={wiz.armed}
            onclick={() => setNeutral(neutralPulse + NEUTRAL_STEP_US)}>+</button
          >
          <span class="neutral-value">{neutralPulse} µs</span>
          <button
            class={["btn", neutralIsAuto && "primary"]}
            disabled={wiz.armed}
            onclick={() => setNeutral(ESC_NEUTRAL_AUTO)}
          >
            {$i18n.t("setupWizardMotorNeutralAuto", {
              1: escNeutralAuto(FC.MOTOR_CONFIG),
            })}
          </button>
        </div>
        {#if neutralLiveAvailable}
          <label class="prop">
            <input
              type="checkbox"
              checked={neutralLive}
              onchange={(e) => setNeutralLive(e.target.checked)}
            />
            {$i18n.t("setupWizardMotorNeutralLive")}
          </label>
          <p class="muted">{$i18n.t("setupWizardMotorNeutralLiveHelp")}</p>
        {:else}
          <p class="muted">{$i18n.t("setupWizardMotorNeutralAfterReboot")}</p>
        {/if}
      </section>
    {/if}
    {#if stick}
      <div class={["midstick", stick.inDeadband ? "ok" : "off"]}>
        <i
          class={[
            "fas",
            stick.inDeadband ? "fa-check-circle" : "fa-exclamation-triangle",
          ]}
          aria-hidden="true"
        ></i>
        <span>
          {$i18n.t("setupWizardMotorMidStick", {
            1: stick.channel,
            2: (stick.offset >= 0 ? "+" : "") + stick.offset,
          })}
          {stick.inDeadband
            ? $i18n.t("setupWizardMotorMidStickOk")
            : $i18n.t("setupWizardMotorMidStickOff", {
                1: reverseFlight.throttle_deadband,
              })}
        </span>
      </div>
    {/if}
  {/if}
{/if}

{#if changed || throttleChanged}
  <div class="actions">
    <span>{$i18n.t("setupWizardRebootNeeded")}</span>
    <button class="btn primary" onclick={wiz.saveAndReboot}>
      {$i18n.t("buttonSaveReboot")}
    </button>
  </div>
{:else if current !== "DISABLED" && motorCount > 0}
  <section class={["test", propOff && "confirmed"]}>
    <strong>{$i18n.t("setupWizardMotorTestTitle")}</strong>
    <div class="test-body">
      <div class="art">
        <MotorArt propOff {spinning} />
      </div>
      <!-- In order: prop off, pick a throttle, hold to spin. -->
      <ol class="steps">
        <li>
          <label class="prop">
            <input type="checkbox" bind:checked={propOff} />
            {$i18n.t("setupWizardMotorPropOff")}
          </label>
        </li>
        <li>
          <span class="step-label"
            >{$i18n.t("setupWizardMotorTestThrottle")}</span
          >
          <span class="segments">
            {#each TEST_THROTTLES as t (t)}
              <label class={["segment", testThrottle === t && "selected"]}>
                <input
                  type="radio"
                  name="test-throttle"
                  value={t}
                  bind:group={testThrottle}
                  disabled={!propOff || spinning}
                />
                {t}%
              </label>
            {/each}
          </span>
        </li>
        {#if runningBidirectional}
          <li>
            <span class="step-label"
              >{$i18n.t("setupWizardMotorTestDirection")}</span
            >
            <span class="segments">
              <label class={["segment", !testReverse && "selected"]}>
                <input
                  type="radio"
                  name="test-direction"
                  value={false}
                  bind:group={testReverse}
                  disabled={!propOff || spinning}
                />
                {$i18n.t("setupWizardMotorTestForward")}
              </label>
              <label class={["segment", testReverse && "selected"]}>
                <input
                  type="radio"
                  name="test-direction"
                  value={true}
                  bind:group={testReverse}
                  disabled={!propOff || spinning}
                />
                {$i18n.t("setupWizardMotorTestReverse")}
              </label>
            </span>
          </li>
        {/if}
        <li>
          <button
            class={["btn", "spin", spinning && "primary"]}
            disabled={!propOff || wiz.armed}
            onpointerdown={startSpin}
            onpointerup={stopSpin}
            onpointerleave={stopSpin}
            onpointercancel={stopSpin}
            onkeydown={(e) =>
              (e.key === " " || e.key === "Enter") && startSpin()}
            onkeyup={stopSpin}
            onblur={stopSpin}
          >
            {spinning
              ? $i18n.t("setupWizardMotorSpinning")
              : $i18n.t("setupWizardMotorHoldToSpin")}
          </button>
        </li>
      </ol>
    </div>
    <p class="muted">
      {runningBidirectional
        ? $i18n.t("setupWizardMotorTestCheckBidirectional")
        : $i18n.t("setupWizardMotorTestCheck")}
    </p>
  </section>
{/if}

<div>
  <button class="btn" onclick={() => wiz.openTab("motors")}>
    {$i18n.t("setupWizardOpenMotors")}
  </button>
</div>

<style lang="scss">
  .neutral {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 14px 16px;
    border: 1px solid var(--color-border-soft);
    border-radius: var(--radius-md);
    background-color: var(--color-surface-sunken);
    max-width: 70ch;
  }

  .neutral-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;

    input[type="range"] {
      flex: 1;
      min-width: 160px;
    }
  }

  .neutral-value {
    min-width: 5em;
    text-align: center;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .midstick {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 12px;
    border-radius: var(--radius-md);
    border: 1px solid var(--color-border-soft);
    max-width: 70ch;

    &.ok i {
      color: var(--color-status-good);
    }

    &.off i {
      color: var(--color-yellow-500, var(--color-border-accent));
    }
  }

  .btn {
    @extend %button;
  }

  .btn.primary {
    @extend %button-primary;
  }

  p {
    margin: 0;
    max-width: 70ch;
  }

  .intro {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 16px 28px;
  }

  //// Protocol tiles: the radio stays for keyboard and screen readers.

  .choices {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
    gap: 12px;
    border: none;
    margin: 0;
    padding: 0;
    min-width: 0;

    legend {
      font-weight: 600;
      margin-bottom: 8px;
      padding: 0;
    }
  }

  .choice {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 14px 16px;
    border: 1px solid var(--color-border-soft);
    border-radius: var(--radius-md);
    background-color: var(--color-surface-sunken);
    cursor: pointer;
    transition:
      border-color var(--animation-speed),
      background-color var(--animation-speed),
      box-shadow var(--animation-speed);

    &:hover {
      border-color: var(--color-border);
    }

    &:has(input:focus-visible) {
      box-shadow: 0 0 0 3px var(--color-focus-ring);
    }

    &.selected {
      border-color: var(--color-accent-500);
      background-color: var(--color-accent-soft);
      box-shadow: inset 0 0 0 1px var(--color-accent-500);
    }

    input {
      position: absolute;
      opacity: 0;
      pointer-events: none;
    }
  }

  .choice-name {
    display: flex;
    align-items: center;
    gap: 8px;
    font-weight: 700;

    i {
      color: var(--color-accent-500);
    }
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
  }

  //// Spin test: the picture on the left, the three actions in order on the
  //// right. The whole panel is a warning until the prop-off box is ticked.

  .test {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 16px 18px;
    border: 1px solid var(--color-status-bad);
    border-radius: var(--radius-md);
    background-color: color-mix(
      in srgb,
      var(--color-status-bad) 6%,
      var(--color-surface-sunken)
    );
    transition:
      border-color var(--animation-speed),
      background-color var(--animation-speed);

    &.confirmed {
      border-color: var(--color-border-soft);
      background-color: var(--color-surface-sunken);
    }
  }

  .test-body {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 16px 32px;
  }

  .art {
    padding: 8px 16px;
    border-radius: var(--radius-sm);
    background-color: var(--color-surface);
  }

  .steps {
    display: flex;
    flex-direction: column;
    gap: 14px;
    margin: 0;
    padding: 0;
    list-style: none;
    counter-reset: step;

    li {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px;
      counter-increment: step;

      &::before {
        content: counter(step);
        display: inline-grid;
        place-items: center;
        width: 22px;
        height: 22px;
        border: 1px solid var(--color-border);
        border-radius: 50%;
        font-size: 0.8em;
        font-weight: 600;
        color: var(--color-text-soft);
      }
    }
  }

  .confirmed .steps li:first-child::before {
    content: "\2713";
    border-color: var(--color-status-good);
    color: var(--color-status-good);
  }

  .prop {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-weight: 600;
  }

  .step-label {
    font-weight: 600;
  }

  // Throttle as a segmented control; the radios stay for the keyboard.
  .segments {
    display: inline-flex;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    overflow: hidden;
  }

  .segment {
    position: relative;
    padding: 4px 14px;
    cursor: pointer;
    font-variant-numeric: tabular-nums;

    & + & {
      border-left: 1px solid var(--color-border);
    }

    &.selected {
      background-color: var(--color-accent-500);
      color: #fff;
    }

    &:has(input:disabled) {
      cursor: default;
      opacity: 0.6;
    }

    &:has(input:focus-visible) {
      box-shadow: inset 0 0 0 2px var(--color-focus-ring);
    }

    input {
      position: absolute;
      opacity: 0;
      pointer-events: none;
    }
  }

  .spin {
    min-width: 200px;
    touch-action: none;
    user-select: none;
  }

  .muted {
    color: var(--color-text-soft);
    font-size: 0.9em;
  }
</style>

<script>
  import { getContext, onDestroy, onMount } from "svelte";

  import { FC } from "@/js/fc.svelte.js";
  import { isFbusMuxSerialPort } from "@/js/FbusMux.js";
  import { i18n } from "@/js/i18n.js";
  import { MSPCodes } from "@/js/msp/MSPCodes.js";

  import {
    PORT_NAMES_RF2,
    UART_NAMES,
    VCP_PORT_IDENTIFIER,
    getPortFunc,
  } from "@/tabs/configuration/util.js";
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
    ESC_NEUTRAL_PROTOCOLS,
  } from "@/js/ReverseFlight.js";

  import {
    clearSrxl2Port,
    needsSerialPort,
    setSrxl2Port,
    srxl2Port,
    telemetryForProtocol,
  } from "./escSerial.js";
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

  // The protocol saved or being set up on the FC.
  let fcProtocol = $derived(
    motorState.throttleProtocols[FC.MOTOR_CONFIG.motor_pwm_protocol],
  );

  //// A protocol on a serial port (SRXL2). The ESC's one signal wire goes to
  //// a serial port, and the port's SRXL2 ESC function is what turns the
  //// protocol on in the firmware: see escSerial.js. So choosing it only
  //// asks for the port, and nothing is changed until a port is picked.

  let ports = $derived(
    (FC.SERIAL_CONFIG.ports ?? []).filter(
      (p) => p && p.identifier !== VCP_PORT_IDENTIFIER,
    ),
  );
  let serialPort = $derived(srxl2Port(ports));
  // Chosen from the list, no port picked yet.
  let serialWanted = $state(false);
  let portsChanged = $state(false);
  let telemetryChanged = $state(false);

  // The protocol the page shows as chosen.
  let current = $derived(serialWanted || serialPort ? "SRXL2" : fcProtocol);
  let onSerial = $derived(needsSerialPort(current));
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
    stopEverything();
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
  const NEUTRAL_STEP_US = 1;
  const NEUTRAL_SEND_DELAY_MS = 100;

  let showNeutral = $derived(
    bidirectional && ESC_NEUTRAL_PROTOCOLS.includes(current),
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

  onMount(async () => {
    // Read at connect, but another tab may have edited them since.
    await MSP.promise(MSPCodes.MSP_SERIAL_CONFIG);
  });

  function stopEverything() {
    // A protocol change hides the calibration and spin controls, so nothing
    // may be left running behind them.
    if (calibration === "full") endCalibration(false);
    stopOutput();
  }

  // ESC telemetry follows a change to or from SRXL2 or Castle Link, as on
  // the Motors tab: SRXL2 carries its own, Castle Link is read on the
  // throttle wire with the ESC sensor on and no serial protocol.
  function followTelemetry(from, to) {
    const telemetry = telemetryForProtocol(
      from,
      to,
      FC.ESC_SENSOR_CONFIG.protocol,
      motorState.telemetryProtocols.indexOf("SRXL2"),
    );
    if (!telemetry) return;
    FC.ESC_SENSOR_CONFIG.protocol = telemetry.protocol;
    FC.FEATURE_CONFIG.features.ESC_SENSOR = telemetry.feature;
    if (telemetry.halfDuplex !== undefined) {
      FC.ESC_SENSOR_CONFIG.half_duplex = telemetry.halfDuplex;
    }
    telemetryChanged = true;
  }

  function setProtocol(index) {
    const name = motorState.throttleProtocols[index];
    if (!name) return;
    if (needsSerialPort(name)) {
      // Nothing changes until the port is chosen.
      if (!onSerial) {
        stopEverything();
        serialWanted = true;
      }
      return;
    }
    if (serialWanted && !serialPort && name === fcProtocol) {
      // Back to the saved protocol before a port was picked.
      serialWanted = false;
      return;
    }
    if (!onSerial && index === FC.MOTOR_CONFIG.motor_pwm_protocol) return;
    stopEverything();
    const from = serialPort ? "SRXL2" : fcProtocol;
    serialWanted = false;
    // The ESC is no longer on a serial port, so the port is freed.
    if (clearSrxl2Port(ports)) portsChanged = true;
    FC.MOTOR_CONFIG.motor_pwm_protocol = index;
    followTelemetry(from, name);
    // DShot150 has no bidirectional RPM telemetry, and an ESC that doesn't
    // answer bidirectional requests may not arm, so turn it off. It goes out
    // with MSP_SET_MOTOR_CONFIG on commit.
    if (motorState.isDshot && !motorState.bidirCapable) {
      FC.MOTOR_CONFIG.use_dshot_telemetry = false;
    }
    changed = true;
    wiz.markChanged();
  }

  function maskOf(port) {
    return port.functionMask ?? 0;
  }

  function portName(port) {
    const names = PORT_NAMES_RF2[FC.CONFIG.boardDesign];
    return (
      names?.[port.identifier] ?? UART_NAMES[port.identifier] ?? port.identifier
    );
  }

  function usedFor(port) {
    const func = getPortFunc(maskOf(port));
    return $i18n.t(`portsFunction_${func ? func.name : "CUSTOM"}`);
  }

  function isFree(port) {
    return maskOf(port) === 0 && !isFbusMuxSerialPort(FC.FBUS_MUX, port);
  }

  function chooseSerialPort(port) {
    if (port === serialPort || !isFree(port)) return;
    const index = indexOf("SRXL2");
    if (index < 0) return;
    if (!setSrxl2Port(ports, port)) return;
    stopEverything();
    serialWanted = false;
    portsChanged = true;
    // The firmware sets these from the port on save. Set here too, so the
    // rest of the wizard sees SRXL2 before the restart.
    FC.MOTOR_CONFIG.motor_pwm_protocol = index;
    followTelemetry(undefined, "SRXL2");
    changed = true;
    wiz.markChanged();
  }

  wiz.setCommit(async () => {
    function send(code) {
      return MSP.promise(code, mspHelper.crunch(code));
    }
    if (changed) {
      if (portsChanged) await send(MSPCodes.MSP_SET_SERIAL_CONFIG);
      if (telemetryChanged) {
        await send(MSPCodes.MSP_SET_FEATURE_CONFIG);
        await send(MSPCodes.MSP_SET_ESC_SENSOR_CONFIG);
      }
      await send(MSPCodes.MSP_SET_MOTOR_CONFIG);
    }
    if ((throttleChanged || neutralChanged) && FC.REVERSE_FLIGHT_CONFIG) {
      clearTimeout(neutralTimer);
      await sendReverseFlightConfig();
    }
  });

  // The FC drops a motor override 1 s after the last one it received
  // (MOTOR_OVERRIDE_TIMEOUT in flight/motors.h) and ignores it while armed,
  // so a motor runs only while this page keeps sending and the link is up.
  // It also ramps an override at a quarter of the range per second
  // (MOTOR_OVERRIDE_RATE), so full throttle takes four seconds to reach.

  // What is driving the motors now: null, "calibrate" or a motor index. One
  // holder at a time.
  let output = $state(null);

  function send(motors, value) {
    for (const i of motors) {
      FC.MOTOR_OVERRIDE[i] = value;
      mspHelper.sendMotorOverride(i);
    }
  }

  function allMotors() {
    return Array.from({ length: motorCount }, (_, i) => i);
  }

  function hold(holder, motors, value) {
    clearInterval(keepalive);
    output = holder;
    send(motors, value);
    keepalive = setInterval(() => send(motors, value), KEEPALIVE_MS);
  }

  function stopOutput() {
    if (output === null) return;
    output = null;
    clearInterval(keepalive);
    send(allMotors(), 0);
  }

  let canRun = $derived(propOff && !wiz.armed);

  //// Spin, one motor at a time, so a twin shows which motor is which.

  function startSpin(motor) {
    if (!canRun || output !== null) return;
    // A spin needs the battery in, so "the battery is unplugged" no longer
    // holds: calibration asks again.
    batteryOut = false;
    // Negative is reverse on a bidirectional motor (flight/motors.c).
    const sign = runningBidirectional && testReverse ? -1 : 1;
    hold(motor, [motor], testThrottle * 10 * sign);
  }

  function stopSpin(motor) {
    if (output === motor) stopOutput();
  }

  //// Calibrate: a PWM ESC learns the throttle range. Full throttle is held
  //// while the battery is plugged in, then low throttle. DShot has no range
  //// to learn. Not with bidirectional throttle: zero is mid-range there, and
  //// a 3D ESC is set up with its own neutral (esc_neutral).

  const FULL_THROTTLE = 1000; // MOTOR_OVERRIDE_MAX
  // The override ramp from zero to full, and a margin.
  const RAMP_SECONDS = 5;

  let canCalibrate = $derived(current === "PWM" && !bidirectional);
  // idle -> full (held at 100 %) -> done
  let calibration = $state("idle");
  let batteryOut = $state(false);
  let fullSeconds = $state(0);
  let fullTimer;

  function startCalibration() {
    if (!canRun || !batteryOut || output !== null) return;
    calibration = "full";
    fullSeconds = 0;
    hold("calibrate", allMotors(), FULL_THROTTLE);
    fullTimer = setInterval(() => (fullSeconds += 1), 1000);
  }

  function endCalibration(done) {
    clearInterval(fullTimer);
    stopOutput();
    calibration = done ? "done" : "idle";
    batteryOut = false;
  }

  // The four stages in order: unplug the battery, set full throttle, plug
  // the battery in, set zero throttle. Full throttle counts as set once the
  // output has had time to get there.
  let ramping = $derived(calibration === "full" && fullSeconds < RAMP_SECONDS);
  let fullSet = $derived(calibration === "full" && !ramping);

  function stageState(stage) {
    if (calibration === "done") return "done";
    if (stage === 1) {
      return calibration === "full" || batteryOut ? "done" : "current";
    }
    if (stage === 2) {
      if (fullSet) return "done";
      return calibration === "full" || batteryOut ? "current" : "";
    }
    // Plug in the battery, then set zero throttle.
    return fullSet ? "current" : "";
  }

  // An armed model or a cleared prop-off tick stops it.
  $effect(() => {
    if (calibration === "full" && !canRun) endCalibration(false);
  });

  onDestroy(() => {
    clearInterval(fullTimer);
    stopOutput();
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
    value={onSerial ? indexOf(current) : FC.MOTOR_CONFIG.motor_pwm_protocol}
    onchange={(e) => setProtocol(Number(e.target.value))}
  >
    {#each protocols as p (p.index)}
      <option value={p.index}>{p.name}</option>
    {/each}
  </select>
</div>
{#if current === "DISABLED"}
  <p class="muted">{$i18n.t("setupWizardMotorHelp_none")}</p>
{:else if onSerial}
  <!-- The ESC is wired to a serial port, not to the motor output. -->
  <section class="card">
    <h3>{$i18n.t("setupWizardMotorSerialPortTitle", { 1: current })}</h3>
    <p>{$i18n.t("setupWizardMotorSerialPortText", { 1: current })}</p>
    <div class="ports" role="radiogroup">
      {#each ports as port (port.identifier)}
        {@const isEsc = port === serialPort}
        {@const free = isFree(port)}
        <button
          type="button"
          role="radio"
          aria-checked={isEsc}
          class={["port", isEsc && "selected"]}
          disabled={!isEsc && !free}
          onclick={() => chooseSerialPort(port)}
        >
          <span class="port-name">
            {portName(port)}
            {#if isEsc}
              <i class="fas fa-check-circle" aria-hidden="true"></i>
            {/if}
          </span>
          <span class="port-use">
            {#if isEsc}
              {$i18n.t("portsFunction_SRXL2_ESC")}
            {:else if free}
              {$i18n.t("setupWizardReceiverPortFree")}
            {:else}
              {$i18n.t("setupWizardReceiverPortInUse", { 1: usedFor(port) })}
            {/if}
          </span>
        </button>
      {/each}
    </div>
    {#if !serialPort}
      <p class="muted">
        {$i18n.t("setupWizardMotorSerialPortNone", { 1: current })}
      </p>
    {/if}
    <p class="muted">{$i18n.t("setupWizardMotorSerialPortPins")}</p>
  </section>
{:else if current === "CASTLE"}
  <p class="muted">{$i18n.t("setupWizardMotorCastle")}</p>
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
{:else if current !== "DISABLED" && motorCount > 0 && (!onSerial || serialPort)}
  <!-- Everything below runs the motor, so the propeller comes off first.
       Not offered while a serial protocol has no port: the ESC would get
       no signal. -->
  <section class={["test", propOff && "confirmed"]}>
    <div class="art">
      <MotorArt propOff spinning={typeof output === "number"} />
    </div>
    <div class="safety-text">
      <label class="prop">
        <input
          type="checkbox"
          bind:checked={propOff}
          disabled={output !== null}
        />
        {$i18n.t("setupWizardMotorPropOff")}
      </label>
      <span class="muted">{$i18n.t("setupWizardMotorPropHelp")}</span>
    </div>
  </section>

  {#if canCalibrate}
    <!-- 1: calibrate. Each stage has its instruction beside it. -->
    <section class="card">
      <h3>
        <span class="num">1</span>{$i18n.t("setupWizardMotorCalTitle")}
        {#if calibration === "done"}
          <span class="badge good">
            <i class="fas fa-check" aria-hidden="true"></i>
            {$i18n.t("setupWizardMotorCalDone")}
          </span>
        {/if}
      </h3>
      <p class="muted">{$i18n.t("setupWizardMotorCalIntro")}</p>

      <ol class="stages">
        <li class={stageState(1)}>
          <span class="mark"></span>
          <span class="stage-text">
            <strong>{$i18n.t("setupWizardMotorCalStage1")}</strong>
            <span class="muted">{$i18n.t("setupWizardMotorCalStage1Help")}</span
            >
          </span>
          <span class="stage-action">
            {#if calibration === "idle"}
              <label class="prop">
                <input
                  type="checkbox"
                  bind:checked={batteryOut}
                  disabled={!canRun || output !== null}
                />
                {$i18n.t("setupWizardMotorCalBatteryOut")}
              </label>
            {/if}
          </span>
        </li>
        <li class={stageState(2)}>
          <span class="mark"></span>
          <span class="stage-text">
            <strong>{$i18n.t("setupWizardMotorCalStage2")}</strong>
            <span class="muted">
              {#if ramping}
                {$i18n.t("setupWizardMotorCalRamping", {
                  1: RAMP_SECONDS - fullSeconds,
                })}
              {:else if fullSet}
                {$i18n.t("setupWizardMotorCalFullSet")}
              {:else}
                {$i18n.t("setupWizardMotorCalStage2Help")}
              {/if}
            </span>
          </span>
          <span class="stage-action">
            {#if calibration === "idle"}
              <button
                class="btn"
                disabled={!canRun || !batteryOut || output !== null}
                onclick={startCalibration}
              >
                {$i18n.t("setupWizardMotorCalFull")}
              </button>
            {/if}
          </span>
        </li>
        <li class={stageState(3)}>
          <span class="mark"></span>
          <span class="stage-text">
            <strong>{$i18n.t("setupWizardMotorCalStage3")}</strong>
            <span class="muted">{$i18n.t("setupWizardMotorCalStage3Help")}</span
            >
          </span>
          <span class="stage-action"></span>
        </li>
        <li class={stageState(4)}>
          <span class="mark"></span>
          <span class="stage-text">
            <strong>{$i18n.t("setupWizardMotorCalStage4")}</strong>
            <span class="muted">
              {calibration === "done"
                ? $i18n.t("setupWizardMotorCalZeroSet")
                : $i18n.t("setupWizardMotorCalStage4Help")}
            </span>
          </span>
          <span class="stage-action">
            {#if calibration === "full"}
              <button
                class="btn primary"
                disabled={!fullSet}
                onclick={() => endCalibration(true)}
              >
                {$i18n.t("setupWizardMotorCalLow")}
              </button>
            {/if}
          </span>
        </li>
      </ol>

      {#if calibration === "full"}
        <div class="actions">
          <button class="btn" onclick={() => endCalibration(false)}>
            {$i18n.t("setupWizardMotorCalCancel")}
          </button>
          <span class="muted">{$i18n.t("setupWizardMotorCalCancelHelp")}</span>
        </div>
      {:else if calibration === "done"}
        <div class="actions">
          <button class="btn" onclick={() => (calibration = "idle")}>
            {$i18n.t("setupWizardMotorCalAgain")}
          </button>
        </div>
      {/if}
    </section>
  {/if}

  <!-- The spin test: pick a throttle, hold to spin. -->
  <section class="card">
    <h3>
      {#if canCalibrate}<span class="num">2</span>{/if}
      {$i18n.t("setupWizardMotorTestTitle")}
    </h3>
    <p class="muted">
      {#if runningBidirectional}
        {$i18n.t("setupWizardMotorTestCheckBidirectional")}
      {:else if motorCount > 1}
        {$i18n.t("setupWizardMotorTestCheckTwin")}
      {:else}
        {$i18n.t("setupWizardMotorTestCheck")}
      {/if}
    </p>
    <div class="actions">
      <span class="step-label">{$i18n.t("setupWizardMotorTestThrottle")}</span>
      <span class="segments">
        {#each TEST_THROTTLES as t (t)}
          <label class={["segment", testThrottle === t && "selected"]}>
            <input
              type="radio"
              name="test-throttle"
              value={t}
              bind:group={testThrottle}
              disabled={!canRun || output !== null}
            />
            {t}%
          </label>
        {/each}
      </span>
    </div>
    {#if runningBidirectional}
      <div class="actions">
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
              disabled={!canRun || output !== null}
            />
            {$i18n.t("setupWizardMotorTestForward")}
          </label>
          <label class={["segment", testReverse && "selected"]}>
            <input
              type="radio"
              name="test-direction"
              value={true}
              bind:group={testReverse}
              disabled={!canRun || output !== null}
            />
            {$i18n.t("setupWizardMotorTestReverse")}
          </label>
        </span>
      </div>
    {/if}
    <div class="actions">
      {#each allMotors() as motor (motor)}
        <button
          class={["btn", "spin", output === motor && "primary"]}
          disabled={!canRun || (output !== null && output !== motor)}
          onpointerdown={() => startSpin(motor)}
          onpointerup={() => stopSpin(motor)}
          onpointerleave={() => stopSpin(motor)}
          onpointercancel={() => stopSpin(motor)}
          onkeydown={(e) =>
            (e.key === " " || e.key === "Enter") && startSpin(motor)}
          onkeyup={() => stopSpin(motor)}
          onblur={() => stopSpin(motor)}
        >
          {output === motor
            ? $i18n.t("setupWizardMotorSpinning")
            : motorCount > 1
              ? $i18n.t("setupWizardMotorHoldMotor", { 1: motor + 1 })
              : $i18n.t("setupWizardMotorHoldToSpin")}
        </button>
      {/each}
    </div>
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

  //// Port cards, as on the ESC telemetry step.

  .ports {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
    gap: 8px;
  }

  .port {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 4px;
    padding: 10px 12px;
    border: 1px solid var(--color-border-soft);
    border-radius: var(--radius-md);
    background-color: var(--color-surface);
    color: var(--color-text);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition:
      border-color var(--animation-speed),
      background-color var(--animation-speed),
      box-shadow var(--animation-speed);

    &:hover:not(:disabled) {
      border-color: var(--color-border);
    }

    &:focus-visible {
      outline: none;
      box-shadow: 0 0 0 3px var(--color-focus-ring);
    }

    &.selected {
      border-color: var(--color-accent-500);
      background-color: var(--color-accent-soft);
      box-shadow: inset 0 0 0 1px var(--color-accent-500);
    }

    &:disabled {
      cursor: not-allowed;
      opacity: 0.55;
      background-color: transparent;
    }

    i {
      color: var(--color-accent-500);
    }
  }

  .port-name {
    display: flex;
    align-items: center;
    gap: 6px;
    font-weight: 700;
  }

  .port-use {
    color: var(--color-text-soft);
    font-size: 0.85em;
  }

  //// The safety card: a warning until the prop-off box is ticked.

  .test {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 14px 24px;
    padding: 14px 18px;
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

  .art {
    padding: 6px 14px;
    border-radius: var(--radius-sm);
    background-color: var(--color-surface);
  }

  .safety-text {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  //// Numbered cards, as on the Receiver step.

  .card {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 14px 16px;
    border: 1px solid var(--color-border-soft);
    border-radius: var(--radius-md);
    background-color: var(--color-surface-sunken);
  }

  h3 {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 10px;
    margin: 0;
    font-size: 1em;
    font-weight: 700;
  }

  .num {
    display: inline-grid;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background-color: var(--color-accent-500);
    color: var(--color-accent-fg);
    font-size: 0.8em;
  }

  .badge {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 10px;
    border: 1px solid currentColor;
    border-radius: var(--radius-pill);
    font-size: 0.8em;
    font-weight: 600;

    &.good {
      color: var(--color-status-good);
    }
  }

  //// Calibration stages: a mark, what to do, and the control for it. The
  //// stage to do now is lit; finished ones are ticked.

  .stages {
    display: flex;
    flex-direction: column;
    margin: 0;
    padding: 0;
    list-style: none;
    counter-reset: stage;
    border: 1px solid var(--color-border-soft);
    border-radius: var(--radius-sm);
    background-color: var(--color-surface);

    li {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr) auto;
      align-items: center;
      gap: 6px 14px;
      padding: 10px 14px;
      counter-increment: stage;
      opacity: 0.6;

      & + li {
        border-top: 1px solid var(--color-border-soft);
      }

      &.current,
      &.done {
        opacity: 1;
      }

      &.current {
        background-color: var(--color-accent-soft);
      }
    }
  }

  .mark {
    display: inline-grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border: 1px solid var(--color-border);
    border-radius: 50%;
    font-size: 0.85em;
    font-weight: 600;
    color: var(--color-text-soft);

    &::before {
      content: counter(stage);
    }

    .current > & {
      border-color: var(--color-accent-500);
      color: var(--color-accent-500);
    }

    .done > & {
      border-color: var(--color-status-good);
      color: var(--color-status-good);

      &::before {
        content: "\2713";
      }
    }
  }

  .stage-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .stage-action {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    min-width: 190px;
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
    min-width: 180px;
    touch-action: none;
    user-select: none;
  }

  .muted {
    color: var(--color-text-soft);
    font-size: 0.9em;
  }
</style>

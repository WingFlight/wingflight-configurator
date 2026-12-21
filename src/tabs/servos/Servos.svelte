<script>
  import diff from "microdiff";
  import { onMount, onDestroy } from "svelte";

  import { FC } from "@/js/fc.svelte.js";
  import { i18n } from "@/js/i18n.js";
  import { MSPCodes } from "@/js/msp/MSPCodes.js";
  import { getTabHelpURL } from "@/js/help";
  import { reinitialiseConnection } from "@/js/serial_backend";
  import {
    servoSignalRange,
    servoTravelLimited,
    servoUsableTravel,
  } from "@/js/servoLimits.js";

  import Page from "@/components/Page.svelte";
  import Section from "@/components/Section.svelte";
  import Switch from "@/components/Switch.svelte";

  import ServoConfigTable from "./ServoConfigTable.svelte";
  import ServoOverrideTable from "./ServoOverrideTable.svelte";
  import ServoBalance from "./ServoBalance.svelte";
  import { ServoBalanceCurve } from "@/js/ServoBalanceCurve.js";
  import { cleanServoName } from "@/js/ServoNames.js";

  // A servo is a servo: servo N is sent on PWM output N where the board has
  // one, and on channel N of a bus output (SBUS, F.Bus) when one is set up.
  // The FC lists the servos in use, the larger of the two counts.

  // Bus output channel counts: wingflight-firmware's sbus_out_channels /
  // fbus_master_channels, carried in MSP_MIXER_CONFIG.
  const SBUS_OUT_CHANNEL_OPTIONS = [8, 12, 16];
  const FBUS_OUT_CHANNEL_OPTIONS = [8, 12, 16, 24];

  let loading = $state(true);
  let needReboot = $state(false);
  let initialConfig = $state(null);
  // The output options (PWM rate, bus output channel counts) live on
  // FC.MIXER_CONFIG, not FC.SERVO_CONFIG, so they fall outside the diff
  // below -- tracked separately so they take part in the same
  // dirty/Save/Revert cycle as everything else on this tab.
  let initialBusOutChannels = $state(null);
  // Servo names (FC.SERVO_NAMES) likewise, on firmware that has them.
  let initialNames = $state(null);
  // Balance curves, set live by the Balance section (and the Curves tab).
  let initialCurves = $state(null);
  let poller;

  let overrideEnabled = $state(false);

  // Diff-based (mirrors Profiles.svelte) rather than a manual dirty=true
  // flag, so Save also enables when a change comes from the FC side -- not
  // just on direct edits.
  let changes = $derived.by(() => {
    if (!initialConfig) {
      return [];
    }

    // initialConfig can hold more servos than are in use now, after a bus
    // channel count was lowered (see reloadServoLists()).
    return diff(
      initialConfig.slice(0, FC.SERVO_CONFIG.length),
      $state.snapshot(FC.SERVO_CONFIG),
    );
  });

  let busOutChannelsDirty = $derived(
    initialBusOutChannels !== null &&
      (FC.MIXER_CONFIG.sbus_out_channels !== initialBusOutChannels.sbus ||
        FC.MIXER_CONFIG.fbus_master_channels !== initialBusOutChannels.fbus ||
        FC.MIXER_CONFIG.servo_pwm_rate !== initialBusOutChannels.pwmRate),
  );

  let namesDirty = $derived(
    initialNames !== null &&
      Array.isArray(FC.SERVO_NAMES) &&
      FC.SERVO_NAMES.some((name, i) => name !== initialNames[i]),
  );

  let curvesDirty = $derived(
    initialCurves !== null &&
      FC.SERVO_CURVES.some(
        (curve, i) =>
          initialCurves[i] &&
          !ServoBalanceCurve.compareCurve(curve, initialCurves[i]),
      ),
  );

  let dirty = $derived(
    changes.length > 0 || busOutChannelsDirty || namesDirty || curvesDirty,
  );

  let hasSbusOut = $derived(
    FC.SERIAL_CONFIG.ports.some((port) => port.functions.includes("SBUS_OUT")),
  );
  let hasFbusOut = $derived(
    FC.SERIAL_CONFIG.ports.some((port) => port.functions.includes("FBUS_OUT")),
  );
  let hasFbusOrSbus = $derived(hasSbusOut || hasFbusOut);

  // Servos the configured bus outputs send. SBUS and F.Bus output can run at
  // the same time, and servo N is channel N on both, so it's the larger of
  // the two. A 16-channel frame also has two digital channels, taken from
  // servos 17 and 18 (busOutServoCount() in the firmware's pg/bus_servo.c).
  let busServoCount = $derived.by(() => {
    let count = 0;
    if (hasFbusOut) {
      count = Math.max(count, FC.MIXER_CONFIG.fbus_master_channels);
    }
    if (hasSbusOut) {
      count = Math.max(count, Math.min(FC.MIXER_CONFIG.sbus_out_channels, 16));
    }
    return count === 16 ? 18 : count;
  });
  let busActive = $derived(hasFbusOrSbus);

  // Servos with a PWM output on this board, servo 1 up to this: the count in
  // MSP2_WING_SERVO_TIMING.
  let pwmServoCount = $derived((FC.SERVO_TIMING ?? []).length);

  let servos = $derived.by(() => {
    const list = [];
    for (let index = 0; index < FC.SERVO_CONFIG.length; index++) {
      const hasPwm = index < pwmServoCount;
      list.push({
        index,
        hasPwm,
        hasBus: busActive && index < busServoCount,
        label: `${index + 1}`,
        mspIndex: index,
      });
    }
    return list;
  });

  // Where the servos come out, when a bus output is in use: the bus sends
  // every servo up to its channel count, and the first ones are on the PWM
  // outputs as well. (A board has at most 8 PWM outputs and a bus at least 8
  // channels, so no servo is on a PWM output only.)
  let outputNotes = $derived.by(() => {
    if (!busActive || servos.length === 0) {
      return [];
    }
    const busChannels = busServoCount === 18 ? 16 : busServoCount;
    const notes = [$i18n.t("servoOutputsBus", { 1: busChannels })];
    if (pwmServoCount > 0) {
      notes.push($i18n.t("servoOutputsPwm", { 1: pwmServoCount }));
    }
    if (busServoCount === 18) {
      notes.push($i18n.t("servoOutputsBusDigital"));
    }
    return notes;
  });

  // Min/Max and Scale aren't judged here: they are set on the model (the
  // setup wizard's Limits and Throws steps use the fields' whole range), so
  // no value in range is unusual.

  // Servos whose Min/Max the output can't fully use at their center, because
  // center + travel would leave the signal range.
  function travelLimitNotes(servos) {
    return servos.flatMap((servo) => {
      const config = FC.SERVO_CONFIG[servo.index];
      if (!config) return [];
      const limited = servoTravelLimited(config);
      const usable = servoUsableTravel(config);
      const signal = servoSignalRange();
      const notes = [];
      if (limited.max) {
        notes.push(
          $i18n.t("servoTravelLimitedMaxWarning", {
            1: servo.label,
            2: config.mid,
            3: usable.max,
            4: signal.max,
          }),
        );
      }
      if (limited.min) {
        notes.push(
          $i18n.t("servoTravelLimitedMinWarning", {
            1: servo.label,
            2: config.mid,
            3: usable.min,
            4: signal.min,
          }),
        );
      }
      return notes;
    });
  }

  let limitNotes = $derived(travelLimitNotes(servos));

  let showToolbar = $derived(!loading && dirty);

  onMount(async () => {
    await MSP.promise(MSPCodes.MSP_STATUS);
    await MSP.promise(MSPCodes.MSP_SERIAL_CONFIG);
    await MSP.promise(MSPCodes.MSP_MIXER_CONFIG);
    await MSP.promise(MSPCodes.MSP_MIXER_RULES);
    // Axis Throw, for the full-stick travel shown in the Signal column.
    await MSP.promise(MSPCodes.MSP_MIXER_INPUTS);
    await MSP.promise(MSPCodes.MSP_SERVO_CONFIGURATIONS);
    // Firmware without it answers "unsupported" and leaves this null; the
    // rates are then shown as set, with no timer grouping.
    FC.SERVO_TIMING = null;
    await MSP.promise(MSPCodes.MSP2_WING_SERVO_TIMING);
    // Likewise: without servo names FC.SERVO_NAMES stays null and the Name
    // column is hidden.
    FC.SERVO_NAMES = null;
    await MSP.promise(MSPCodes.MSP2_WING_SERVO_NAMES);
    // For the balance curve badge in ServoConfigTable and the Balance
    // section. Not guaranteed populated otherwise if this tab is visited
    // before Curves.
    await MSP.promise(MSPCodes.MSP_SERVO_CURVES);
    await MSP.promise(MSPCodes.MSP_SERVO_OVERRIDE);
    await MSP.promise(MSPCodes.MSP_SERVO);

    initialConfig = $state.snapshot(FC.SERVO_CONFIG);
    initialBusOutChannels = snapshotBusOutChannels();
    initialNames = snapshotNames();
    initialCurves = snapshotCurves();
    overrideEnabled = servos.some((servo) => {
      const raw = FC.SERVO_OVERRIDE[servo.mspIndex];
      return raw >= -2000 && raw <= 2000;
    });
    loading = false;

    poller = setInterval(() => {
      MSP.send_message(MSPCodes.MSP_SERVO);
    }, 100);
  });

  onDestroy(() => {
    clearInterval(poller);
  });

  function onFieldChange(index) {
    mspHelper.sendServoConfig(index);
  }

  // Pushed live like onFieldChange; saved to EEPROM by onSave(). Cleaned to
  // what the FC accepts first, so the field shows the name as stored.
  function onNameChange(index) {
    FC.SERVO_NAMES[index] = cleanServoName(FC.SERVO_NAMES[index]);
    mspHelper.sendServoName(index);
  }

  function snapshotNames() {
    return Array.isArray(FC.SERVO_NAMES) ? [...FC.SERVO_NAMES] : null;
  }

  function snapshotCurves() {
    return ServoBalanceCurve.cloneCurves($state.snapshot(FC.SERVO_CURVES));
  }

  // The Balance section holds servos with an override, like the Override
  // section; letting go puts a servo back to what that section has it at.
  const SERVO_OVERRIDE_OFF = 2001;

  // The Balance servos section, opened from the balance curve indicator in
  // the servo table.
  let balanceRef;

  function holdServo(servo, value) {
    FC.SERVO_OVERRIDE[servo] = value;
    mspHelper.sendServoOverride(servo);
  }

  function releaseServo(servo) {
    FC.SERVO_OVERRIDE[servo] = overrideEnabled ? 0 : SERVO_OVERRIDE_OFF;
    mspHelper.sendServoOverride(servo);
  }

  // PWM update rate: one setting for every PWM servo output
  // (servo_pwm_rate), which the FC applies at boot. Offered as two choices;
  // a rate set to something else (from the CLI) is listed as it is.
  const PWM_RATE_STANDARD = 50;
  const PWM_RATE_HIGH_SPEED = 333;

  let pwmRateOptions = $derived.by(() => {
    const options = [
      { value: PWM_RATE_STANDARD, label: $i18n.t("servoPwmRateStandard") },
      { value: PWM_RATE_HIGH_SPEED, label: $i18n.t("servoPwmRateHighSpeed") },
    ];
    const rate = FC.MIXER_CONFIG.servo_pwm_rate;
    if (!options.some((option) => option.value === rate)) {
      options.push({
        value: rate,
        label: $i18n.t("servoPwmRateCustom", { 1: rate }),
      });
    }
    return options;
  });

  // Pushed to the FC live like the other fields, and saved by onSave().
  function onPwmRateChange() {
    // Back at the rate the FC booted with, there is nothing to reboot for.
    needReboot =
      FC.MIXER_CONFIG.servo_pwm_rate !== initialBusOutChannels?.pwmRate;
    mspHelper.sendMixerConfig();
  }

  function onToggleOverrideEnabled(checked) {
    overrideEnabled = checked;
    if (!checked) {
      // Every servo the FC has, not only the ones listed: an override left
      // on a servo that has dropped off the list would come back with it.
      mspHelper.resetServoOverrides();
      return;
    }
    for (const servo of servos) {
      FC.SERVO_OVERRIDE[servo.mspIndex] = 0;
      mspHelper.sendServoOverride(servo.mspIndex);
    }
  }

  // Pushed to the FC live like onFieldChange, and saved to EEPROM by
  // onSave(). The FC uses the new count from its next frame, and the servos
  // in use change with it, so the lists are read again.
  async function onBusOutChannelsChange() {
    await new Promise((resolve) => mspHelper.sendMixerConfig(resolve));
    await reloadServoLists();
  }

  // Reads the servo lists again after the number of servos in use changed.
  // A servo that wasn't listed before starts from what the FC holds for it;
  // the ones already known keep their Revert values.
  async function reloadServoLists() {
    await MSP.promise(MSPCodes.MSP_STATUS);
    await MSP.promise(MSPCodes.MSP_SERVO_CONFIGURATIONS);
    await MSP.promise(MSPCodes.MSP_SERVO_CURVES);
    await MSP.promise(MSPCodes.MSP_SERVO_OVERRIDE);

    const config = $state.snapshot(FC.SERVO_CONFIG);
    if (initialConfig && config.length > initialConfig.length) {
      initialConfig = [...initialConfig, ...config.slice(initialConfig.length)];
    }
    const curves = snapshotCurves();
    if (initialCurves && curves.length > initialCurves.length) {
      initialCurves = [...initialCurves, ...curves.slice(initialCurves.length)];
    }
  }

  function snapshotBusOutChannels() {
    return {
      sbus: FC.MIXER_CONFIG.sbus_out_channels,
      fbus: FC.MIXER_CONFIG.fbus_master_channels,
      pwmRate: FC.MIXER_CONFIG.servo_pwm_rate,
    };
  }

  function onClickHelp() {
    window.open(getTabHelpURL("tabServos"), "_system");
  }

  export async function onSave() {
    await new Promise((resolve) => mspHelper.sendServoConfigurations(resolve));
    // The bus channel counts were already pushed live by
    // onBusOutChannelsChange -- EEPROM_WRITE below persists them along with
    // everything else, no need to resend.
    await MSP.promise(MSPCodes.MSP_EEPROM_WRITE);
    GUI.log($i18n.t("eepromSaved"));

    if (needReboot) {
      MSP.send_message(MSPCodes.MSP_SET_REBOOT);
      GUI.log($i18n.t("deviceRebooting"));
      reinitialiseConnection();
    }

    needReboot = false;
    initialConfig = $state.snapshot(FC.SERVO_CONFIG);
    initialBusOutChannels = snapshotBusOutChannels();
    initialNames = snapshotNames();
    initialCurves = snapshotCurves();
  }

  export async function onRevert() {
    const channelsChanged = busOutChannelsDirty;
    if (channelsChanged) {
      FC.MIXER_CONFIG.sbus_out_channels = initialBusOutChannels.sbus;
      FC.MIXER_CONFIG.fbus_master_channels = initialBusOutChannels.fbus;
      FC.MIXER_CONFIG.servo_pwm_rate = initialBusOutChannels.pwmRate;
      await new Promise((resolve) => mspHelper.sendMixerConfig(resolve));
    }

    // Every servo this tab has shown, in use now or not: the FC takes a
    // setting for any of them.
    FC.SERVO_CONFIG = $state.snapshot(initialConfig);
    await new Promise((resolve) => mspHelper.sendServoConfigurations(resolve));

    if (initialNames !== null && Array.isArray(FC.SERVO_NAMES)) {
      for (let i = 0; i < initialNames.length; i++) {
        if (FC.SERVO_NAMES[i] !== initialNames[i]) {
          FC.SERVO_NAMES[i] = initialNames[i];
          await mspHelper.sendServoName(i);
        }
      }
    }

    if (initialCurves !== null) {
      const count = Math.min(initialCurves.length, FC.SERVO_CURVES.length);
      for (let i = 0; i < count; i++) {
        const curve = initialCurves[i];
        if (!ServoBalanceCurve.compareCurve(FC.SERVO_CURVES[i], curve)) {
          FC.SERVO_CURVES[i] = ServoBalanceCurve.cloneCurve(curve);
          await new Promise((resolve) => mspHelper.sendServoCurve(i, resolve));
        }
      }
    }

    // Back to the servos the FC has in use.
    await reloadServoLists();

    needReboot = false;
  }

  export function isDirty() {
    return dirty;
  }
</script>

{#snippet header()}
  <h1>{$i18n.t("tabServos")}</h1>
  <div class="grow"></div>
  <button class="btn help-btn" onclick={onClickHelp}>
    {$i18n.t("buttonHelp")}
  </button>
{/snippet}

{#snippet toolbar()}
  <button class="btn" onclick={onRevert}>{$i18n.t("buttonRevert")}</button>
  <button class="btn" onclick={onSave}>
    {needReboot ? $i18n.t("buttonSaveReboot") : $i18n.t("buttonSave")}
  </button>
{/snippet}

<Page {header} {loading} toolbar={showToolbar && toolbar}>
  <Section label="servoConfiguration">
    {#if busActive || pwmServoCount > 0}
      <div class="bus-options">
        {#if pwmServoCount > 0}
          <select
            id="servo-pwm-rate"
            bind:value={FC.MIXER_CONFIG.servo_pwm_rate}
            onchange={onPwmRateChange}
          >
            {#each pwmRateOptions as option (option.value)}
              <option value={option.value}>{option.label}</option>
            {/each}
          </select>
          <label for="servo-pwm-rate">
            <strong>{$i18n.t("servoPwmRate")}</strong>
          </label>
          <span class="description">{$i18n.t("servoPwmRateHelp")}</span>
        {/if}
        {#if hasFbusOut}
          <select
            id="servo-fbus-out-channels"
            bind:value={FC.MIXER_CONFIG.fbus_master_channels}
            onchange={onBusOutChannelsChange}
          >
            {#each FBUS_OUT_CHANNEL_OPTIONS as count (count)}
              <option value={count}>{count}</option>
            {/each}
          </select>
          <label for="servo-fbus-out-channels">
            <strong>{$i18n.t("servoFbusOutChannels")}</strong>
          </label>
          <span class="description">{$i18n.t("servoFbusOutChannelsHelp")}</span>
        {/if}
        {#if hasSbusOut}
          <select
            id="servo-sbus-out-channels"
            bind:value={FC.MIXER_CONFIG.sbus_out_channels}
            onchange={onBusOutChannelsChange}
          >
            {#each SBUS_OUT_CHANNEL_OPTIONS as count (count)}
              <option value={count}>{count}</option>
            {/each}
          </select>
          <label for="servo-sbus-out-channels">
            <strong>{$i18n.t("servoSbusOutChannels")}</strong>
          </label>
          <span class="description">{$i18n.t("servoSbusOutChannelsHelp")}</span>
        {/if}
      </div>
    {/if}

    {#if outputNotes.length > 0}
      <div class="note">
        {#each outputNotes as note (note)}
          <p>{note}</p>
        {/each}
      </div>
    {/if}

    {#if limitNotes.length > 0}
      <div class="note">
        {#each limitNotes as note (note)}
          <!-- eslint-disable-next-line svelte/no-at-html-tags -->
          <p>{@html note}</p>
        {/each}
      </div>
    {/if}

    {#if needReboot}
      <div class="note">
        <!-- eslint-disable-next-line svelte/no-at-html-tags -->
        <p>{@html $i18n.t("servoRateRebootNote")}</p>
      </div>
    {/if}

    <div class="table-scroll">
      <ServoConfigTable
        {servos}
        {onFieldChange}
        {onNameChange}
        onCurveClick={(servo) => balanceRef.open(servo)}
      />
    </div>
  </Section>

  <Section label="servoBalanceTitle" summary="servoBalanceHelp">
    <ServoBalance
      bind:this={balanceRef}
      {servos}
      hold={holdServo}
      release={releaseServo}
    />
  </Section>

  <Section label="servoOverride" summary="servoOverrideHelp">
    <div class="override-toggle">
      <Switch
        id="servo-override-enable"
        bind:checked={() => overrideEnabled, onToggleOverrideEnabled}
      />
      <label for="servo-override-enable">
        <!-- eslint-disable-next-line svelte/no-at-html-tags -->
        <span>{@html $i18n.t("servoEnableOverrideLabel")}</span>
      </label>
      <!-- eslint-disable-next-line svelte/no-at-html-tags -->
      <span class="description">{@html $i18n.t("servoEnableOverrideText")}</span
      >
    </div>
  </Section>

  {#if overrideEnabled}
    <Section label="servoOverrideServos">
      <ServoOverrideTable {servos} />
    </Section>
  {/if}
</Page>

<style lang="scss">
  h1 {
    font-weight: 600;
  }

  .grow {
    flex-grow: 1;
  }

  .btn {
    @extend %button;
  }

  .help-btn {
    padding: 4px 8px;
    min-width: 60px;
  }

  .table-scroll {
    overflow-x: auto;
    overflow-y: visible;
  }

  .note {
    margin: 8px;
    padding: 10px 14px;
    border-radius: var(--radius-sm);

    color: var(--color-text);
    background-color: var(--color-surface);
    border: 1px solid var(--color-border-accent);
  }

  .note p {
    margin: 0;
  }

  .note p + p {
    margin-top: 6px;
  }

  .override-toggle {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px;
  }

  // Control | label | description, one row per output option, so the
  // selectors line up and every description starts in the same column.
  .bus-options {
    display: grid;
    grid-template-columns: 11rem max-content 1fr;
    align-items: center;
    column-gap: 12px;
    row-gap: 12px;
    padding: 8px;

    label {
      white-space: nowrap;
    }

    // Overrides the global select min-width (120px) so a two-digit count
    // fits the control column instead of spilling into the label.
    select {
      width: 100%;
      min-width: 0;
    }
  }

  .description {
    color: var(--color-text-soft);
    font-size: 0.85rem;
  }
</style>

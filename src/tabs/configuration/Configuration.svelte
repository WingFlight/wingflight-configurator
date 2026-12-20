<script>
  import diff from "microdiff";
  import { onMount, onDestroy, tick } from "svelte";

  import {
    FLAP_CHANNEL_AUTO,
    FLAP_CHANNEL_NONE,
    FLAP_THRESHOLD_MAX,
    FLAP_THRESHOLD_MIN,
    baseModeWriteRefused,
  } from "@/js/BaseMode.js";
  import { FC } from "@/js/fc.svelte.js";
  import { Features } from "@/js/features.svelte.js";
  import * as flightStats from "@/js/flight-stats.js";
  import { i18n } from "@/js/i18n.js";
  import { getTabHelpURL } from "@/js/help";
  import { updateTabList } from "@/js/main.js";
  import { MSP } from "@/js/msp.svelte.js";
  import { MSPCodes } from "@/js/msp/MSPCodes.js";
  import { reinitialiseConnection } from "@/js/serial_backend.js";

  import Field from "@/components/Field.svelte";
  import HelpIcon from "@/components/HelpIcon.svelte";
  import Model from "@/components/Model.svelte";
  import NumberInput from "@/components/NumberInput.svelte";
  import Page from "@/components/Page.svelte";
  import Section from "@/components/Section.svelte";
  import Select from "@/components/Select.svelte";
  import Switch from "@/components/Switch.svelte";
  import Tooltip from "@/components/Tooltip.svelte";

  import BoardAlignment from "./BoardAlignment.svelte";
  import SerialPorts from "./SerialPorts.svelte";
  import {
    gyroFrequencyLabel,
    pidDenomOptions,
    syncLegacyGpsFeature,
  } from "./util.js";

  const DEG2RAD = 0.017453292519943295;

  let loading = $state(true);
  let initialState = $state();

  let modelRef;
  let boardAlignmentRef;
  let yawFix = $state(0);
  let modelPollingPaused = $state(false);
  let fastInterval;
  let attitudePollInFlight = false;
  let dirtyRevision = $state(0);

  let flightStatsEnabled = $derived(
    FC.FLIGHT_STATS.stats_min_armed_time_s >= 0,
  );

  let pidBaseFreq = $derived(FC.CONFIG.sampleRateHz);
  let pidOptions = $derived(
    pidDenomOptions(pidBaseFreq, (key, opts) => $i18n.t(key, opts)),
  );
  let gyroLabel = $derived(
    gyroFrequencyLabel(pidBaseFreq, (key, opts) => $i18n.t(key, opts)),
  );

  const otherFeatures = Features.GROUPS.OTHER;

  let flapChannelOptions = $derived([
    { value: FLAP_CHANNEL_AUTO, label: $i18n.t("configurationFlapAuto") },
    ...Array.from({ length: 24 }, (_, i) => ({
      value: i + 1,
      label: $i18n.t("configurationFlapChannelCh", { 1: i + 1 }),
    })),
    { value: FLAP_CHANNEL_NONE, label: $i18n.t("configurationFlapNone") },
  ]);

  function snapshotState() {
    return $state.snapshot({
      CONFIG: {
        name: FC.CONFIG.name,
        accelerometerTrims: FC.CONFIG.accelerometerTrims,
      },
      PILOT_CONFIG: { model_id: FC.PILOT_CONFIG.model_id },
      FLIGHT_STATS: FC.FLIGHT_STATS,
      FEATURE_CONFIG: { bitfield: FC.FEATURE_CONFIG.features.bitfield },
      ADVANCED_CONFIG: {
        pid_process_denom: FC.ADVANCED_CONFIG.pid_process_denom,
      },
      SENSOR_CONFIG: FC.SENSOR_CONFIG,
      ARMING_CONFIG: { wiggle_ready: FC.ARMING_CONFIG.wiggle.READY },
      BOARD_ALIGNMENT_CONFIG: FC.BOARD_ALIGNMENT_CONFIG,
      BOARD_MOUNT_TRIM: FC.BOARD_MOUNT_TRIM,
      SENSOR_ALIGNMENT: { align_mag: FC.SENSOR_ALIGNMENT.align_mag },
      SERIAL_CONFIG: FC.SERIAL_CONFIG,
      BASE_MODE_CONFIG: {
        rate_default: FC.BASE_MODE_CONFIG.rate_default,
        flap_channel: FC.BASE_MODE_CONFIG.flap_channel,
        flap_retracted: FC.BASE_MODE_CONFIG.flap_retracted,
        flap_threshold: FC.BASE_MODE_CONFIG.flap_threshold,
      },
    });
  }

  let changes = $derived.by(() => {
    dirtyRevision;
    if (!initialState) return [];
    return diff(initialState, snapshotState());
  });

  let dirty = $derived(changes.length > 0);
  let baseModeDirty = $derived(
    changes.some((change) => change.path[0] === "BASE_MODE_CONFIG"),
  );
  let showToolbar = $derived(!loading && dirty);

  function renderModelTick() {
    const x = FC.SENSOR_DATA.kinematics[1] * -1.0 * DEG2RAD;
    const y = (FC.SENSOR_DATA.kinematics[2] * -1.0 - yawFix) * DEG2RAD;
    const z = FC.SENSOR_DATA.kinematics[0] * -1.0 * DEG2RAD;
    modelRef?.rotateTo(x, y, z);
  }

  function markDirty() {
    dirtyRevision += 1;
  }

  function pollAttitudeAndRender() {
    if (modelPollingPaused || attitudePollInFlight) {
      return;
    }

    attitudePollInFlight = true;
    let settled = false;
    let timeout;

    function finish(response) {
      if (settled) {
        return;
      }

      settled = true;
      clearTimeout(timeout);
      attitudePollInFlight = false;

      if (response) {
        renderModelTick();
      }
    }

    timeout = setTimeout(() => finish(), 750);
    MSP.send_message(
      MSPCodes.MSP_ATTITUDE,
      false,
      false,
      (response) => finish(response),
      true,
    );
  }

  function onResetYaw() {
    yawFix = FC.SENSOR_DATA.kinematics[2] * -1.0;
  }

  function onFlightStatsEnabledChange(checked) {
    FC.FLIGHT_STATS.stats_min_armed_time_s = checked
      ? FC.FLIGHT_STATS.stats_min_armed_time_s >= 0
        ? FC.FLIGHT_STATS.stats_min_armed_time_s
        : 15
      : -1;
  }

  function onResetFlightStats() {
    FC.FLIGHT_STATS.stats_total_flights = 0;
    FC.FLIGHT_STATS.stats_total_time_s = 0;
    FC.FLIGHT_STATS.stats_total_dist_m = 0;
  }

  function onFeatureChange() {
    updateTabList(FC.FEATURE_CONFIG.features);
  }

  onMount(async () => {
    await MSP.promise(MSPCodes.MSP_STATUS);
    await MSP.promise(MSPCodes.MSP_NAME);
    await MSP.promise(MSPCodes.MSP_BOARD_INFO);
    await MSP.promise(MSPCodes.MSP_FEATURE_CONFIG);
    await MSP.promise(MSPCodes.MSP_ADVANCED_CONFIG);
    await MSP.promise(MSPCodes.MSP_MIXER_CONFIG);
    await MSP.promise(MSPCodes.MSP_SENSOR_CONFIG);
    await MSP.promise(MSPCodes.MSP_ARMING_CONFIG);
    await MSP.promise(MSPCodes.MSP_SENSOR_ALIGNMENT);
    await MSP.promise(MSPCodes.MSP_BOARD_ALIGNMENT_CONFIG);
    await MSP.promise(MSPCodes.MSP2_WING_BOARD_MOUNT_TRIM);
    await MSP.promise(MSPCodes.MSP2_WING_BASE_MODE_CONFIG);
    await MSP.promise(MSPCodes.MSP_ACC_TRIM);
    await MSP.promise(MSPCodes.MSP_SERIAL_CONFIG);
    await MSP.promise(MSPCodes.MSP_PILOT_CONFIG);
    await MSP.promise(MSPCodes.MSP_FLIGHT_STATS);

    initialState = snapshotState();
    loading = false;
    await tick();

    fastInterval = setInterval(pollAttitudeAndRender, 50);
  });

  onDestroy(() => {
    clearInterval(fastInterval);
    boardAlignmentRef?.cleanup();
  });

  export async function onSave() {
    function save(code) {
      return MSP.promise(code, mspHelper.crunch(code));
    }

    FC.CONFIG.name = FC.CONFIG.name.trim();

    syncLegacyGpsFeature();

    // The firmware refuses the base mode write while armed, so keep it ahead
    // of the other writes and stop before EEPROM_WRITE if it is refused.
    if (FC.BASE_MODE_CONFIG.hasBaseMode && baseModeDirty) {
      const response = await save(MSPCodes.MSP2_WING_SET_BASE_MODE_CONFIG);
      if (baseModeWriteRefused(response)) {
        GUI.log($i18n.t("baseModeSaveRefused"));
        return;
      }
    }
    await save(MSPCodes.MSP_SET_NAME);
    await save(MSPCodes.MSP_SET_FEATURE_CONFIG);
    await save(MSPCodes.MSP_SET_ADVANCED_CONFIG);
    await save(MSPCodes.MSP_SET_SENSOR_CONFIG);
    await save(MSPCodes.MSP_SET_ARMING_CONFIG);
    await save(MSPCodes.MSP_SET_SENSOR_ALIGNMENT);
    await save(MSPCodes.MSP_SET_BOARD_ALIGNMENT_CONFIG);
    await save(MSPCodes.MSP2_WING_SET_BOARD_MOUNT_TRIM);
    await save(MSPCodes.MSP_SET_ACC_TRIM);
    await save(MSPCodes.MSP_SET_SERIAL_CONFIG);
    await save(MSPCodes.MSP_SET_PILOT_CONFIG);
    await save(MSPCodes.MSP_SET_FLIGHT_STATS);

    await MSP.promise(MSPCodes.MSP_EEPROM_WRITE);
    GUI.log($i18n.t("eepromSaved"));

    MSP.send_message(MSPCodes.MSP_SET_REBOOT);
    GUI.log($i18n.t("deviceRebooting"));
    reinitialiseConnection();
  }

  export async function onRevert() {
    const snapshot = $state.snapshot(initialState);

    Object.assign(FC.CONFIG, {
      name: snapshot.CONFIG.name,
      accelerometerTrims: snapshot.CONFIG.accelerometerTrims,
    });
    Object.assign(FC.PILOT_CONFIG, snapshot.PILOT_CONFIG);
    Object.assign(FC.FLIGHT_STATS, snapshot.FLIGHT_STATS);
    FC.FEATURE_CONFIG.features.bitfield = snapshot.FEATURE_CONFIG.bitfield;
    Object.assign(FC.ADVANCED_CONFIG, snapshot.ADVANCED_CONFIG);
    Object.assign(FC.SENSOR_CONFIG, snapshot.SENSOR_CONFIG);
    FC.ARMING_CONFIG.wiggle.READY = snapshot.ARMING_CONFIG.wiggle_ready;
    Object.assign(FC.BOARD_ALIGNMENT_CONFIG, snapshot.BOARD_ALIGNMENT_CONFIG);
    Object.assign(FC.BOARD_MOUNT_TRIM, snapshot.BOARD_MOUNT_TRIM);
    Object.assign(FC.SENSOR_ALIGNMENT, snapshot.SENSOR_ALIGNMENT);
    FC.SERIAL_CONFIG.ports.forEach((port, i) =>
      Object.assign(port, snapshot.SERIAL_CONFIG.ports[i]),
    );
    if (FC.BASE_MODE_CONFIG.hasBaseMode) {
      Object.assign(FC.BASE_MODE_CONFIG, snapshot.BASE_MODE_CONFIG);
    }

    updateTabList(FC.FEATURE_CONFIG.features);
    boardAlignmentRef?.cleanup();
  }

  export function isDirty() {
    return dirty;
  }

  function onClickHelp() {
    window.open(getTabHelpURL("tabConfiguration"), "_system");
  }
</script>

{#snippet header()}
  <h1>{$i18n.t("tabConfiguration")}</h1>
  <div class="grow"></div>
  <button class="btn help-btn" onclick={onClickHelp}>
    {$i18n.t("buttonHelp")}
  </button>
{/snippet}

{#snippet toolbar()}
  <button class="btn" onclick={onRevert}>{$i18n.t("buttonRevert")}</button>
  <button class="btn" onclick={onSave}>{$i18n.t("buttonSaveReboot")}</button>
{/snippet}

<Page {header} {loading} toolbar={showToolbar && toolbar}>
  <div class="grid">
    <div class="column">
      <Section label="configurationPersonalization">
        <Field id="craft-name" label="craftName">
          <input
            id="craft-name"
            type="text"
            maxlength="32"
            bind:value={FC.CONFIG.name}
          />
        </Field>
        <Field
          id="model-id"
          label="configuration.personalisation.model_id.label"
        >
          <NumberInput
            id="model-id"
            bind:value={FC.PILOT_CONFIG.model_id}
            min={0}
            max={99}
            step={1}
          />
        </Field>
      </Section>

      <Section label="configuration.flight_stats.heading">
        <Field
          id="enable-flight-stats"
          label="configuration.flight_stats.enable.label"
        >
          <Switch
            id="enable-flight-stats"
            checked={flightStatsEnabled}
            onchange={(e) => onFlightStatsEnabledChange(e.target.checked)}
          />
        </Field>
        {#if flightStatsEnabled}
          <Field
            id="min-armed-time"
            label="configuration.flight_stats.min_armed_time.label"
            unit="s"
          >
            {#snippet tooltip()}
              <Tooltip help="configuration.flight_stats.min_armed_time.help" />
            {/snippet}
            <NumberInput
              id="min-armed-time"
              bind:value={FC.FLIGHT_STATS.stats_min_armed_time_s}
              min={0}
              max={99}
              step={1}
            />
          </Field>
          <div class="flight-stats-display">
            <table>
              <tbody>
                <tr>
                  <th
                    >{$i18n.t(
                      "configuration.flight_stats.flight_count.label",
                    )}</th
                  >
                  <td>{FC.FLIGHT_STATS.stats_total_flights}</td>
                </tr>
                <tr>
                  <th
                    >{$i18n.t(
                      "configuration.flight_stats.flight_time.label",
                    )}</th
                  >
                  <td>{flightStats.getDuration()}</td>
                </tr>
                <tr>
                  <th>{$i18n.t("configuration.flight_stats.distance.label")}</th
                  >
                  <td
                    >{FC.FLIGHT_STATS.stats_total_dist_m.toLocaleString()} m</td
                  >
                </tr>
              </tbody>
            </table>
            <div class="grow"></div>
            <button class="btn" onclick={onResetFlightStats}>
              {$i18n.t("configuration.flight_stats.reset.label")}
            </button>
          </div>
        {/if}
      </Section>

      <Section label="configurationSystem">
        <Field id="gyro-frequency" label="configurationGyroSyncDenom">
          <input id="gyro-frequency" type="text" readonly value={gyroLabel} />
        </Field>
        <Field id="pid-denom" label="configurationPidProcessDenom">
          {#snippet tooltip()}
            <Tooltip help="configurationPidProcessDenomHelp" />
          {/snippet}
          <Select
            id="pid-denom"
            bind:value={FC.ADVANCED_CONFIG.pid_process_denom}
            options={pidOptions}
          />
        </Field>
        <Field id="acc-hardware" label="configurationAccHardware">
          {#snippet tooltip()}
            <Tooltip help="configurationAccHardwareHelp" />
          {/snippet}
          <Switch
            id="acc-hardware"
            bind:checked={
              () => FC.SENSOR_CONFIG.acc_hardware !== 1,
              (v) => (FC.SENSOR_CONFIG.acc_hardware = v ? 0 : 1)
            }
          />
        </Field>
        <Field id="baro-hardware" label="configurationBaroHardware">
          {#snippet tooltip()}
            <Tooltip help="configurationBaroHardwareHelp" />
          {/snippet}
          <Switch
            id="baro-hardware"
            bind:checked={
              () => FC.SENSOR_CONFIG.baro_hardware !== 1,
              (v) => (FC.SENSOR_CONFIG.baro_hardware = v ? 0 : 1)
            }
          />
        </Field>
        <Field id="mag-hardware" label="configurationMagHardware">
          {#snippet tooltip()}
            <Tooltip help="configurationMagHardwareHelp" />
          {/snippet}
          <Switch
            id="mag-hardware"
            bind:checked={
              () => FC.SENSOR_CONFIG.mag_hardware !== 1,
              (v) => (FC.SENSOR_CONFIG.mag_hardware = v ? 0 : 1)
            }
          />
        </Field>
        <Field id="wiggle-ready" label="configurationWiggleReady">
          {#snippet tooltip()}
            <Tooltip help="configurationWiggleReadyHelp" />
          {/snippet}
          <Switch
            id="wiggle-ready"
            bind:checked={FC.ARMING_CONFIG.wiggle.READY}
          />
        </Field>
      </Section>

      {#if FC.BASE_MODE_CONFIG.hasBaseMode}
        <Section label="configurationBaseMode">
          <Field id="rate-default" label="configurationRateDefault">
            {#snippet tooltip()}
              <Tooltip help="configurationRateDefaultHelp" />
            {/snippet}
            <Switch
              id="rate-default"
              bind:checked={
                () => FC.BASE_MODE_CONFIG.rate_default === 1,
                (v) => (FC.BASE_MODE_CONFIG.rate_default = v ? 1 : 0)
              }
            />
          </Field>
          <Field id="flap-channel" label="configurationFlapChannel">
            {#snippet tooltip()}
              <Tooltip help="configurationFlapChannelHelp" />
            {/snippet}
            <Select
              id="flap-channel"
              bind:value={FC.BASE_MODE_CONFIG.flap_channel}
              options={flapChannelOptions}
            />
          </Field>
          <Field id="flap-retracted" label="configurationFlapRetracted">
            {#snippet tooltip()}
              <Tooltip help="configurationFlapRetractedHelp" />
            {/snippet}
            <NumberInput
              id="flap-retracted"
              bind:value={FC.BASE_MODE_CONFIG.flap_retracted}
              min={-100}
              max={100}
              step={1}
            />
          </Field>
          <Field id="flap-threshold" label="configurationFlapThreshold">
            {#snippet tooltip()}
              <Tooltip help="configurationFlapThresholdHelp" />
            {/snippet}
            <NumberInput
              id="flap-threshold"
              bind:value={FC.BASE_MODE_CONFIG.flap_threshold}
              min={FLAP_THRESHOLD_MIN}
              max={FLAP_THRESHOLD_MAX}
              step={1}
            />
          </Field>
        </Section>
      {/if}

      <Section>
        {#snippet header()}
          <div class="section-header">
            <span class="title">{$i18n.t("configurationFeatures")}</span>
            <div class="grow"></div>
            <HelpIcon>
              <!-- eslint-disable-next-line svelte/no-at-html-tags -->
              {@html $i18n.t("configurationFeaturesHelp")}
            </HelpIcon>
          </div>
        {/snippet}
        <div class="features">
          {#each otherFeatures as name (name)}
            <div class="feature-row">
              <Switch
                id={`feature-${name}`}
                checked={FC.FEATURE_CONFIG.features.isEnabled(name)}
                onchange={(e) => {
                  FC.FEATURE_CONFIG.features.setFeature(name, e.target.checked);
                  onFeatureChange();
                }}
              />
              <label for={`feature-${name}`} class="feature-info">
                <span class="feature-name">{name}</span>
                <span class="feature-desc">{$i18n.t(`feature_${name}`)}</span>
              </label>
              {#if $i18n.exists(`featureTip_${name}`)}
                <HelpIcon>
                  <!-- eslint-disable-next-line svelte/no-at-html-tags -->
                  {@html $i18n.t(`featureTip_${name}`)}
                </HelpIcon>
              {/if}
            </div>
          {/each}
        </div>
      </Section>
    </div>

    <div class="column">
      <Section>
        {#snippet header()}
          <div class="section-header">
            <span class="title">{$i18n.t("configurationSerialPorts")}</span>
            <div class="grow"></div>
            <HelpIcon>{$i18n.t("configurationSerialPortsHelp")}</HelpIcon>
          </div>
        {/snippet}
        <SerialPorts />
      </Section>

      <Section>
        {#snippet header()}
          <div class="section-header">
            <span class="title">{$i18n.t("configurationBoardAlignment")}</span>
            <div class="grow"></div>
            <HelpIcon>{$i18n.t("configurationBoardAlignmentHelp")}</HelpIcon>
          </div>
        {/snippet}
        <BoardAlignment
          bind:this={boardAlignmentRef}
          magHardwareEnabled={FC.SENSOR_CONFIG.mag_hardware !== 1}
          onDirty={markDirty}
          onModelPollingPausedChange={(paused) => (modelPollingPaused = paused)}
        />
      </Section>

      {#if FC.SENSOR_CONFIG.acc_hardware !== 1}
        <Section>
          {#snippet header()}
            <div class="section-header">
              <span class="title">{$i18n.t("configurationAccelTrims")}</span>
              <div class="grow"></div>
              <HelpIcon>{$i18n.t("configurationAccelTrimsHelp")}</HelpIcon>
            </div>
          {/snippet}
          <Field id="acc-trim-roll" label="configurationAccelTrimRoll">
            {#snippet tooltip()}
              <Tooltip help="configurationAccelRollTrimHelp" />
            {/snippet}
            <NumberInput
              id="acc-trim-roll"
              bind:value={FC.CONFIG.accelerometerTrims[1]}
              min={-300}
              max={300}
              step={1}
            />
          </Field>
          <Field id="acc-trim-pitch" label="configurationAccelTrimPitch">
            {#snippet tooltip()}
              <Tooltip help="configurationAccelPitchTrimHelp" />
            {/snippet}
            <NumberInput
              id="acc-trim-pitch"
              bind:value={FC.CONFIG.accelerometerTrims[0]}
              min={-300}
              max={300}
              step={1}
            />
          </Field>
        </Section>
      {/if}

      <div class="model-box">
        <Model bind:this={modelRef} />
        <button class="reset" onclick={onResetYaw}>
          {$i18n.t("statusButtonResetZaxisValue", { 1: yawFix })}
        </button>
      </div>
    </div>
  </div>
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
    min-width: 60px;
  }

  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(360px, 1fr));
    column-gap: var(--section-gap);
  }

  .section-header {
    @extend %section-header;
    padding-right: 8px;
  }

  .title {
    padding-left: 8px;
    font-weight: 600;
  }

  input[type="text"] {
    width: 100%;
  }

  // The Select component has no <style> of its own, so Svelte's scoping
  // can't reach its internal <select> from here without :global(). Scoped
  // to .grid so this doesn't leak into <select> elements outside this tab.
  .grid :global(select) {
    height: 1.5rem;
    min-width: 120px;
    padding: 0 4px;
    border-radius: var(--radius-xs);
    border: 1px solid var(--color-border-soft);
    background-color: var(--color-input-bg);
    color: var(--color-text);
  }

  .flight-stats-display {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 32px;
    padding: 0 4px;

    table {
      font-size: 0.75rem;

      th {
        text-align: left;
        padding-right: 8px;
        color: var(--color-text-soft);
        font-weight: 600;
      }
    }
  }

  .features {
    padding: 4px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .feature-row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px;
    border-radius: var(--radius-xs);

    @media (hover: hover) {
      &:hover {
        background-color: var(--color-hover);
      }
    }
  }

  .feature-info {
    display: flex;
    flex-direction: column;
    flex-grow: 1;
    min-width: 0;
  }

  .feature-name {
    font-size: 0.75rem;
    font-weight: 600;
  }

  .feature-desc {
    font-size: 0.7rem;
    color: var(--color-text-soft);
  }

  .model-box {
    position: relative;
    height: 350px;
    margin-top: var(--section-gap);
    border-radius: var(--radius-sm);
    overflow: hidden;
    border: 1px solid var(--color-border);
  }

  .reset {
    @extend %button;
    position: absolute;
    top: 10px;
    right: 10px;
  }

  @media only screen and (max-width: 480px) {
    .grid {
      grid-template-columns: 1fr;
    }
  }
</style>

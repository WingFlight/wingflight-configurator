<script>
  import diff from "microdiff";
  import { onMount, onDestroy } from "svelte";

  import { FC } from "@/js/fc.svelte.js";
  import { baseModeWriteRefused } from "@/js/BaseMode.js";
  import { i18n } from "@/js/i18n.js";
  import { MSPCodes } from "@/js/msp/MSPCodes.js";
  import { getTabHelpURL } from "@/js/help";
  import { CONFIGURATOR } from "@/js/configurator.svelte.js";

  import Page from "@/components/Page.svelte";
  import Select from "@/components/Select.svelte";

  import EffectivePidGains from "./EffectivePidGains.svelte";
  import PidGains from "./PidGains.svelte";
  import PidSettings from "./PidSettings.svelte";
  import PidBandwidth from "./PidBandwidth.svelte";
  import GainCurves from "./GainCurves.svelte";
  import LevelingSettings from "./LevelingSettings.svelte";
  import TrainerSettings from "./TrainerSettings.svelte";
  import MasterGains from "./MasterGains.svelte";
  import AxisFeel from "./AxisFeel.svelte";

  let loading = $state(true);
  let initialState = $state(null);
  let mountedProfile;
  let pollerInterval;
  let runtimeGainsSupported = true;

  let copyDialogEl;
  let resetDialogEl;
  let profileChangeDialogEl;
  let profileChangeDialogOpen = $state(false);
  let copyDestination = $state(0);

  function snapshotState() {
    return $state.snapshot({
      PIDS: FC.PIDS,
      PID_PROFILE: FC.PID_PROFILE,
      BASE_MODE_CONFIG: {
        gyro_authority: FC.BASE_MODE_CONFIG.gyro_authority,
        iterm_stick_limit: FC.BASE_MODE_CONFIG.iterm_stick_limit,
        damped_lock: FC.BASE_MODE_CONFIG.damped_lock,
        damped_lock_leak_time: FC.BASE_MODE_CONFIG.damped_lock_leak_time,
        damped_lock_deadband: FC.BASE_MODE_CONFIG.damped_lock_deadband,
        damped_lock_relax_time: FC.BASE_MODE_CONFIG.damped_lock_relax_time,
        rate_mode: FC.BASE_MODE_CONFIG.rate_mode,
        damped_stick_rate: FC.BASE_MODE_CONFIG.damped_stick_rate,
      },
    });
  }

  let changes = $derived.by(() => {
    if (!initialState) {
      return [];
    }

    return diff(initialState, snapshotState());
  });

  let dirty = $derived(changes.length > 0);
  let baseModeDirty = $derived(
    changes.some((change) => change.path[0] === "BASE_MODE_CONFIG"),
  );
  let showToolbar = $derived(!loading && dirty);

  let pidWarning = $derived.by(() => {
    if (FC.PID_PROFILE.pid_mode === 0) {
      return "profilesPIDModeZeroWarning";
    }
    if (FC.PID_PROFILE.pid_mode !== 1) {
      return "profilesPIDModeCustomWarning";
    }
    return null;
  });

  let showPidBoxes = $derived(FC.PID_PROFILE.pid_mode === 1);
  let showExpertSettings = $derived(showPidBoxes && CONFIGURATOR.expertMode);

  // Use configured assignments, not the live switch state.
  let configuredModes = $derived.by(() => {
    const ids = [];
    FC.MODE_RANGES.forEach((entry, index) => {
      const extra = FC.MODE_RANGES_EXTRA[index];
      const linked = extra?.id === entry.id && extra.linkedTo > 0;
      if (entry.range.start < entry.range.end || linked) ids.push(entry.id);
    });
    return new Set(
      FC.AUX_CONFIG.filter((_, index) =>
        ids.includes(FC.AUX_CONFIG_IDS[index]),
      ),
    );
  });

  let profileTabs = $derived(
    Array.from({ length: FC.CONFIG.numProfiles }, (_, i) => i),
  );

  let copyDestinationOptions = $derived(
    profileTabs
      .filter((i) => i !== FC.CONFIG.profile)
      .map((i) => ({ value: i, label: $i18n.t(`profilesSubTab${i + 1}`) })),
  );

  async function updateRuntimeGains() {
    if (!runtimeGainsSupported) {
      return;
    }

    const response = await MSP.promise(MSPCodes.MSP2_WING_EFFECTIVE_PID_GAINS);
    if (!response || response.length === 0) {
      runtimeGainsSupported = false;
      FC.PID_RUNTIME_GAINS = null;
    }
  }

  onMount(async () => {
    await MSP.promise(MSPCodes.MSP_STATUS);
    await MSP.promise(MSPCodes.MSP_RC);
    await MSP.promise(MSPCodes.MSP_FEATURE_CONFIG);
    await MSP.promise(MSPCodes.MSP_PID_TUNING);
    await MSP.promise(MSPCodes.MSP_PID_PROFILE);
    await MSP.promise(MSPCodes.MSP2_WING_BASE_MODE_CONFIG);
    await MSP.promise(MSPCodes.MSP_BOXIDS);
    await MSP.promise(MSPCodes.MSP_BOXNAMES);
    await MSP.promise(MSPCodes.MSP_MODE_RANGES);
    await MSP.promise(MSPCodes.MSP_MODE_RANGES_EXTRA);
    await MSP.promise(MSPCodes.MSP_ADJUSTMENT_RANGES);
    await MSP.promise(MSPCodes.MSP_GAIN_CURVES);
    await updateRuntimeGains();
    await MSP.promise(MSPCodes.MSP_SENSOR_CONFIG);
    await MSP.promise(MSPCodes.MSP_BATTERY_CONFIG);

    mountedProfile = FC.CONFIG.profile;
    initialState = snapshotState();
    loading = false;

    pollerInterval = setInterval(async () => {
      await MSP.promise(MSPCodes.MSP_STATUS);
      await MSP.promise(MSPCodes.MSP_RC);
      await updateRuntimeGains();

      if (FC.CONFIG.profile !== mountedProfile) {
        mountedProfile = FC.CONFIG.profile;

        if (dirty) {
          if (!profileChangeDialogOpen) {
            profileChangeDialogOpen = true;
            profileChangeDialogEl.showModal();
          }
        } else {
          GUI.tab_switch_reload();
        }
      }
    }, 250);
  });

  onDestroy(() => {
    clearInterval(pollerInterval);
  });

  function activateProfile(index) {
    FC.CONFIG.profile = index;
    MSP.promise(MSPCodes.MSP_SELECT_SETTING, [index]).then(() => {
      GUI.log($i18n.t("profilesActivateProfile", { 1: index + 1 }));
      GUI.tab_switch_reload();
    });
  }

  function onClickProfileTab(index) {
    if (index === FC.CONFIG.profile) {
      return;
    }
    GUI.tab_switch_allowed(() => activateProfile(index));
  }

  function onConfirmProfileChange() {
    profileChangeDialogEl.close();
    profileChangeDialogOpen = false;
    GUI.tab_switch_reload();
  }

  function onClickCopyProfile() {
    if (dirty) {
      return;
    }
    copyDestination = copyDestinationOptions[0]?.value ?? 0;
    copyDialogEl.showModal();
  }

  async function onConfirmCopyProfile() {
    FC.COPY_PROFILE.type = 0;
    FC.COPY_PROFILE.dstProfile = copyDestination;
    FC.COPY_PROFILE.srcProfile = FC.CONFIG.profile;

    await MSP.promise(
      MSPCodes.MSP_COPY_PROFILE,
      mspHelper.crunch(MSPCodes.MSP_COPY_PROFILE),
    );
    await MSP.promise(MSPCodes.MSP_EEPROM_WRITE);
    GUI.log($i18n.t("eepromSaved"));
    copyDialogEl.close();
  }

  function onClickResetProfile() {
    resetDialogEl.showModal();
  }

  async function onConfirmResetProfile() {
    await MSP.promise(MSPCodes.MSP_SET_RESET_CURR_PID);
    GUI.log($i18n.t("profilesResetProfile"));
    await MSP.promise(MSPCodes.MSP_EEPROM_WRITE);
    GUI.log($i18n.t("eepromSaved"));
    resetDialogEl.close();
    GUI.tab_switch_reload();
  }

  function onClickHelp() {
    window.open(getTabHelpURL("tabProfiles"), "_system");
  }

  export async function onSave() {
    // The firmware refuses the base mode write while armed, so keep it ahead
    // of the other writes and stop before EEPROM_WRITE if it is refused.
    if (FC.BASE_MODE_CONFIG.hasBaseMode && baseModeDirty) {
      const response = await MSP.promise(
        MSPCodes.MSP2_WING_SET_BASE_MODE_CONFIG,
        mspHelper.crunch(MSPCodes.MSP2_WING_SET_BASE_MODE_CONFIG),
      );
      if (baseModeWriteRefused(response)) {
        GUI.log($i18n.t("baseModeSaveRefused"));
        return;
      }
    }
    await MSP.promise(
      MSPCodes.MSP_SET_PID_TUNING,
      mspHelper.crunch(MSPCodes.MSP_SET_PID_TUNING),
    );
    await MSP.promise(
      MSPCodes.MSP_SET_PID_PROFILE,
      mspHelper.crunch(MSPCodes.MSP_SET_PID_PROFILE),
    );
    await MSP.promise(MSPCodes.MSP_EEPROM_WRITE);
    GUI.log($i18n.t("eepromSaved"));

    initialState = snapshotState();
  }

  export async function onRevert() {
    FC.PIDS.forEach((axis, i) => Object.assign(axis, initialState.PIDS[i]));
    Object.assign(FC.PID_PROFILE, initialState.PID_PROFILE);
    if (FC.BASE_MODE_CONFIG.hasBaseMode) {
      FC.BASE_MODE_CONFIG.gyro_authority = [
        ...initialState.BASE_MODE_CONFIG.gyro_authority,
      ];
      FC.BASE_MODE_CONFIG.iterm_stick_limit = [
        ...initialState.BASE_MODE_CONFIG.iterm_stick_limit,
      ];
      for (const key of [
        "damped_lock",
        "damped_lock_leak_time",
        "damped_lock_deadband",
        "damped_lock_relax_time",
      ]) {
        FC.BASE_MODE_CONFIG[key] = initialState.BASE_MODE_CONFIG[key];
      }
      FC.BASE_MODE_CONFIG.rate_mode = [
        ...initialState.BASE_MODE_CONFIG.rate_mode,
      ];
      FC.BASE_MODE_CONFIG.damped_stick_rate = [
        ...initialState.BASE_MODE_CONFIG.damped_stick_rate,
      ];
    }
  }

  export function isDirty() {
    return dirty;
  }
</script>

{#snippet header()}
  <h1>{$i18n.t("tabProfiles")}</h1>
  <div class="grow"></div>
  <button class="btn" disabled={dirty} onclick={onClickCopyProfile}>
    {$i18n.t("profilesCopyProfile")}
  </button>
  <button class="btn" onclick={onClickResetProfile}>
    {$i18n.t("profilesResetProfile")}
  </button>
  <button class="btn help-btn" onclick={onClickHelp}>
    {$i18n.t("buttonHelp")}
  </button>
{/snippet}

{#snippet toolbar()}
  <button class="btn" onclick={onRevert}>{$i18n.t("buttonRevert")}</button>
  <button class="btn" onclick={onSave}>{$i18n.t("buttonSave")}</button>
{/snippet}

<Page {header} {loading} toolbar={showToolbar && toolbar}>
  <div class="profile-tabs">
    {#each profileTabs as index (index)}
      <button
        class={["profile-tab", index === FC.CONFIG.profile && "active"]}
        onclick={() => onClickProfileTab(index)}
        aria-label={$i18n.t(`profilesSubTab${index + 1}`)}
      >
        <span class="tab-label-full">
          {$i18n.t(`profilesSubTab${index + 1}`)}
        </span>
        <span class="tab-label-short" aria-hidden="true">#{index + 1}</span>
      </button>
    {/each}
  </div>

  {#if pidWarning}
    <div class="note">
      <!-- eslint-disable-next-line svelte/no-at-html-tags -->
      <p>{@html $i18n.t(pidWarning)}</p>
    </div>
  {/if}

  <div class="content">
    <div>
      {#if showPidBoxes}
        <EffectivePidGains saved={initialState} />
        <PidGains />
        <MasterGains />
        {#if FC.BASE_MODE_CONFIG.hasBaseMode}
          <AxisFeel />
        {/if}
      {/if}
      {#if configuredModes.has("TRAINER")}
        <TrainerSettings />
      {/if}
      <LevelingSettings {configuredModes} />
    </div>
    <!-- Expert Mode panels sit below the main ones rather than in a side
         column, so Flight Feel keeps the full width for its guide. -->
    {#if showExpertSettings}
      <div class="expert-settings">
        <div>
          <GainCurves profile={FC.PID_PROFILE} throttle />
          <PidBandwidth />
        </div>
        <div>
          <PidSettings />
        </div>
      </div>
    {/if}
  </div>
</Page>

<dialog bind:this={copyDialogEl}>
  <h3>{$i18n.t("dialogCopyProfileTitle")}</h3>
  <div class="content">
    <!-- eslint-disable-next-line svelte/no-at-html-tags -->
    <p>{@html $i18n.t("dialogCopyProfileNote")}</p>
    <div class="field-row">
      <span>{$i18n.t("dialogCopyProfileText")}</span>
      <Select bind:value={copyDestination} options={copyDestinationOptions} />
    </div>
  </div>
  <div class="buttons">
    <button class="btn" onclick={onConfirmCopyProfile}>
      {$i18n.t("dialogCopyProfileConfirm")}
    </button>
    <button class="btn" onclick={() => copyDialogEl.close()}>
      {$i18n.t("dialogCopyProfileClose")}
    </button>
  </div>
</dialog>

<dialog bind:this={resetDialogEl}>
  <h3>{$i18n.t("dialogResetProfileTitle")}</h3>
  <div class="content">
    <!-- eslint-disable-next-line svelte/no-at-html-tags -->
    <p>{@html $i18n.t("dialogResetProfileNote")}</p>
  </div>
  <div class="buttons">
    <button class="btn" onclick={onConfirmResetProfile}>
      {$i18n.t("dialogResetProfileConfirm")}
    </button>
    <button class="btn" onclick={() => resetDialogEl.close()}>
      {$i18n.t("dialogResetProfileClose")}
    </button>
  </div>
</dialog>

<dialog
  bind:this={profileChangeDialogEl}
  onclose={() => (profileChangeDialogOpen = false)}
>
  <!-- eslint-disable-next-line svelte/no-at-html-tags -->
  <h3>{@html $i18n.t("dialogProfileChangeTitle")}</h3>
  <div class="content">
    <!-- eslint-disable-next-line svelte/no-at-html-tags -->
    <p>{@html $i18n.t("dialogProfileChangeNote")}</p>
  </div>
  <div class="buttons">
    <button class="btn" onclick={onConfirmProfileChange}>
      {$i18n.t("dialogProfileChangeConfirm")}
    </button>
  </div>
</dialog>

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

  .profile-tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 2px;
    margin-top: var(--section-gap);
    margin-bottom: var(--section-gap);
  }

  .profile-tab {
    @extend %button;
    padding: 0 14px;

    &.active {
      color: var(--color-text-inverse, #000);
      background-color: var(--color-accent, var(--accent));
    }
  }

  .tab-label-short {
    display: none;
  }

  // 820px, not the usual 480px phone breakpoint: this needs to switch in
  // step with PidGains.svelte/EffectivePidGains.svelte's table transpose
  // below (~800px is where Effective PID Gains' desktop table stops
  // needing its own horizontal scroll - see the .content comment further
  // down). Otherwise the tabs go compact well after the tables already
  // have, which reads as inconsistent on the same page.
  @media only screen and (max-width: 820px) {
    .profile-tab {
      padding: 0 10px;
    }

    .tab-label-full {
      display: none;
    }

    .tab-label-short {
      display: inline;
    }
  }

  .note {
    margin-bottom: var(--section-gap);
    padding: 8px 12px;
    border-radius: var(--radius-sm);

    color: var(--color-text);
    background-color: var(--color-surface);
    border: 1px solid var(--color-border-accent);
  }

  // One column at every width: the PID tables need real room (the widest,
  // Effective PID Gains, wants ~800px before its own horizontal scroll goes
  // away) and Flight Feel uses the space beside its table for its guide, so
  // the Expert Mode panels go below rather than in a side column.
  .content {
    display: grid;
    grid-template-columns: 1fr;
    column-gap: var(--section-gap);

    // Same reasoning as Page.svelte's main: without this, a grid item's
    // default overflow:visible sizes it to fit its widest descendant (the
    // 760px-min-width Effective PID Gains table), inflating this whole
    // column - and the page along with it - instead of letting that
    // table's own overflow-x:auto box handle its overflow locally.
    > div {
      min-width: 0;
    }
  }

  // Expert Mode panels (Gain Curves, PID Bandwidth, PID Controller
  // Settings) in two columns below the main panels once there is room.
  .expert-settings {
    display: grid;
    grid-template-columns: 1fr;
    column-gap: var(--section-gap);

    > div {
      min-width: 0;
    }
  }

  @media only screen and (min-width: 1100px) {
    .expert-settings {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    }
  }

  dialog {
    width: 32em;
    border-radius: var(--radius-lg);
  }

  dialog .buttons {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 1.5em;
  }

  dialog h3 {
    margin-bottom: 0.5em;
  }

  .field-row {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 12px;
  }

  @media only screen and (max-width: 480px) {
    .content {
      grid-template-columns: 1fr;
      row-gap: 0;
    }
  }
</style>

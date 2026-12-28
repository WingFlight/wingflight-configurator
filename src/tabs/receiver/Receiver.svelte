<script>
  import diff from "microdiff";
  import { mount, onMount, onDestroy, unmount } from "svelte";
  import { SvelteURL } from "svelte/reactivity";
  import { slide } from "svelte/transition";

  import { i18n } from "@/js/i18n.js";
  import { FC } from "@/js/fc.svelte.js";
  import { Features } from "@/js/features.svelte";
  import { DarkTheme } from "@/js/DarkTheme.js";
  import { windowWatcherUtil } from "@/js/utils/window_watchers.js";

  import ModelPreview from "./ModelPreview.svelte";
  import Page from "@/components/Page.svelte";
  import Section from "@/components/Section.svelte";
  import SubSection from "@/components/SubSection.svelte";
  import Field from "@/components/Field.svelte";
  import Switch from "@/components/Switch.svelte";
  import Tooltip from "@/components/Tooltip.svelte";
  import HelpIcon from "@/components/HelpIcon.svelte";
  import ChannelRange from "./ChannelRange.svelte";
  import ThrottleMode from "./ThrottleMode.svelte";
  import ReceiverVoting from "./ReceiverVoting.svelte";
  import ReceiverType from "./ReceiverType.svelte";
  import RxWiringDetectWizard from "./RxWiringDetectWizard.svelte";
  import TelemetrySettings from "./TelemetrySettings.svelte";
  import TelemetrySensors from "./TelemetrySensors/TelemetrySensors.svelte";
  import ChannelAssignment from "./ChannelAssignment/ChannelAssignment.svelte";
  import {
    TelemetryType,
    RX_PROTOCOLS,
    EXTERNAL_TELEMETRY_PROTOCOLS,
  } from "./protocols.js";
  import {
    RX_INPUT_BACKUP_COUNT,
    RX_INPUT_BACKUP_PROVIDER_NAMES,
    RX_INPUT_BACKUP_PROVIDER_FPORT2,
    hasRxInputBackupPort,
  } from "@/js/RxInputBackup.js";

  let loading = $state(true);
  // $state, not a plain let: `changes` below reads this inside an early
  // return (`if (!initialState) return [];`) that touches nothing else
  // reactive. A plain variable's reassignment isn't a tracked dependency in
  // runes mode, so if `changes` is ever first evaluated before onMount sets
  // this, its $derived.by would memoize at [] permanently - reassigning
  // initialState later wouldn't be a change any tracked dependency saw, so
  // it would never recompute again regardless of later edits. $state makes
  // the assignment itself a tracked dependency.
  let initialState = $state();
  let sensorUpdateTimer;
  let backupRxPollerTimer;
  let armedPollerTimer;
  let reverseFlightPollerTimer;
  let pollersStopped = false;
  let receiverTypeRef;

  let backupWizardDisabled = $state(false);
  let backupWizardInstance = null;

  function closeBackupWizard() {
    if (!backupWizardInstance) return;
    const instance = backupWizardInstance;
    backupWizardInstance = null;
    unmount(instance);
  }

  // index: which backup receiver (0 = Backup 1) the wizard drives. One wizard
  // at a time - it is a modal dialog, and the firmware runs one trial at a time.
  function onClickDetectBackupWiring(index) {
    closeBackupWizard();

    const config = FC.RX_INPUT_BACKUP_CONFIG.ports[index];

    // See ReceiverType.svelte's onClickDetectWiring() for why this is
    // snapshotted and conditionally restored on close.
    const before = {
      inverted: config.inverted,
      halfDuplex: config.halfDuplex,
      pinSwap: config.pinSwap,
    };
    let applied = false;
    let saved = false;

    backupWizardInstance = mount(RxWiringDetectWizard, {
      target: document.body,
      props: {
        mspCode: MSPCodes.MSP2_WING_RX_INPUT_BACKUP_TRIAL,
        trialIndex: index,
        titleKey: "receiverBackupWiringDetectWizardTitle",
        titleArgs: [index + 1],
        onDetected: (inverted, halfDuplex, pinSwap) => {
          applied = true;
          config.inverted = inverted;
          config.halfDuplex = halfDuplex;
          config.pinSwap = pinSwap;
        },
        onButtonDisabled: (v) => (backupWizardDisabled = v),
        onClose: () => {
          if (applied && !saved) {
            config.inverted = before.inverted;
            config.halfDuplex = before.halfDuplex;
            config.pinSwap = before.pinSwap;
          }
          closeBackupWizard();
        },
        onSaveRequested: () => {
          saved = true;
          onSave();
        },
      },
    });
  }

  function snapshotState() {
    return $state.snapshot({
      RC_MAP: FC.RC_MAP,
      RSSI_CONFIG: FC.RSSI_CONFIG,
      RC_CONFIG: FC.RC_CONFIG,
      RX_CONFIG: FC.RX_CONFIG,
      TELEMETRY_CONFIG: FC.TELEMETRY_CONFIG,
      RX_INPUT_BACKUP_CONFIG: FC.RX_INPUT_BACKUP_CONFIG,
      REVERSE_FLIGHT_CONFIG: FC.REVERSE_FLIGHT_CONFIG,
      features: FC.FEATURE_CONFIG.features.bitfield,
    });
  }

  let changes = $derived.by(() => {
    if (!initialState) {
      return [];
    }

    return diff(initialState, snapshotState());
  });

  onMount(async () => {
    await MSP.promise(MSPCodes.MSP_STATUS);
    await MSP.promise(MSPCodes.MSP_FEATURE_CONFIG);
    await MSP.promise(MSPCodes.MSP_RX_CONFIG);
    await MSP.promise(MSPCodes.MSP_RX_MAP);
    await MSP.promise(MSPCodes.MSP_RC_CONFIG);
    await MSP.promise(MSPCodes.MSP_RC_TUNING);
    await MSP.promise(MSPCodes.MSP_RSSI_CONFIG);
    await MSP.promise(MSPCodes.MSP_SERIAL_CONFIG);
    await MSP.promise(MSPCodes.MSP_TELEMETRY_CONFIG);
    await MSP.promise(MSPCodes.MSP_RC);
    // Bidirectional (4D) throttle. The helper leaves REVERSE_FLIGHT_CONFIG null on
    // firmware that doesn't answer the message, which hides the section.
    // TODO: gate on the API version that brings it once its constant exists.
    FC.REVERSE_FLIGHT_CONFIG = null;
    FC.REVERSE_FLIGHT_STATUS = null;
    await MSP.promise(MSPCodes.MSP2_WING_REVERSE_FLIGHT_CONFIG);
    if (FC.REVERSE_FLIGHT_CONFIG) {
      // for the "no RATE mode" warning
      await MSP.promise(MSPCodes.MSP_BOXIDS);
      await MSP.promise(MSPCodes.MSP_MODE_RANGES);
      await MSP.promise(MSPCodes.MSP_MODE_RANGES_EXTRA);
    }

    initialState = snapshotState();
    loading = false;

    // Self-rescheduling (setTimeout that re-arms only after the previous
    // round finishes), not setInterval with an async body. setInterval fires
    // on a fixed wall-clock schedule regardless of whether the previous
    // callback's awaits have resolved - on a real (non-instant) serial link
    // 3 sequential MSP round-trips can exceed even a 25ms period, so ticks
    // start overlapping and each overlap opens a fresh in-flight request for
    // a different MSP code (MSP.send_message only dedupes a second request
    // for a code already queued, not different codes). The backlog of
    // concurrently outstanding requests then only grows, which is exactly
    // what was flooding the link on the ESC wiring wizard (Motors.svelte,
    // same shape, see its own fix) badly enough to starve its poll of ever
    // getting a timely response back. Same risk here for the RX wiring
    // wizard's poll, so the same fix.
    async function pollSensors() {
      if (pollersStopped) return;
      await MSP.promise(MSPCodes.MSP_RX_CHANNELS);
      await MSP.promise(MSPCodes.MSP_RC_COMMAND);
      await MSP.promise(MSPCodes.MSP_ANALOG);
      if (!pollersStopped) {
        sensorUpdateTimer = setTimeout(pollSensors, 25);
      }
    }
    pollSensors();

    if (hasBackupRxPort) {
      await MSP.promise(MSPCodes.MSP2_WING_RX_INPUT_BACKUP_CONFIG);
    }

    // Polled unconditionally, not just when hasBackupRxPort - mainLinkUp
    // (the primary RX's own live signal state) is shown in the Primary
    // Receiver box regardless of whether a backup port is configured at all; the
    // backup-specific fields just stay at their disabled/empty defaults when
    // it isn't.
    await MSP.promise(MSPCodes.MSP2_WING_RX_INPUT_BACKUP_STATUS);
    // 200ms rather than the 25ms main-channel poll above - this only needs to
    // look live for a status badge, not drive a hot loop always.
    async function pollBackupRx() {
      if (pollersStopped) return;
      await MSP.promise(MSPCodes.MSP2_WING_RX_INPUT_BACKUP_STATUS);
      if (!pollersStopped) {
        backupRxPollerTimer = setTimeout(pollBackupRx, 200);
      }
    }
    pollBackupRx();

    // Separate, slower poll for `armed` rather than folding it into the
    // 200ms poll above - see wingflight-configurator's own Motors.svelte fix
    // for why: piggybacking a status-only field onto an existing hot loop
    // risks queueing/contending with a wizard's own polling under real
    // (non-instant) serial traffic, which read there as the ESC wiring
    // wizard "hanging" even though the firmware's trial kept running fine.
    // Less traffic here (one MSP2_WING_RX_INPUT_BACKUP_STATUS call per
    // cycle, not three), but the same shaped risk, so the same fix.
    async function pollArmed() {
      if (pollersStopped) return;
      await MSP.promise(MSPCodes.MSP_STATUS);
      if (!pollersStopped) {
        armedPollerTimer = setTimeout(pollArmed, 1000);
      }
    }
    pollArmed();

    // Live stick position and reverse flight state for the Throttle Mode box.
    // Same self-rescheduling shape as the pollers above; only when the FC has it.
    async function pollReverseFlight() {
      if (pollersStopped || !FC.REVERSE_FLIGHT_CONFIG) return;
      await MSP.promise(MSPCodes.MSP2_WING_REVERSE_FLIGHT_STATUS);
      if (!pollersStopped) {
        reverseFlightPollerTimer = setTimeout(pollReverseFlight, 100);
      }
    }
    pollReverseFlight();

    // initialState is snapshotted above before this block runs, so re-snapshot
    // now that RX_INPUT_BACKUP_CONFIG has actually been fetched - otherwise
    // isDirty()/onRevert() would compare against the pre-fetch default values
    // for a tab that hadn't even loaded its own config yet.
    initialState = snapshotState();
  });

  onDestroy(() => {
    pollersStopped = true;
    clearTimeout(sensorUpdateTimer);
    clearTimeout(backupRxPollerTimer);
    clearTimeout(armedPollerTimer);
    clearTimeout(reverseFlightPollerTimer);
    receiverTypeRef?.cleanup();
    backupWizardInstance?.stop();
    closeBackupWizard();
  });

  export async function onSave() {
    function save(code) {
      return MSP.promise(code, mspHelper.crunch(code));
    }

    await save(MSPCodes.MSP_SET_RX_MAP);
    await save(MSPCodes.MSP_SET_RX_CONFIG);
    await save(MSPCodes.MSP_SET_RC_CONFIG);
    await save(MSPCodes.MSP_SET_RSSI_CONFIG);
    await save(MSPCodes.MSP_SET_TELEMETRY_CONFIG);
    await save(MSPCodes.MSP_SET_FEATURE_CONFIG);
    if (hasBackupRxPort) {
      await save(MSPCodes.MSP2_WING_SET_RX_INPUT_BACKUP_CONFIG);
    }
    if (FC.REVERSE_FLIGHT_CONFIG) {
      await save(MSPCodes.MSP2_WING_SET_REVERSE_FLIGHT_CONFIG);
    }

    await MSP.promise(MSPCodes.MSP_EEPROM_WRITE);
    GUI.log($i18n.t("eepromSaved"));
    MSP.send_message(MSPCodes.MSP_SET_REBOOT);
    GUI.log($i18n.t("deviceRebooting"));
    reinitialiseConnection();
  }

  export function onRevert() {
    Object.assign(FC.RC_MAP, initialState.RC_MAP);
    Object.assign(FC.RSSI_CONFIG, initialState.RSSI_CONFIG);
    Object.assign(FC.RC_CONFIG, initialState.RC_CONFIG);
    Object.assign(FC.RX_CONFIG, initialState.RX_CONFIG);
    Object.assign(FC.TELEMETRY_CONFIG, initialState.TELEMETRY_CONFIG);
    // A deep copy, not Object.assign of the nested `ports` array: initialState
    // is $state, so its array is a proxy, and sharing it with FC would make
    // later edits change the baseline too and hide them from the dirty diff.
    Object.assign(
      FC.RX_INPUT_BACKUP_CONFIG,
      $state.snapshot(initialState.RX_INPUT_BACKUP_CONFIG),
    );
    FC.REVERSE_FLIGHT_CONFIG = initialState.REVERSE_FLIGHT_CONFIG
      ? $state.snapshot(initialState.REVERSE_FLIGHT_CONFIG)
      : null;
    FC.FEATURE_CONFIG.features.bitfield = initialState.features;
    receiverTypeRef?.cleanup();
    backupWizardInstance?.stop();
    closeBackupWizard();
  }

  export function isDirty() {
    return changes.length > 0;
  }

  function onClickHelp() {
    window.open(getTabHelpURL("tabReceiver"), "_system");
  }

  let showBindButton = $derived(
    bit_check(
      FC.CONFIG.targetCapabilities,
      FC.TARGET_CAPABILITIES_FLAGS.SUPPORTS_RX_BIND,
    ),
  );

  // TODO: Check gui is nwjs
  let showSticksButton = $derived(FC.FEATURE_CONFIG.features.RX_MSP);

  let showToolbar = $derived(
    !loading && (changes.length > 0 || showSticksButton || showBindButton),
  );

  // Same pattern as esc_programming/state.svelte.js's own `armed` - both
  // wiring trials cycle live RX UART config, so this tab needs to refuse to
  // even open a Detect Wiring wizard while armed, on top of the firmware's
  // own ARMING_FLAG(ARMED) rejection.
  let armed = $derived(bit_check(FC.CONFIG.mode, FC.AUX_CONFIG.indexOf("ARM")));

  const SERIALRX_FUNCTION = 64;
  let hasSerialRxPort = $derived(
    FC.SERIAL_CONFIG.ports.some(
      (port) => port.functionMask & SERIALRX_FUNCTION,
    ),
  );

  // Backup receivers - see FUNCTION_RX_INPUT_BACKUP/FUNCTION_RX_INPUT_BACKUP2
  // in wingflight-firmware (js/RxInputBackup.js). No dedicated feature bit,
  // same as SERIALRX_FUNCTION above: the port assignment itself is the
  // enablement. One box per backup whose port is assigned.
  let backupPortAssigned = $derived(
    Array.from({ length: RX_INPUT_BACKUP_COUNT }, (_, index) =>
      hasRxInputBackupPort(FC.SERIAL_CONFIG.ports, index),
    ),
  );
  let hasBackupRxPort = $derived(backupPortAssigned.some(Boolean));
  let backupRxStatus = $derived(FC.RX_INPUT_BACKUP_STATUS);

  let extTelemProto = $derived.by(() => {
    for (const proto of EXTERNAL_TELEMETRY_PROTOCOLS) {
      for (const port of FC.SERIAL_CONFIG.ports) {
        if (port.functionMask & proto.id) {
          return proto;
        }
      }
    }
  });

  let rxFeature = $derived.by(() => {
    // only one rx proto feature should be enabled
    for (const f of Features.GROUPS.RX_PROTO) {
      if (FC.FEATURE_CONFIG.features[f]) {
        return f;
      }
    }
  });

  // find active rx protocol
  let rxProtoIndex = $derived.by(() => {
    if (!rxFeature) {
      return 0;
    }

    for (let i = 1; i < RX_PROTOCOLS.length; i++) {
      const proto = RX_PROTOCOLS[i];
      if (proto.feature !== rxFeature) {
        continue;
      }

      if (
        rxFeature === "RX_SERIAL" &&
        (proto.id !== FC.RX_CONFIG.serialrx_provider || !hasSerialRxPort)
      ) {
        continue;
      }

      if (rxFeature === "RX_SPI" && proto.id !== FC.RX_CONFIG.rxSpiProtocol) {
        continue;
      }

      return i;
    }
  });

  let rxProto = $derived(RX_PROTOCOLS[rxProtoIndex]);

  let telemetry = $derived(extTelemProto?.telemetry ?? rxProto?.telemetry);

  const telemetryCache = {};
  function resetTelemetry(fromProto) {
    if (fromProto && fromProto.type !== TelemetryType.TOGGLE) {
      if (!telemetryCache[fromProto.type]) {
        telemetryCache[fromProto.type] = {};
      }

      // cache current telemetry
      telemetryCache[fromProto.type][fromProto.proto] = {
        telemetry_sensors: FC.TELEMETRY_CONFIG.telemetry_sensors,
        telemetry_sensors_list: $state.snapshot(
          FC.TELEMETRY_CONFIG.telemetry_sensors_list,
        ),
      };
    }

    if (telemetry && telemetry.type !== TelemetryType.TOGGLE) {
      // load cached telemetry
      const cachedTelemetry = telemetryCache[telemetry.type]?.[telemetry.proto];
      if (cachedTelemetry) {
        Object.assign(FC.TELEMETRY_CONFIG, cachedTelemetry);
        return;
      }
    }

    FC.TELEMETRY_CONFIG.telemetry_sensors = 0;
    FC.TELEMETRY_CONFIG.telemetry_sensors_list = [];
  }

  function setRxProto(i) {
    const usingExtTelem = !!extTelemProto;
    const currentProto = rxProto;
    const newRxProto = RX_PROTOCOLS[i];
    FC.FEATURE_CONFIG.features.setGroup("RX_PROTO", false);
    if (newRxProto.feature) {
      FC.FEATURE_CONFIG.features.setFeature(newRxProto.feature, true);
    }

    if (newRxProto.feature === "RX_SERIAL") {
      FC.RX_CONFIG.serialrx_provider = newRxProto.id;
    } else if (newRxProto.feature === "RX_SPI") {
      FC.RX_CONFIG.rxSpiProtocol = newRxProto.id;
    }

    if (!usingExtTelem) {
      resetTelemetry(currentProto.telemetry);
    }
  }

  function showVirtualTx() {
    const windowWidth = 370;
    const windowHeight = 510;

    // use a fully qualified url so nw doesn't look on the filesystem
    // when using the vite dev server
    const location = new SvelteURL(window.location.href);
    location.pathname = "/src/tabs/receiver_msp.html";
    nw.Window.open(
      location.toString(),
      {
        id: "receiver_msp",
        always_on_top: true,
        max_width: windowWidth,
        max_height: windowHeight,
      },
      function (createdWindow) {
        createdWindow.resizeTo(windowWidth, windowHeight);

        // Give the window a callback it can use to send the channels (otherwise it can't see those objects)
        createdWindow.window.setRawRx = function (channels) {
          if (
            CONFIGURATOR.connectionValid &&
            !["cli", "presets"].includes(GUI.active_tab)
          ) {
            const data = [];
            FC.RC_MAP.forEach((axis, channel) => {
              data[axis] = channels[channel];
            });
            mspHelper.setRawRx(data);
            return true;
          } else {
            return false;
          }
        };

        DarkTheme.isDarkThemeEnabled(function (isEnabled) {
          windowWatcherUtil.passValue(
            createdWindow.window,
            "darkTheme",
            isEnabled,
          );
        });
      },
    );
  }

  function onBind() {
    MSP.send_message(MSPCodes.MSP2_BETAFLIGHT_BIND);
    GUI.log(i18n.getMessage("receiverButtonBindMessage"));
  }
</script>

{#snippet header()}
  <h1>{$i18n.t("tabReceiver")}</h1>
  <div class="grow"></div>
  <button class="btn help-btn" onclick={onClickHelp}>
    {$i18n.t("buttonHelp")}
  </button>
{/snippet}

{#snippet toolbar()}
  {#if showSticksButton}
    <button class="btn" onclick={showVirtualTx}
      >{$i18n.t("receiverButtonSticks")}</button
    >
  {/if}
  {#if showBindButton}
    <button class="btn" onclick={onBind}>{$i18n.t("receiverButtonBind")}</button
    >
  {/if}
  {#if changes.length > 0}
    <button class="btn" onclick={onRevert}>{$i18n.t("buttonRevert")}</button>
    <button class="btn" onclick={onSave}>
      {$i18n.t("buttonSaveReboot")}
    </button>
  {/if}
{/snippet}

<Page {header} {loading} toolbar={showToolbar && toolbar}>
  <div class="content">
    <div>
      <ReceiverType
        bind:this={receiverTypeRef}
        {rxProtoIndex}
        {hasSerialRxPort}
        {setRxProto}
        mainLinkUp={backupRxStatus.mainLinkUp}
        {hasBackupRxPort}
        backupActiveIndex={backupRxStatus.activeIndex}
        votedOut={(backupRxStatus.outvotedMask & 1) !== 0}
        onSaveRequested={onSave}
        hasUnsavedChanges={changes.length > 0}
        {armed}
      />
      {#each backupPortAssigned as assigned, index (index)}
        {#if assigned}
          {@const portStatus = backupRxStatus.ports[index]}
          {#snippet backupWiringDetectActions()}
            <div class="wiring-detect">
              <button
                class="btn"
                disabled={backupWizardDisabled ||
                  FC.RX_INPUT_BACKUP_CONFIG.ports[index].provider === 0 ||
                  changes.length > 0 ||
                  armed}
                title={armed
                  ? $i18n.t("receiverWiringDetectArmedFirst")
                  : changes.length > 0
                    ? $i18n.t("receiverWiringDetectSaveFirst")
                    : undefined}
                onclick={() => onClickDetectBackupWiring(index)}
              >
                {$i18n.t("receiverWiringDetectButton")}
              </button>
              <HelpIcon>
                <!-- eslint-disable-next-line svelte/no-at-html-tags -->
                {@html $i18n.t("receiverWiringDetectHelp")}
              </HelpIcon>
            </div>
          {/snippet}
          {#snippet backupConfigHeader()}
            <div class="section-header">
              <span class="title">
                {$i18n.t("receiverBackupTitle", { 1: index + 1 })}
              </span>
              <div class="grow"></div>
              <span
                class="badge"
                class:up={portStatus.linkUp}
                class:down={!portStatus.linkUp}
              >
                {portStatus.linkUp
                  ? $i18n.t("rxInputBackupStatusLinkUp")
                  : $i18n.t("rxInputBackupStatusLinkDown")}
              </span>
              {#if backupRxStatus.outvotedMask & (2 << index)}
                <span class="badge down">
                  {$i18n.t("rxInputBackupStatusVotedOut")}
                </span>
              {/if}
              <span
                class="badge"
                class:active={backupRxStatus.activeIndex === index}
              >
                {backupRxStatus.activeIndex >= 0
                  ? $i18n.t("rxInputBackupStatusActiveBackup", {
                      1: backupRxStatus.activeIndex + 1,
                    })
                  : $i18n.t("rxInputBackupStatusActiveMain")}
              </span>
            </div>
          {/snippet}
          <Section header={backupConfigHeader}>
            <SubSection>
              <Field
                id="backup-rx-provider-{index}"
                label="receiverBackupRxProvider"
              >
                <select
                  id="backup-rx-provider-{index}"
                  bind:value={FC.RX_INPUT_BACKUP_CONFIG.ports[index].provider}
                >
                  {#each RX_INPUT_BACKUP_PROVIDER_NAMES as name, i (i)}
                    {#if i !== RX_INPUT_BACKUP_PROVIDER_FPORT2 || FC.RX_INPUT_BACKUP_CONFIG.ports[index].provider === i}
                      <option value={i}>{name}</option>
                    {/if}
                  {/each}
                </select>
              </Field>
            </SubSection>
            <SubSection
              label="receiverBackupRxSignaling"
              actions={backupWiringDetectActions}
            >
              <Field
                id="backup-rx-inverted-{index}"
                label="receiverBackupRxInverted"
              >
                {#snippet tooltip()}
                  <Tooltip help="receiverBackupRxInvertedHelp" />
                {/snippet}
                <Switch
                  id="backup-rx-inverted-{index}"
                  bind:checked={FC.RX_INPUT_BACKUP_CONFIG.ports[index].inverted}
                />
              </Field>
              <Field
                id="backup-rx-halfduplex-{index}"
                label="receiverBackupRxHalfDuplex"
              >
                {#snippet tooltip()}
                  <Tooltip help="receiverBackupRxHalfDuplexHelp" />
                {/snippet}
                <Switch
                  id="backup-rx-halfduplex-{index}"
                  bind:checked={
                    FC.RX_INPUT_BACKUP_CONFIG.ports[index].halfDuplex
                  }
                />
              </Field>
              <Field
                id="backup-rx-pinswap-{index}"
                label="receiverBackupRxPinSwap"
              >
                {#snippet tooltip()}
                  <Tooltip help="receiverBackupRxPinSwapHelp" />
                {/snippet}
                <Switch
                  id="backup-rx-pinswap-{index}"
                  bind:checked={FC.RX_INPUT_BACKUP_CONFIG.ports[index].pinSwap}
                />
              </Field>
            </SubSection>
          </Section>
        {/if}
      {/each}
      {#if backupPortAssigned.every(Boolean) && FC.RX_INPUT_BACKUP_CONFIG.mode !== null}
        <ReceiverVoting />
      {/if}
      <ChannelRange />
      <ThrottleMode />
      {#if telemetry}
        <div transition:slide>
          <TelemetrySettings {telemetry} {resetTelemetry} />
        </div>
        {#if FC.FEATURE_CONFIG.features.TELEMETRY && telemetry.type !== TelemetryType.TOGGLE}
          <div transition:slide|global>
            <TelemetrySensors {telemetry} />
          </div>
        {/if}
      {/if}
    </div>
    <div>
      <ChannelAssignment />
      <ModelPreview />
    </div>
  </div>
</Page>

<style lang="scss">
  .content {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(360px, 1fr));
    column-gap: var(--section-gap);
  }

  // Custom Section header (badges live here, not in the body) - replicates
  // %section-header (_global.scss) plus a right-aligned badge row, kept
  // compact rather than adding a separate summary line below the title.
  // Mirrors ReceiverType.svelte's own identical block for its RX #1 header.
  .section-header {
    @extend %section-header;

    padding-right: 8px;
    gap: 8px;
  }

  .title {
    padding-left: 8px;
  }

  .badge {
    padding: 4px 10px;
    border-radius: 999px;
    font-size: 0.8rem;
    font-weight: 600;
    color: var(--color-text);
    background-color: var(--color-bg);
    border: 1px solid var(--color-border);
  }

  .badge.up {
    color: var(--color-border-accent);
    border-color: var(--color-border-accent);
  }

  // "active" here means the backup link is the one currently driving the
  // aircraft (main link down) -- worth calling out the same way "down" is.
  .badge.down,
  .badge.active {
    color: var(--color-danger, var(--color-border-accent));
    border-color: var(--color-danger, var(--color-border-accent));
  }

  .help-btn {
    padding: 4px 8px;
    min-width: 60px;
  }

  .wiring-detect {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .wiring-detect .btn {
    padding: 4px 8px;
  }

  .grow {
    flex-grow: 1;
  }

  .btn {
    @extend %button;
  }
</style>

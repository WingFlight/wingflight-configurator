<script>
  import { slide } from "svelte/transition";

  import { FC } from "@/js/fc.svelte.js";
  import { i18n } from "@/js/i18n.js";
  import { MSPCodes } from "@/js/msp/MSPCodes.js";
  import { MSP } from "@/js/msp.svelte.js";

  import Field from "@/components/Field.svelte";
  import Section from "@/components/Section.svelte";
  import SubSection from "@/components/SubSection.svelte";
  import Switch from "@/components/Switch.svelte";
  import Tooltip from "@/components/Tooltip.svelte";
  import NumberInput from "@/components/NumberInput.svelte";
  import WarningNote from "@/components/notes/WarningNote.svelte";
  import InfoNote from "@/components/notes/InfoNote.svelte";
  import {
    THROTTLE_MODE_BIDIRECTIONAL,
    ESC_NEUTRAL_PROTOCOLS,
    escNeutralPulse,
  } from "@/js/ReverseFlight.js";

  import motorState from "./state.svelte.js";

  let protocol = $derived(FC.MOTOR_CONFIG.motor_pwm_protocol);
  let isEnabled = $derived(
    motorState.throttleEnabled && FC.CONFIG.motorCount > 0,
  );

  // SRXL2 saved as the protocol with no port set to SRXL2 ESC (the port was
  // freed on the Configuration tab): the ESC gets no signal.
  let srxl2NoPort = $derived(
    motorState.throttleProtocols[protocol] === "SRXL2" &&
      !motorState.srxl2PortAssigned,
  );

  let realtimeThrottleEndpoint = $state(false);

  // Bidirectional (4D) throttle is set in the Receiver tab; the ESC has to match.
  let bidirectional = $derived(
    FC.REVERSE_FLIGHT_CONFIG?.throttle_mode === THROTTLE_MODE_BIDIRECTIONAL,
  );
  // Which ESC setup the note asks for depends on how the protocol sends zero thrust.
  let protocolName = $derived(
    motorState.throttleProtocols[FC.MOTOR_CONFIG.motor_pwm_protocol],
  );

  function save(code) {
    return MSP.promise(code, mspHelper.crunch(code));
  }

  async function updateThrottleEndpoints() {
    if (!realtimeThrottleEndpoint) {
      return;
    }

    await save(MSPCodes.MSP_SET_MOTOR_CONFIG);
  }
</script>

<Section label="motorsSectionLabelThrottle">
  <SubSection>
    {#if bidirectional && isEnabled}
      <div transition:slide>
        {#if motorState.isDshot}
          <InfoNote message="motorsBidirectionalDshotNote" />
        {:else if protocolName === "SRXL2"}
          <InfoNote message="motorsBidirectionalSrxl2Note" />
        {:else if ESC_NEUTRAL_PROTOCOLS.includes(protocolName)}
          <InfoNote>
            <!-- eslint-disable-next-line svelte/no-at-html-tags -->
            {@html $i18n.t("motorsBidirectionalNote", {
              1: escNeutralPulse(FC.MOTOR_CONFIG, FC.REVERSE_FLIGHT_CONFIG),
            })}
          </InfoNote>
        {/if}
      </div>
    {/if}
    <Field id="esc-protocol" label="motorsEscProtocol">
      {#snippet tooltip()}
        <Tooltip
          help={motorState.srxl2PortAssigned
            ? "motorsEscProtocolSrxl2LockedHelp"
            : "motorsEscProtocolHelp"}
        />
      {/snippet}
      <select
        id="esc-protocol"
        bind:value={FC.MOTOR_CONFIG.motor_pwm_protocol}
        disabled={motorState.srxl2PortAssigned}
      >
        {#each motorState.throttleProtocols as proto, index (proto)}
          {#if proto === "SRXL2" && !motorState.srxl2PortAssigned}
            <!-- The serial port turns SRXL2 on: without one the firmware
                 runs no SRXL2 driver and drives no motor pin, so it can't
                 be chosen here. Still listed if it is what the FC has. -->
            <option value={index} disabled={protocol !== index}>
              {$i18n.t("motorsEscProtocolSrxl2NeedsPort")}
            </option>
          {:else}
            <option value={index}>{proto}</option>
          {/if}
        {/each}
      </select>
    </Field>
    {#if srxl2NoPort}
      <div class="warning-container" transition:slide>
        <WarningNote message="motorsEscProtocolSrxl2NoPort" />
      </div>
    {:else if motorState.isCastleLink}
      <div class="warning-container" transition:slide>
        <InfoNote message="motorsEscProtocolCastleNote" />
      </div>
    {/if}
    {#if isEnabled && !motorState.isDshot}
      <div transition:slide>
        <Field id="pwm-freq" label="motorsUnsyncedPWMFreq" unit="Hz">
          {#snippet tooltip()}
            <Tooltip
              help="motorsUnsyncedPWMFreqHelp"
              attrs={[
                { name: "genericDefault", value: "50Hz" },
                { name: "genericRange", value: "50Hz - 8000Hz" },
              ]}
            />
          {/snippet}
          <NumberInput
            id="pwm-freq"
            min="50"
            max="8000"
            bind:value={FC.MOTOR_CONFIG.motor_pwm_rate}
          />
        </Field>
      </div>
    {/if}

    {#if isEnabled && !motorState.isDshot && protocol !== 0 && !motorState.isCastleLink && !motorState.isSrxl2}
      <div transition:slide>
        <Field id="throttle-unsynced-pwm" label="motorsUnsyncedPwm">
          {#snippet tooltip()}
            <Tooltip help="motorsUnsyncedPwmHelp" />
          {/snippet}
          <Switch
            id="throttle-unsynced-pwm"
            bind:checked={FC.MOTOR_CONFIG.use_unsynced_pwm}
          />
        </Field>
      </div>
    {/if}

    <!-- Part of the SRXL2 motor protocol: the channel the ESC drives its second
         motor from. Telemetry Interval, from the same message, is under ESC
         Telemetry. -->
    {#if motorState.isSrxl2 && FC.SRXL2_ESC_CONFIG}
      <div transition:slide>
        <Field id="srxl2-motor2-channel" label="motorsSrxl2Motor2Channel">
          {#snippet tooltip()}
            <Tooltip help="motorsSrxl2Motor2ChannelHelp" />
          {/snippet}
          <select
            id="srxl2-motor2-channel"
            bind:value={FC.SRXL2_ESC_CONFIG.motor2_channel}
          >
            <option value={0}>{$i18n.t("motorsSrxl2Motor2ChannelOff")}</option>
            {#each Array.from({ length: 31 }, (_, i) => i + 2) as ch (ch)}
              <option value={ch}>{ch}</option>
            {/each}
          </select>
        </Field>
      </div>
    {/if}
  </SubSection>

  {#if isEnabled && !motorState.isDshot}
    <div transition:slide>
      <SubSection label="motorsThrottleEndpoints">
        <div class="warning-container">
          <WarningNote message="motorsThrottleEndpointsWarning" />
        </div>
        <Field
          id="throttle-endpoint-realtime"
          label="motorsThrottleEndpointRealtime"
        >
          {#snippet tooltip()}
            <Tooltip help="motorsThrottleEndpointRealtimeHelp" />
          {/snippet}
          <Switch
            id="throttle-endpoint-realtime"
            bind:checked={realtimeThrottleEndpoint}
          />
        </Field>
        <Field
          id="throttle-off-pwm"
          label="motorsThrottleMinimumCommand"
          unit="μs"
        >
          {#snippet tooltip()}
            <Tooltip
              help="motorsThrottleMinimumCommandHelp"
              attrs={[
                { name: "genericDefault", value: "980μs" },
                { name: "genericRange", value: "50μs - 2250μs" },
              ]}
            />
          {/snippet}
          <NumberInput
            id="throttle-off-pwm"
            min="50"
            max="2250"
            bind:value={FC.MOTOR_CONFIG.mincommand}
            onchange={updateThrottleEndpoints}
          />
        </Field>

        <Field id="throttle-min-pwm" label="motorsThrottleMinimum" unit="μs">
          {#snippet tooltip()}
            <Tooltip
              help="motorsThrottleMinimumHelp"
              attrs={[
                { name: "genericDefault", value: "1070μs" },
                { name: "genericRange", value: "50μs - 2250μs" },
              ]}
            />
          {/snippet}
          <NumberInput
            id="throttle-min-pwm"
            min="50"
            max="2250"
            bind:value={FC.MOTOR_CONFIG.minthrottle}
            onchange={updateThrottleEndpoints}
          />
        </Field>

        <Field id="throttle-max-pwm" label="motorsThrottleMaximum" unit="μs">
          {#snippet tooltip()}
            <Tooltip
              help="motorsThrottleMaximumHelp"
              attrs={[
                { name: "genericDefault", value: "2000μs" },
                { name: "genericRange", value: "50μs - 2250μs" },
              ]}
            />
          {/snippet}
          <NumberInput
            id="throttle-max-pwm"
            min="50"
            max="2250"
            bind:value={FC.MOTOR_CONFIG.maxthrottle}
            onchange={updateThrottleEndpoints}
          />
        </Field>
      </SubSection>
    </div>
  {/if}
</Section>

<style lang="scss">
  .warning-container {
    margin-top: 8px;
  }
</style>

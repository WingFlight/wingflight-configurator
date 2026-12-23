<script>
  import { FC } from "@/js/fc.svelte.js";
  import { i18n } from "@/js/i18n.js";

  import Field from "@/components/Field.svelte";
  import NumberInput from "@/components/NumberInput.svelte";
  import Section from "@/components/Section.svelte";
  import SubSection from "@/components/SubSection.svelte";
  let { configuredModes } = $props();
</script>

{#snippet angleLimits()}
  {#if FC.PID_PROFILE.hasAxisLimits}
    <Field id="angle-roll-limit" label="profilesRollAngleLimit">
      <NumberInput
        id="angle-roll-limit"
        min="10"
        max="90"
        bind:value={FC.PID_PROFILE.angleRollLimit}
      />
    </Field>
    <Field id="angle-pitch-limit" label="profilesPitchAngleLimit">
      <NumberInput
        id="angle-pitch-limit"
        min="10"
        max="75"
        bind:value={FC.PID_PROFILE.anglePitchLimit}
      />
    </Field>
  {:else}
    <Field id="angle-mode-limit" label="profilesAngleModeLimit">
      {#snippet tooltip()}
        {$i18n.t("profilesAngleModeLimitHelp")}
      {/snippet}
      <NumberInput
        id="angle-mode-limit"
        min="10"
        max="90"
        bind:value={FC.PID_PROFILE.levelAngleLimit}
      />
    </Field>
  {/if}
{/snippet}

{#if configuredModes.has("ANGLE")}
  <Section label="profilesAngleGroup">
    <SubSection>
      <Field id="angle-mode-gain" label="profilesAngleModeGain">
        {#snippet tooltip()}
          {$i18n.t("profilesAngleModeGainHelp")}
        {/snippet}
        <NumberInput
          id="angle-mode-gain"
          min="0"
          max="200"
          bind:value={FC.PID_PROFILE.levelAngleStrength}
        />
      </Field>
      {#if FC.PID_PROFILE.hasLevelDamping}
        <Field id="angle-mode-damping" label="profilesAngleModeDamping">
          {#snippet tooltip()}
            {$i18n.t("profilesAngleModeDampingHelp")}
          {/snippet}
          <NumberInput
            id="angle-mode-damping"
            min="0"
            max="100"
            bind:value={FC.PID_PROFILE.levelDamping}
          />
        </Field>
      {/if}
      {@render angleLimits()}
    </SubSection>
  </Section>
{/if}

{#if configuredModes.has("ATT HOLD")}
  <Section label="profilesAttHoldGroup">
    <SubSection>
      <Field id="att-hold-gain" label="profilesAttHoldGain">
        {#snippet tooltip()}
          {$i18n.t("profilesAttHoldGainHelp")}
        {/snippet}
        <NumberInput
          id="att-hold-gain"
          min="0"
          max="250"
          bind:value={FC.PID_PROFILE.attHoldGain}
        />
      </Field>
      <Field id="att-hold-deadband" label="profilesAttHoldDeadband">
        {#snippet tooltip()}
          {$i18n.t("profilesAttHoldDeadbandHelp")}
        {/snippet}
        <NumberInput
          id="att-hold-deadband"
          min="0"
          max="100"
          bind:value={FC.PID_PROFILE.attHoldDeadband}
        />
      </Field>
      <Field id="att-hold-max-rate" label="profilesAttHoldMaxRate">
        {#snippet tooltip()}
          {$i18n.t("profilesAttHoldMaxRateHelp")}
        {/snippet}
        <NumberInput
          id="att-hold-max-rate"
          min="0"
          max="1800"
          bind:value={FC.PID_PROFILE.attHoldMaxRate}
        />
      </Field>
    </SubSection>
  </Section>
{/if}

{#if configuredModes.has("ADAPTIVE ATT LOCK") && FC.PID_PROFILE.hasAal}
  <Section label="profilesAalGroup">
    <SubSection>
      {#each [["Roll", "aalGainRoll"], ["Pitch", "aalGainPitch"], ["Yaw", "aalGainYaw"]] as [axis, key] (key)}
        <Field
          id="aal-gain-{axis.toLowerCase()}"
          label="profilesAalGain{axis}"
          unit="°/s/°"
        >
          {#snippet tooltip()}
            {$i18n.t("profilesAalGainHelp")}
          {/snippet}
          <NumberInput
            id="aal-gain-{axis.toLowerCase()}"
            min="0"
            max="25"
            step="0.1"
            bind:value={
              () => FC.PID_PROFILE[key] / 10,
              (v) => (FC.PID_PROFILE[key] = Math.round(v * 10))
            }
          />
        </Field>
      {/each}
      <Field id="aal-deadband" label="profilesAalDeadband" unit="%">
        {#snippet tooltip()}
          {$i18n.t("profilesAalDeadbandHelp")}
        {/snippet}
        <NumberInput
          id="aal-deadband"
          min="0"
          max="100"
          bind:value={FC.PID_PROFILE.aalDeadband}
        />
      </Field>
      <Field id="aal-authority-min" label="profilesAalAuthorityMin" unit="%">
        {#snippet tooltip()}
          {$i18n.t("profilesAalAuthorityMinHelp")}
        {/snippet}
        <NumberInput
          id="aal-authority-min"
          min="0"
          max="100"
          bind:value={FC.PID_PROFILE.aalAuthorityMin}
        />
      </Field>
      <Field id="aal-max-error" label="profilesAalMaxError" unit="°">
        {#snippet tooltip()}
          {$i18n.t("profilesAalMaxErrorHelp")}
        {/snippet}
        <NumberInput
          id="aal-max-error"
          min="5"
          max="80"
          bind:value={FC.PID_PROFILE.aalMaxError}
        />
      </Field>
      <Field id="aal-relax-time" label="profilesAalRelaxTime" unit="ms">
        {#snippet tooltip()}
          {$i18n.t("profilesAalRelaxTimeHelp")}
        {/snippet}
        <NumberInput
          id="aal-relax-time"
          min="10"
          max="2500"
          step="10"
          bind:value={
            () => FC.PID_PROFILE.aalRelaxTime * 10,
            (v) => (FC.PID_PROFILE.aalRelaxTime = Math.round(v / 10))
          }
        />
      </Field>
      <Field id="aal-capture-time" label="profilesAalCaptureTime" unit="ms">
        {#snippet tooltip()}
          {$i18n.t("profilesAalCaptureTimeHelp")}
        {/snippet}
        <NumberInput
          id="aal-capture-time"
          min="0"
          max="2000"
          step="10"
          bind:value={FC.PID_PROFILE.aalCaptureTime}
        />
      </Field>
      <Field id="aal-max-rate" label="profilesAalMaxRate" unit="°/s">
        {#snippet tooltip()}
          {$i18n.t("profilesAalMaxRateHelp")}
        {/snippet}
        <NumberInput
          id="aal-max-rate"
          min="10"
          max="1800"
          bind:value={FC.PID_PROFILE.aalMaxRate}
        />
      </Field>
    </SubSection>
  </Section>
{/if}

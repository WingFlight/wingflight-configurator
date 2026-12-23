<script>
  import { FC } from "@/js/fc.svelte.js";
  import { i18n } from "@/js/i18n.js";
  import { CONFIGURATOR } from "@/js/configurator.svelte.js";
  import {
    DAMPED_LOCK_LEAK_TIME_MIN,
    DAMPED_LOCK_MAX,
    DAMPED_LOCK_RELAX_TIME_MIN,
  } from "@/js/BaseMode.js";

  import Field from "@/components/Field.svelte";
  import NumberInput from "@/components/NumberInput.svelte";
  import Section from "@/components/Section.svelte";
  import SubSection from "@/components/SubSection.svelte";

  // DAMPED lock (firmware flight/damped_lock.c), per PID profile, carried by
  // MSP2_WING_BASE_MODE_CONFIG payload version 5. Leak time is stored in
  // 0.1 s and relax time in 10 ms; both are shown in plain units here.
</script>

<Section label="profilesDampedLockGroup">
  <SubSection>
    <Field id="damped-lock" label="profilesDampedLock" unit="%">
      {#snippet tooltip()}
        {$i18n.t("profilesDampedLockHelp")}
      {/snippet}
      <NumberInput
        id="damped-lock"
        min="0"
        max={DAMPED_LOCK_MAX}
        bind:value={FC.BASE_MODE_CONFIG.damped_lock}
      />
    </Field>
    <p class="hint">{$i18n.t("profilesDampedLockHint")}</p>
  </SubSection>
  {#if CONFIGURATOR.expertMode}
    <SubSection label="profilesDampedLockAdvanced">
      <Field
        id="damped-lock-leak-time"
        label="profilesDampedLockLeakTime"
        unit="s"
      >
        {#snippet tooltip()}
          {$i18n.t("profilesDampedLockLeakTimeHelp")}
        {/snippet}
        <NumberInput
          id="damped-lock-leak-time"
          min={DAMPED_LOCK_LEAK_TIME_MIN / 10}
          max="25"
          step="0.1"
          bind:value={
            () => FC.BASE_MODE_CONFIG.damped_lock_leak_time / 10,
            (v) =>
              (FC.BASE_MODE_CONFIG.damped_lock_leak_time = Math.round(v * 10))
          }
        />
      </Field>
      <Field
        id="damped-lock-deadband"
        label="profilesDampedLockDeadband"
        unit="%"
      >
        {#snippet tooltip()}
          {$i18n.t("profilesDampedLockDeadbandHelp")}
        {/snippet}
        <NumberInput
          id="damped-lock-deadband"
          min="0"
          max="100"
          bind:value={FC.BASE_MODE_CONFIG.damped_lock_deadband}
        />
      </Field>
      <Field
        id="damped-lock-relax-time"
        label="profilesDampedLockRelaxTime"
        unit="ms"
      >
        {#snippet tooltip()}
          {$i18n.t("profilesDampedLockRelaxTimeHelp")}
        {/snippet}
        <NumberInput
          id="damped-lock-relax-time"
          min={DAMPED_LOCK_RELAX_TIME_MIN * 10}
          max="2500"
          step="10"
          bind:value={
            () => FC.BASE_MODE_CONFIG.damped_lock_relax_time * 10,
            (v) =>
              (FC.BASE_MODE_CONFIG.damped_lock_relax_time = Math.round(v / 10))
          }
        />
      </Field>
    </SubSection>
  {/if}
</Section>

<style lang="scss">
  .hint {
    margin: 0;
    padding: 0 8px 8px;
    color: var(--color-text-soft);
    font-size: 0.85em;
  }
</style>

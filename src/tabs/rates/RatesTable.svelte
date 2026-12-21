<script>
  import { i18n } from "@/js/i18n.js";
  import { FC } from "@/js/fc.svelte.js";

  import NumberInput from "@/components/NumberInput.svelte";
  import Section from "@/components/Section.svelte";

  let { maxAngularRoll, maxAngularPitch, maxAngularYaw } = $props();

  // Runtime ranges/precision the legacy tab applied via jQuery .attr()
  // overrides on load (rates.js RATES_DEFAULTS) -- the static HTML
  // min/max/step were only placeholders.
  // Rate is shown as % (1-200 %, 100 % = 500 deg/s at full stick).
  const RC_RATE_MIN = 1;
  const RC_RATE_MAX = 200;
  const RC_RATE_STEP = 1;
  const EXPO_MIN = 0;
  const EXPO_MAX = 100;
  const EXPO_STEP = 1;

  const AXES = [
    { key: "roll", label: "axisROLL", maxAngular: () => maxAngularRoll },
    { key: "pitch", label: "axisPITCH", maxAngular: () => maxAngularPitch },
    { key: "yaw", label: "axisYAW", maxAngular: () => maxAngularYaw },
  ];
</script>

<Section label="rateSetupRates" summary="rateSetupTuningHelp">
  <div class="grid">
    <div class="row header">
      <div></div>
      {#each AXES as axis (axis.key)}
        <div class="axis-title {axis.key}">{$i18n.t(axis.label)}</div>
      {/each}
    </div>

    <div class="row">
      <div class="row-label">{$i18n.t("rateSetupRotorflightRate")}</div>
      {#each AXES as axis (axis.key)}
        <NumberInput
          min={RC_RATE_MIN}
          max={RC_RATE_MAX}
          step={RC_RATE_STEP}
          bind:value={
            () => FC.RC_TUNING[`${axis.key}_rc_rate`] * 100,
            (v) => (FC.RC_TUNING[`${axis.key}_rc_rate`] = v / 100)
          }
        />
      {/each}
    </div>

    <div class="row">
      <div class="row-label">{$i18n.t("rateSetupRotorflightExpo")}</div>
      {#each AXES as axis (axis.key)}
        <NumberInput
          min={EXPO_MIN}
          max={EXPO_MAX}
          step={EXPO_STEP}
          bind:value={
            () => FC.RC_TUNING[`${axis.key}_rc_expo`] * 100,
            (v) => (FC.RC_TUNING[`${axis.key}_rc_expo`] = v / 100)
          }
        />
      {/each}
    </div>

    <div class="row">
      <div class="row-label">{$i18n.t("rateSetupMaxVel")}</div>
      {#each AXES as axis (axis.key)}
        <div class="max-vel">{axis.maxAngular().toFixed(0)}</div>
      {/each}
    </div>
  </div>
</Section>

<style lang="scss">
  .grid {
    display: grid;
    grid-template-columns: minmax(min-content, 220px) repeat(
        3,
        minmax(60px, 1fr)
      );
    align-items: center;
  }

  .row {
    display: grid;
    grid-template-columns: subgrid;
    grid-column: 1 / -1;
    align-items: center;
    padding: 4px;
  }

  .row + .row {
    border-top: 1px solid var(--color-border);
  }

  .header {
    background-color: var(--color-surface-float, var(--color-surface));
    border-top-left-radius: 4px;
    border-top-right-radius: 4px;
  }

  .row-label {
    padding-left: 4px;
    font-weight: 600;
    font-size: 0.85rem;
  }

  .axis-title {
    text-align: center;
    padding: 4px;
    font-weight: 600;
    font-size: 0.85rem;
  }

  .max-vel {
    text-align: center;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .axis-title.roll {
    background-color: hsl(0, 100%, 85%);
  }

  .axis-title.pitch {
    background-color: hsl(120, 100%, 85%);
  }

  .axis-title.yaw {
    background-color: hsl(240, 100%, 88%);
  }

  :global(html[data-theme="dark"]) .axis-title.roll {
    background-color: hsl(0, 40%, 30%);
  }

  :global(html[data-theme="dark"]) .axis-title.pitch {
    background-color: hsl(120, 25%, 25%);
  }

  :global(html[data-theme="dark"]) .axis-title.yaw {
    background-color: hsl(240, 35%, 32%);
  }

  // Matches Dynamics.svelte/Rates.svelte's 650px breakpoint so the whole
  // page goes compact together.
  @media only screen and (max-width: 650px) {
    .grid {
      grid-template-columns: minmax(70px, 110px) repeat(3, minmax(70px, 1fr));
    }

    .row {
      padding: 4px 2px;
    }

    .row-label {
      padding-left: 2px;
    }
  }
</style>

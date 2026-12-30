<script>
  import { i18n } from "@/js/i18n.js";
  import { FC } from "@/js/fc.svelte.js";
  import {
    STICK_THROW_MIN,
    STICK_THROW_MAX,
    rateModeOffered,
  } from "@/js/BaseMode.js";

  import NumberInput from "@/components/NumberInput.svelte";
  import Section from "@/components/Section.svelte";

  let { rateActive = false } = $props();

  // Rate is entered and shown as full-stick deg/s; the firmware stores Rate %
  // (1-200 %, 100 % = 500 deg/s, so 1 % = 5 deg/s) and the UI converts on the
  // wire. The one expo per axis shapes both the rate curve and the
  // DAMPED/MANUAL throw, so the throws sit in the same table. The Rate row is
  // always shown: without RATE it still caps how fast ANGLE turns the model
  // (flight/leveling.c) and scales the stick for the thrust vector loop.
  const RC_RATE_MIN = 5;
  const RC_RATE_MAX = 1000;
  const RC_RATE_STEP = 5;
  const EXPO_MIN = 0;
  const EXPO_MAX = 100;

  const AXES = [
    { key: "roll", label: "axisROLL", index: 0 },
    { key: "pitch", label: "axisPITCH", index: 1 },
    { key: "yaw", label: "axisYAW", index: 2 },
  ];

  let expoModes = $derived(
    !FC.BASE_MODE_CONFIG.hasBaseMode
      ? "rateSetupRateModes"
      : "rateSetupExpoModes",
  );
  let rateUses = $derived(
    rateModeOffered(FC.BASE_MODE_CONFIG, FC.AUX_CONFIG)
      ? "rateSetupRateUses"
      : "rateSetupRateUsesNoRate",
  );
</script>

<Section label="rateSetupStick" summary="rateSetupStickHelp">
  <div class="grid">
    <div class="row header">
      <div></div>
      {#each AXES as axis (axis.key)}
        <div class="axis-title {axis.key}">{$i18n.t(axis.label)}</div>
      {/each}
    </div>

    {#if FC.BASE_MODE_CONFIG.hasBaseMode}
      <div class="row">
        <div class="row-label">
          {$i18n.t("rateSetupThrow")}
          <span class="modes">{$i18n.t("rateSetupThrowModes")}</span>
        </div>
        {#each AXES as axis (axis.key)}
          <NumberInput
            min={STICK_THROW_MIN}
            max={STICK_THROW_MAX}
            step={1}
            bind:value={FC.BASE_MODE_CONFIG.stick_throw[axis.index]}
          />
        {/each}
      </div>
    {/if}

    <div class="row">
      <div class="row-label">
        <span class="label-title">
          {$i18n.t("rateSetupRotorflightRate")}
          {#if rateActive}
            <span class="active-badge">
              {$i18n.t("rateSetupRateActive")}
            </span>
          {/if}
        </span>
        <span class="modes">{$i18n.t(rateUses)}</span>
      </div>
      {#each AXES as axis (axis.key)}
        <NumberInput
          min={RC_RATE_MIN}
          max={RC_RATE_MAX}
          step={RC_RATE_STEP}
          bind:value={
            () => FC.RC_TUNING[`${axis.key}_rc_rate`] * 500,
            (v) => (FC.RC_TUNING[`${axis.key}_rc_rate`] = v / 500)
          }
        />
      {/each}
    </div>

    <div class="row">
      <div class="row-label">
        {$i18n.t("rateSetupRotorflightExpo")}
        <span class="modes">{$i18n.t(expoModes)}</span>
      </div>
      {#each AXES as axis (axis.key)}
        <NumberInput
          min={EXPO_MIN}
          max={EXPO_MAX}
          step={1}
          bind:value={
            () => FC.RC_TUNING[`${axis.key}_rc_expo`] * 100,
            (v) => (FC.RC_TUNING[`${axis.key}_rc_expo`] = v / 100)
          }
        />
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
    display: flex;
    flex-direction: column;
    padding-left: 4px;
    font-weight: 600;
    font-size: 0.85rem;
  }

  .label-title {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .active-badge {
    padding: 1px 5px;
    border: 1px solid color-mix(in srgb, var(--color-accent) 55%, transparent);
    border-radius: var(--radius-xs);
    background-color: var(--color-accent, var(--accent));
    color: var(--color-text-inverse, #fff);
    font-size: 0.62rem;
    font-weight: 700;
    line-height: 1rem;
    letter-spacing: 0;
    text-transform: uppercase;
  }

  .modes {
    font-weight: 400;
    font-size: 0.72rem;
    color: var(--color-text-muted);
  }

  .axis-title {
    text-align: center;
    padding: 4px;
    font-weight: 600;
    font-size: 0.85rem;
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

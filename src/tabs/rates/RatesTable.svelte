<script>
  import { i18n } from "@/js/i18n.js";
  import { FC } from "@/js/fc.svelte.js";
  import { STICK_THROW_MIN, STICK_THROW_MAX } from "@/js/BaseMode.js";

  import NumberInput from "@/components/NumberInput.svelte";
  import Section from "@/components/Section.svelte";

  // The one expo per axis shapes the DAMPED/MANUAL throw. The full-stick rate
  // of the profile (roll/pitch/yaw_rc_rate) is not shown: it only caps how fast
  // ANGLE turns the model and scales a thrust vector gimbal, and is a CLI
  // setting. Saving writes it back as read.
  const EXPO_MIN = 0;
  const EXPO_MAX = 100;

  const AXES = [
    { key: "roll", label: "axisROLL", index: 0 },
    { key: "pitch", label: "axisPITCH", index: 1 },
    { key: "yaw", label: "axisYAW", index: 2 },
  ];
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
        {$i18n.t("rateSetupRotorflightExpo")}
        <span class="modes">{$i18n.t("rateSetupThrowModes")}</span>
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

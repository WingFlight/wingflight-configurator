<script>
  import { FC } from "@/js/fc.svelte.js";
  import { i18n } from "@/js/i18n.js";
  import {
    DAMPED_STICK_RATE_MAX,
    GYRO_AUTHORITY_MIN,
    rateModeOffered,
  } from "@/js/BaseMode.js";

  import HelpIcon from "@/components/HelpIcon.svelte";
  import NumberInput from "@/components/NumberInput.svelte";
  import Section from "@/components/Section.svelte";
  import Switch from "@/components/Switch.svelte";

  const AXES = [
    { key: "roll", label: "axisROLL", index: 0 },
    { key: "pitch", label: "axisPITCH", index: 1 },
    { key: "yaw", label: "axisYAW", index: 2 },
  ];

  // Newer firmware keeps the byte in the message but has no RATE mode.
  let showRateMode = $derived(
    FC.BASE_MODE_CONFIG.hasRateMode &&
      rateModeOffered(FC.BASE_MODE_CONFIG, FC.AUX_CONFIG),
  );
</script>

<Section label="profilesAxisFeel">
  <table class="grid">
    <thead>
      <tr>
        <th></th>
        {#if showRateMode}
          <th>
            <span class="header-label">
              {$i18n.t("profilesRateMode")}
              <HelpIcon>{$i18n.t("profilesRateModeHelp")}</HelpIcon>
            </span>
          </th>
        {/if}
        <th>
          <span class="header-label">
            {$i18n.t("profilesGyroAuthority")}
            <HelpIcon>{$i18n.t("profilesGyroAuthorityHelp")}</HelpIcon>
          </span>
        </th>
        {#if FC.BASE_MODE_CONFIG.hasStickRate}
          <th>
            <span class="header-label">
              {$i18n.t("profilesDampedStickRate")}
              <HelpIcon>{$i18n.t("profilesDampedStickRateHelp")}</HelpIcon>
            </span>
          </th>
        {/if}
        <th>
          <span class="header-label">
            {$i18n.t("profilesItermStickLimit")}
            <HelpIcon>{$i18n.t("profilesItermStickLimitHelp")}</HelpIcon>
          </span>
        </th>
      </tr>
    </thead>
    <tbody>
      {#each AXES as axis (axis.key)}
        <tr>
          <td class="axis {axis.key}">{$i18n.t(axis.label)}</td>
          {#if showRateMode}
            <td>
              <Switch
                bind:checked={FC.BASE_MODE_CONFIG.rate_mode[axis.index]}
              />
            </td>
          {/if}
          <td>
            <NumberInput
              min={GYRO_AUTHORITY_MIN}
              max="100"
              bind:value={FC.BASE_MODE_CONFIG.gyro_authority[axis.index]}
            />
          </td>
          {#if FC.BASE_MODE_CONFIG.hasStickRate}
            <td>
              <NumberInput
                id="damped-stick-rate-{axis.key}"
                min="0"
                max={DAMPED_STICK_RATE_MAX}
                bind:value={FC.BASE_MODE_CONFIG.damped_stick_rate[axis.index]}
              />
            </td>
          {/if}
          <td>
            <NumberInput
              min="0"
              max="100"
              bind:value={FC.BASE_MODE_CONFIG.iterm_stick_limit[axis.index]}
            />
          </td>
        </tr>
      {/each}
    </tbody>
  </table>
</Section>

<style lang="scss">
  .grid {
    width: 100%;
    border-collapse: collapse;
  }

  th {
    padding: 4px;
    font-weight: 600;
    font-size: 0.8rem;
    text-align: center;

    color: var(--color-text-soft);
    border-bottom: 1px solid var(--color-border);
  }

  .header-label {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    white-space: nowrap;
  }

  td {
    padding: 4px;
    text-align: center;
  }

  .axis {
    font-weight: 600;
    text-align: left;
    padding-left: 8px;
  }

  .axis.roll {
    background-color: hsl(0, 100%, 85%);
  }

  .axis.pitch {
    background-color: hsl(120, 100%, 85%);
  }

  .axis.yaw {
    background-color: hsl(240, 100%, 88%);
  }

  :global(html[data-theme="dark"]) .axis.roll {
    background-color: hsl(0, 40%, 30%);
  }

  :global(html[data-theme="dark"]) .axis.pitch {
    background-color: hsl(120, 25%, 25%);
  }

  :global(html[data-theme="dark"]) .axis.yaw {
    background-color: hsl(240, 35%, 32%);
  }

  @media only screen and (max-width: 650px) {
    th,
    td {
      padding: 4px 2px;
    }
  }
</style>

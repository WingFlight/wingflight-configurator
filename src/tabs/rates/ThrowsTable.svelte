<script>
  import { i18n } from "@/js/i18n.js";
  import { FC } from "@/js/fc.svelte.js";
  import {
    STICK_THROW_MIN,
    STICK_THROW_MAX,
    THROW_EXPO_MAX,
  } from "@/js/BaseMode.js";

  import NumberInput from "@/components/NumberInput.svelte";
  import Section from "@/components/Section.svelte";

  const AXES = [
    { key: "roll", label: "axisROLL", index: 0 },
    { key: "pitch", label: "axisPITCH", index: 1 },
    { key: "yaw", label: "axisYAW", index: 2 },
  ];
</script>

<Section label="rateSetupThrows" summary="rateSetupThrowsHelp">
  <table class="grid">
    <thead>
      <tr>
        <th></th>
        <th>{$i18n.t("rateSetupThrow")}</th>
        <th>{$i18n.t("rateSetupThrowExpo")}</th>
      </tr>
    </thead>
    <tbody>
      {#each AXES as axis (axis.key)}
        <tr>
          <td class="axis {axis.key}">{$i18n.t(axis.label)}</td>
          <td>
            <NumberInput
              min={STICK_THROW_MIN}
              max={STICK_THROW_MAX}
              step={1}
              bind:value={FC.BASE_MODE_CONFIG.stick_throw[axis.index]}
            />
          </td>
          <td>
            <NumberInput
              min={0}
              max={THROW_EXPO_MAX}
              step={1}
              bind:value={FC.BASE_MODE_CONFIG.throw_expo[axis.index]}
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

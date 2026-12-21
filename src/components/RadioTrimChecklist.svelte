<script>
  import { i18n } from "@/js/i18n.js";
  import { RADIO_TRIM_STEPS } from "@/js/radio_trim_upgrade.js";

  // acknowledgeable: show the "I will change my radio" checkbox and bind its
  // state, so the caller can hold back the restore until it is ticked.
  let { acknowledgeable = false, acknowledged = $bindable(false) } = $props();
</script>

<div class="radio-trim-checklist" role="alert">
  <p class="radio-trim-title">
    <span class="icon fas fa-exclamation-triangle" aria-hidden="true"></span>
    {$i18n.t("radioTrimUpgradeTitle")}
  </p>
  <p>{$i18n.t("radioTrimUpgradeIntro")}</p>
  <ol>
    {#each RADIO_TRIM_STEPS as key (key)}
      <!-- eslint-disable-next-line svelte/no-at-html-tags -->
      <li>{@html $i18n.t(key)}</li>
    {/each}
  </ol>
  {#if acknowledgeable}
    <label class="ack">
      <input type="checkbox" bind:checked={acknowledged} />
      {$i18n.t("radioTrimUpgradeAcknowledge")}
    </label>
  {/if}
</div>

<style lang="scss">
  .radio-trim-checklist {
    margin: 10px 0;
    padding: 12px 14px;
    border: 2px solid var(--error);
    border-left-width: 6px;
    border-radius: var(--radius-sm);
    background-color: color-mix(
      in srgb,
      var(--error) 10%,
      var(--color-surface)
    );
    color: var(--color-text);
    line-height: 1.5;

    p {
      margin: 0 0 8px;
    }
  }

  .radio-trim-title {
    font-weight: 700;
    font-size: 1.05rem;

    .icon {
      color: var(--error);
      margin-right: 6px;
    }
  }

  ol {
    margin: 0 0 4px;
    padding-left: 1.4em;

    li {
      margin-bottom: 6px;
    }
  }

  .ack {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 8px;
    padding-top: 8px;
    border-top: 1px solid
      color-mix(in srgb, var(--error) 40%, var(--color-border));
    font-weight: 600;
    cursor: pointer;
  }
</style>

<script>
  import { slide } from "svelte/transition";

  import { FC } from "@/js/fc.svelte.js";
  import { i18n } from "@/js/i18n.js";
  import {
    RX_INPUT_BACKUP_MODE_PRIORITY,
    RX_INPUT_BACKUP_MODE_VOTE,
  } from "@/js/RxInputBackup.js";

  import Field from "@/components/Field.svelte";
  import Section from "@/components/Section.svelte";
  import SubSection from "@/components/SubSection.svelte";
  import Tooltip from "@/components/Tooltip.svelte";
  import WarningNote from "@/components/notes/WarningNote.svelte";

  let status = $derived(FC.RX_INPUT_BACKUP_STATUS);
</script>

<!-- Shown with both backups assigned, on firmware that has receiver voting -->
<Section label="receiverVotingTitle">
  <SubSection>
    <Field id="rx-backup-mode" label="receiverVotingMode">
      {#snippet tooltip()}
        <Tooltip help="receiverVotingModeHelp" />
      {/snippet}
      <select id="rx-backup-mode" bind:value={FC.RX_INPUT_BACKUP_CONFIG.mode}>
        <option value={RX_INPUT_BACKUP_MODE_PRIORITY}>
          {$i18n.t("receiverVotingModePriority")}
        </option>
        <option value={RX_INPUT_BACKUP_MODE_VOTE}>
          {$i18n.t("receiverVotingModeVote")}
        </option>
      </select>
    </Field>
    {#if status.voting}
      <Field id="rx-vote-status" label="receiverVotingStatus">
        <span id="rx-vote-status">
          {status.allAgree
            ? $i18n.t("receiverVotingAgree")
            : $i18n.t("receiverVotingDisagree")}
        </span>
      </Field>
    {/if}
    {#if FC.RX_INPUT_BACKUP_CONFIG.mode === RX_INPUT_BACKUP_MODE_VOTE}
      <div transition:slide>
        <WarningNote message="receiverVotingWarning" />
      </div>
    {/if}
  </SubSection>
</Section>

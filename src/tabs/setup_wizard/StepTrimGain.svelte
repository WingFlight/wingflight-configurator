<script>
  import { getContext, onDestroy, onMount } from "svelte";

  import { baseModeWriteRefused } from "@/js/BaseMode.js";
  import { FC } from "@/js/fc.svelte.js";
  import { i18n } from "@/js/i18n.js";
  import { MSPCodes } from "@/js/msp/MSPCodes.js";

  import { resetToOff } from "@/tabs/adjustments/util.js";

  import AxisIcon from "./AxisIcon.svelte";
  import KnobArt from "./KnobArt.svelte";
  import RadioMixGuide from "./RadioMixGuide.svelte";
  import { movedChannel } from "./receiver.js";
  import {
    DAMPED_LOCK,
    GAIN_MAX,
    GAIN_MIN,
    MASTER_GAIN,
    channelOf,
    gainMode,
    gainRange,
    lockBlocker,
    lockCentreFor,
    lockRange,
    lockValue,
    mappedValue,
    slotFor,
  } from "./trimGain.js";

  // Each control is found by moving it: the AUX channel that clearly moves
  // most from where it was when Detect was clicked. Ranges are sent as soon
  // as they are set, so the knob works on the bench straight away; Save
  // writes them to EEPROM.
  const wiz = getContext("setupWizard");

  const AXES = ["roll", "pitch", "yaw"];
  const AUX_OFFSET = 4; // AUX1 is the fifth channel
  const LISTEN_MS = 15000;
  // A gain knob moves its channel a long way.
  const MOVE_US = 250;

  let poller;
  let polling = false;
  let listening = $state(null); // { axis: "roll" | "pitch" | "yaw" | "lock" | null }
  let start = [];
  let peaks = [];
  let listenTimer;

  onMount(() => {
    poller = setInterval(async () => {
      if (polling) return;
      polling = true;
      await MSP.promise(MSPCodes.MSP_RC);
      polling = false;
      if (listening) detect();
    }, 100);
  });

  onDestroy(() => {
    clearInterval(poller);
    clearTimeout(listenTimer);
  });

  function auxValues() {
    return FC.RC.channels.slice(AUX_OFFSET, FC.RC.active_channels);
  }

  function auxValue(aux) {
    return aux === null ? null : (FC.RC.channels[AUX_OFFSET + aux] ?? null);
  }

  function listen(axis = null) {
    clearTimeout(listenTimer);
    start = auxValues();
    peaks = start.map(() => 0);
    lockRefused = null;
    listening = { axis };
    listenTimer = setTimeout(() => (listening = null), LISTEN_MS);
  }

  function cancel() {
    clearTimeout(listenTimer);
    listening = null;
  }

  function isListening(axis = null) {
    return listening !== null && listening.axis === axis;
  }

  async function detect() {
    const now = auxValues();
    peaks = peaks.map((p, i) =>
      Math.max(p, Math.abs((now[i] ?? 0) - (start[i] ?? 0))),
    );
    const aux = movedChannel(peaks, [], MOVE_US);
    if (aux < 0) return;
    const { axis } = listening;
    cancel();
    if (axis === "lock") {
      await assignLock(aux);
    } else if (axis) {
      await writeRange(gainRange(axis, aux));
    } else {
      for (const a of AXES) await writeRange(gainRange(a, aux));
    }
  }

  //// Adjustment slots.

  let ranges = $derived(FC.ADJUSTMENT_RANGES ?? []);
  let full = $state(false);

  async function writeRange(range) {
    const index = slotFor(FC.ADJUSTMENT_RANGES, range.adjFunction);
    if (index < 0) {
      full = true;
      return;
    }
    FC.ADJUSTMENT_RANGES[index] = range;
    await sendSlot(index);
  }

  async function removeFunction(adjFunction) {
    const index = FC.ADJUSTMENT_RANGES.findIndex(
      (r) => r?.adjFunction === adjFunction,
    );
    if (index < 0) return;
    resetToOff(FC.ADJUSTMENT_RANGES[index]);
    await sendSlot(index);
  }

  async function sendSlot(index) {
    await new Promise((resolve) =>
      mspHelper.sendAdjustmentRange(index, resolve),
    );
    wiz.markChanged();
  }

  function rangeOf(adjFunction) {
    return ranges.find((r) => r?.adjFunction === adjFunction) ?? null;
  }

  // Live value of a mapped range, from where its channel is now.
  function liveValue(adjFunction) {
    const range = rangeOf(adjFunction);
    const position = range ? auxValue(range.adjChannel) : null;
    return position ? mappedValue(range, position) : null;
  }

  //// Gain.

  let mode = $state(gainMode(FC.ADJUSTMENT_RANGES ?? []));

  async function chooseMode(value) {
    if (mode === value) return;
    cancel();
    const was = mode;
    mode = value;
    if (value === "none") {
      for (const a of AXES) await removeFunction(MASTER_GAIN[a]);
    } else if (value === "single" && was === "separate") {
      // Keep the roll knob for all three.
      const aux = channelOf(FC.ADJUSTMENT_RANGES, MASTER_GAIN.roll);
      if (aux !== null) {
        for (const a of AXES) await writeRange(gainRange(a, aux));
      }
    }
  }

  let singleChannel = $derived(channelOf(ranges, MASTER_GAIN.roll));
  // Every knob the chosen gain mode needs is on a channel: one for a single
  // knob, one per axis otherwise.
  let gainAssigned = $derived(
    mode === "single"
      ? singleChannel !== null
      : AXES.every((axis) => channelOf(ranges, MASTER_GAIN[axis]) !== null),
  );

  //// DAMPED lock knob. Center is the strength saved in the PID profile, so
  //// assigning the knob sets that too, and removing it turns the lock off.

  let hasLock = $derived(FC.BASE_MODE_CONFIG.hasDampedLock);
  let lockChannel = $derived(channelOf(ranges, DAMPED_LOCK));
  let lockMode = $state(
    channelOf(FC.ADJUSTMENT_RANGES ?? [], DAMPED_LOCK) === null
      ? "none"
      : "knob",
  );
  let lockRefused = $state(null); // { aux, blocker } of the last Detect
  let lockWriteFailed = $state(false);
  let lockLive = $derived.by(() => {
    const position = auxValue(lockChannel);
    if (!position || rangeOf(DAMPED_LOCK)?.adjStep) return null;
    return lockValue(FC.BASE_MODE_CONFIG.damped_lock, position);
  });
  // Set up elsewhere on a channel the firmware ignores it on.
  let lockProblem = $derived.by(() => {
    if (lockRefused) return lockRefused;
    if (lockChannel === null) return null;
    const blocker = lockBlocker(ranges, FC.MODE_RANGES ?? [], lockChannel);
    return blocker && { aux: lockChannel, blocker };
  });

  // False when the FC refused it (armed).
  async function writeLockStrength(strength) {
    const before = FC.BASE_MODE_CONFIG.damped_lock;
    if (before === strength) return true;
    FC.BASE_MODE_CONFIG.damped_lock = strength;
    const response = await MSP.promise(
      MSPCodes.MSP2_WING_SET_BASE_MODE_CONFIG,
      mspHelper.crunch(MSPCodes.MSP2_WING_SET_BASE_MODE_CONFIG),
    );
    lockWriteFailed = baseModeWriteRefused(response);
    if (lockWriteFailed) {
      FC.BASE_MODE_CONFIG.damped_lock = before;
      return false;
    }
    wiz.markChanged();
    return true;
  }

  async function assignLock(aux) {
    const blocker = lockBlocker(
      FC.ADJUSTMENT_RANGES,
      FC.MODE_RANGES ?? [],
      aux,
    );
    if (blocker) {
      lockRefused = { aux, blocker };
      return;
    }
    if (slotFor(FC.ADJUSTMENT_RANGES, DAMPED_LOCK) < 0) {
      full = true;
      return;
    }
    const strength = lockCentreFor(
      FC.ADJUSTMENT_RANGES,
      FC.BASE_MODE_CONFIG.damped_lock,
    );
    if (await writeLockStrength(strength)) await writeRange(lockRange(aux));
  }

  async function chooseLock(value) {
    if (lockMode === value) return;
    cancel();
    lockRefused = null;
    // Nothing to undo when the knob was never found: a strength set on the
    // Profiles tab stays.
    if (value === "none" && lockChannel !== null) {
      if (!(await writeLockStrength(0))) return;
      await removeFunction(DAMPED_LOCK);
    }
    lockMode = value;
  }

  function modeUse(id) {
    const box = FC.AUX_CONFIG_IDS?.indexOf(id) ?? -1;
    return $i18n.t("setupWizardModeUse", {
      1: box >= 0 ? FC.AUX_CONFIG[box] : id,
    });
  }

  function blockerName(blocker) {
    return blocker === "profile"
      ? $i18n.t("setupWizardLockProfileUse")
      : modeUse(blocker.id);
  }

  //// Shared channels. Allowed (it is the user's radio), but flagged: two
  //// gains on one channel move together, and a knob on a switch channel
  //// changes whenever that switch is flicked.

  function axisName(axis) {
    return $i18n.t(`setupWizardAxis_${axis}`);
  }

  let users = $derived.by(() => {
    const list = [];
    if (mode === "single") {
      list.push({
        key: "gain",
        label: $i18n.t("setupWizardGainUse"),
        aux: singleChannel,
      });
    } else if (mode === "separate") {
      for (const axis of AXES) {
        list.push({
          key: `gain-${axis}`,
          label: $i18n.t("setupWizardGainAxisUse", { 1: axisName(axis) }),
          aux: channelOf(ranges, MASTER_GAIN[axis]),
        });
      }
    }
    if (hasLock) {
      list.push({
        key: "lock",
        label: $i18n.t("setupWizardLockUse"),
        aux: lockChannel,
      });
    }
    (FC.MODE_RANGES ?? []).forEach((r, i) => {
      if (!(r.range.start < r.range.end)) return;
      list.push({
        key: `mode-${i}`,
        label: modeUse(r.id),
        aux: r.auxChannelIndex,
      });
    });
    return list.filter((u) => u.aux !== null);
  });

  // The other things on the same channel as `key`, by name (each once).
  function sharedWith(key) {
    const own = users.find((u) => u.key === key);
    if (!own) return [];
    const labels = users
      .filter((u) => u.key !== key && u.aux === own.aux)
      .map((u) => u.label);
    return [...new Set(labels)];
  }
</script>

{#snippet channelRow(axis, adjFunction, unit)}
  {@const aux = channelOf(ranges, adjFunction)}
  {@const value = liveValue(adjFunction)}
  {@const shared =
    aux === null ? [] : sharedWith(axis ? `gain-${axis}` : "gain")}
  <li
    class={[
      "row",
      isListening(axis) && "listening",
      shared.length > 0 && "shared",
    ]}
  >
    {#if axis}
      <AxisIcon {axis} size={28} />
      <span class="row-name">{$i18n.t(`setupWizardAxis_${axis}`)}</span>
    {:else}
      <span class="row-name">{$i18n.t("setupWizardGainAllAxes")}</span>
    {/if}
    <span class="row-state">
      {#if isListening(axis)}
        <span class="prompt">{$i18n.t("setupWizardGainTurn")}</span>
        <button class="btn" onclick={cancel}>{$i18n.t("cancel")}</button>
      {:else if aux !== null}
        <span class="assigned">
          {$i18n.t("setupWizardGainChannel", { 1: aux + 5 })}
          {#if value !== null}
            <span class="value">{value}{unit}</span>
          {/if}
        </span>
        <button class="btn" onclick={() => listen(axis)}>
          {$i18n.t("setupWizardModesChange")}
        </button>
      {:else}
        <span class="muted">{$i18n.t("setupWizardModesNotAssigned")}</span>
        <button class="btn" onclick={() => listen(axis)}>
          {$i18n.t("setupWizardGainDetect")}
        </button>
      {/if}
    </span>
    {#if shared.length > 0 && !isListening(axis)}
      <span class="shared-text">
        <i class="fas fa-exclamation-triangle" aria-hidden="true"></i>
        {$i18n.t("setupWizardGainShared", {
          1: aux + 5,
          2: shared.join(", "),
        })}
      </span>
    {/if}
  </li>
{/snippet}

<p>{$i18n.t("setupWizardGainIntro")}</p>

{#if full}
  <div class="note">{$i18n.t("setupWizardGainFull")}</div>
{/if}

<!-- Gain -->
<section class="card">
  <div class="card-head">
    <KnobArt
      value={liveValue(MASTER_GAIN.roll) ?? 100}
      min={GAIN_MIN}
      max={GAIN_MAX}
    />
    <div class="card-text">
      <h3>{$i18n.t("setupWizardGainTitle")}</h3>
      <span class="muted">{$i18n.t("setupWizardGainText")}</span>
    </div>
  </div>

  <div class="tiles three" role="radiogroup">
    {#each ["single", "separate", "none"] as value (value)}
      <button
        type="button"
        role="radio"
        aria-checked={mode === value}
        class={["tile", mode === value && "selected"]}
        onclick={() => chooseMode(value)}
      >
        <span class="tile-name">
          {$i18n.t(`setupWizardGainMode_${value}`)}
          {#if mode === value}
            <i class="fas fa-check-circle" aria-hidden="true"></i>
          {/if}
        </span>
        {#if value === "single"}
          <span class="tag">{$i18n.t("setupWizardRecommended")}</span>
        {/if}
        <span class="muted">{$i18n.t(`setupWizardGainModeHelp_${value}`)}</span>
      </button>
    {/each}
  </div>

  {#if mode === "single" || mode === "separate"}
    <RadioMixGuide kind="knob" done={gainAssigned} />
  {/if}

  {#if mode === "single"}
    <ul class="rows">
      {@render channelRow(null, MASTER_GAIN.roll, "%")}
    </ul>
    {#if singleChannel !== null}
      <p class="muted">{$i18n.t("setupWizardGainCentre")}</p>
    {/if}
  {:else if mode === "separate"}
    <ul class="rows">
      {#each AXES as axis (axis)}
        {@render channelRow(axis, MASTER_GAIN[axis], "%")}
      {/each}
    </ul>
    <p class="muted">{$i18n.t("setupWizardGainCentre")}</p>
  {/if}
</section>

<!-- DAMPED lock -->
{#if hasLock}
  {@const lockShared =
    lockChannel === null || lockProblem ? [] : sharedWith("lock")}
  <section class="card">
    <div class="card-head">
      <KnobArt
        value={lockLive ?? FC.BASE_MODE_CONFIG.damped_lock}
        min={0}
        max={100}
      />
      <div class="card-text">
        <h3>{$i18n.t("setupWizardLockTitle")}</h3>
        <span class="muted">{$i18n.t("setupWizardLockText")}</span>
      </div>
    </div>

    <div class="tiles three" role="radiogroup">
      {#each ["knob", "none"] as value (value)}
        <button
          type="button"
          role="radio"
          aria-checked={lockMode === value}
          class={["tile", lockMode === value && "selected"]}
          onclick={() => chooseLock(value)}
        >
          <span class="tile-name">
            {$i18n.t(`setupWizardLockMode_${value}`)}
            {#if lockMode === value}
              <i class="fas fa-check-circle" aria-hidden="true"></i>
            {/if}
          </span>
          <span class="muted">
            {$i18n.t(`setupWizardLockModeHelp_${value}`)}
          </span>
        </button>
      {/each}
    </div>

    {#if lockWriteFailed}
      <div class="note">{$i18n.t("setupWizardLockRefused")}</div>
    {/if}

    {#if lockMode === "knob"}
      {#if mode === "none"}
        <RadioMixGuide kind="knob" done={lockChannel !== null} />
      {/if}
      <ul class="rows">
        <li
          class={[
            "row",
            isListening("lock") && "listening",
            (lockProblem || lockShared.length > 0) && "shared",
          ]}
        >
          <span class="row-name">{$i18n.t("setupWizardLockTitle")}</span>
          <span class="row-state">
            {#if isListening("lock")}
              <span class="prompt">{$i18n.t("setupWizardGainTurn")}</span>
              <button class="btn" onclick={cancel}>
                {$i18n.t("cancel")}
              </button>
            {:else}
              {#if lockChannel !== null}
                <span class="assigned">
                  {$i18n.t("setupWizardGainChannel", { 1: lockChannel + 5 })}
                  {#if lockLive !== null}
                    <span class="value">{lockLive}%</span>
                  {/if}
                </span>
              {:else}
                <span class="muted">
                  {$i18n.t("setupWizardModesNotAssigned")}
                </span>
              {/if}
              <button class="btn" onclick={() => listen("lock")}>
                {lockChannel !== null
                  ? $i18n.t("setupWizardModesChange")
                  : $i18n.t("setupWizardGainDetect")}
              </button>
            {/if}
          </span>
          {#if !isListening("lock") && (lockProblem || lockShared.length > 0)}
            <span class="shared-text">
              <i class="fas fa-exclamation-triangle" aria-hidden="true"></i>
              {lockProblem
                ? $i18n.t("setupWizardLockBlocked", {
                    1: lockProblem.aux + 5,
                    2: blockerName(lockProblem.blocker),
                  })
                : $i18n.t("setupWizardGainShared", {
                    1: lockChannel + 5,
                    2: lockShared.join(", "),
                  })}
            </span>
          {/if}
        </li>
      </ul>
      {#if lockChannel !== null}
        <p class="muted">
          {$i18n.t("setupWizardLockCentre", {
            1: FC.BASE_MODE_CONFIG.damped_lock,
          })}
        </p>
      {/if}
    {:else if FC.BASE_MODE_CONFIG.damped_lock > 0}
      <p class="muted">
        {$i18n.t("setupWizardLockFixed", {
          1: FC.BASE_MODE_CONFIG.damped_lock,
        })}
      </p>
    {/if}
  </section>
{/if}

<div>
  <button class="btn" onclick={() => wiz.openTab("adjustments")}>
    {$i18n.t("setupWizardOpenAdjustments")}
  </button>
</div>

<style lang="scss">
  .btn {
    @extend %button;
  }

  p {
    margin: 0;
    max-width: 70ch;
  }

  .card {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 14px 16px;
    border: 1px solid var(--color-border-soft);
    border-radius: var(--radius-md);
    background-color: var(--color-surface-sunken);
  }

  .card-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px 24px;
  }

  .card-text {
    display: flex;
    flex-direction: column;
    gap: 4px;
    flex: 1 1 260px;
  }

  h3 {
    margin: 0;
    font-size: 1.05em;
    font-weight: 700;
  }

  //// Choice tiles.

  .tiles {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 10px;

    &.three {
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
    }
  }

  .tile {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 4px;
    padding: 12px 14px;
    border: 1px solid var(--color-border-soft);
    border-radius: var(--radius-md);
    background-color: var(--color-surface);
    color: var(--color-text);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition:
      border-color var(--animation-speed),
      background-color var(--animation-speed),
      box-shadow var(--animation-speed);

    &:hover {
      border-color: var(--color-border);
    }

    &:focus-visible {
      outline: none;
      box-shadow: 0 0 0 3px var(--color-focus-ring);
    }

    &.selected {
      border-color: var(--color-accent-500);
      background-color: var(--color-accent-soft);
      box-shadow: inset 0 0 0 1px var(--color-accent-500);
    }

    i {
      color: var(--color-accent-500);
    }
  }

  .tile-name {
    display: flex;
    align-items: center;
    gap: 6px;
    font-weight: 700;
  }

  .tag {
    padding: 1px 8px;
    border-radius: var(--radius-pill);
    background-color: var(--color-accent-500);
    color: var(--color-accent-fg);
    font-size: 0.75em;
    font-weight: 600;
  }

  //// One row per control.

  .rows {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
    padding: 8px 12px;
    border: 1px solid var(--color-border-soft);
    border-radius: var(--radius-md);
    background-color: var(--color-surface);
    transition: border-color var(--animation-speed);

    &.listening {
      border-color: var(--color-accent-500);
      box-shadow: inset 0 0 0 1px var(--color-accent-500);
    }

    &.shared:not(.listening) {
      border-color: var(--color-yellow-500);
    }
  }

  // Full width, under the row's name and channel.
  .shared-text {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-basis: 100%;
    color: var(--color-yellow-500);
    font-size: 0.85em;
    font-weight: 600;
  }

  .row-name {
    min-width: 6em;
    font-weight: 600;
  }

  .row-state {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
    margin-left: auto;
  }

  .assigned {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    font-variant-numeric: tabular-nums;
  }

  .value {
    min-width: 5ch;
    padding: 1px 8px;
    border-radius: var(--radius-sm);
    background-color: var(--color-accent-soft);
    color: var(--color-accent-500);
    font-weight: 700;
    text-align: center;
  }

  .prompt {
    font-weight: 600;
    animation: waiting 0.8s ease-in-out infinite alternate;
  }

  @keyframes waiting {
    from {
      opacity: 0.45;
    }

    to {
      opacity: 1;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .prompt {
      animation: none;
    }
  }

  .note {
    padding: 10px 14px;
    border: 1px solid var(--color-yellow-500);
    border-radius: var(--radius-sm);
    background-color: color-mix(
      in srgb,
      var(--color-yellow-500) 10%,
      transparent
    );
  }

  .muted {
    color: var(--color-text-soft);
    font-size: 0.9em;
  }
</style>

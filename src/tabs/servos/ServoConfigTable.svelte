<script>
  import { CONFIGURATOR } from "@/js/configurator.svelte.js";
  import { FC } from "@/js/fc.svelte.js";
  import { i18n } from "@/js/i18n.js";
  import { ServoBalanceCurve } from "@/js/ServoBalanceCurve.js";
  import { SERVO_NAME_LENGTH } from "@/js/ServoNames.js";
  import { requestCurveView } from "@/js/curveNav.svelte.js";
  import { Mixer } from "@/js/Mixer.js";
  import {
    servoCenterRange,
    servoSignalRange,
    servoTravelLimited,
    servoTravelRange,
    servoUsableTravel,
  } from "@/js/servoLimits.js";
  import {
    axisGainsFromInputs,
    outputTravelReach,
  } from "@/tabs/setup_wizard/surfaces.js";

  import HelpIcon from "@/components/HelpIcon.svelte";
  import NumberInput from "@/components/NumberInput.svelte";
  import Switch from "@/components/Switch.svelte";
  import TravelGauge from "@/tabs/setup_wizard/TravelGauge.svelte";

  // Each servo: { index, mspIndex, label, hasPwm, hasBus }. Every setting is
  // the same for all of them.
  // onCurveClick(servoIndex): the balance curve indicator was clicked. Without
  // it the indicator opens the servo's curve on the Curves tab.
  let { servos, onFieldChange, onNameChange, onCurveClick } = $props();

  const FLAG_REVERSE = 1;

  const scaleMin = 50;

  // Firmware with servo names fills FC.SERVO_NAMES (MSP2_WING_SERVO_NAMES)
  let namesSupported = $derived(Array.isArray(FC.SERVO_NAMES));

  // Mobile view (see markup below): the desktop grid has up to 10 columns
  // of tiny inputs, which doesn't survive shrinking to phone width no
  // matter how it's squeezed -- so below that width this becomes a list of
  // servos you tap into one at a time, each opening a single-column form
  // with every field at a legible size, mirroring the list->editor pattern
  // wingflight-lua-ethos-suite uses for the same reason (servos_pwm.lua).
  let selectedIndex = $state(null);
  let selectedServo = $derived(
    servos.find((servo) => servo.index === selectedIndex) ?? null,
  );

  // Guards against a stale selection surviving a prop change this table
  // instance doesn't otherwise react to (e.g. a bus channel count lowered
  // while the detail view of a servo past it is open).
  $effect(() => {
    if (
      selectedIndex !== null &&
      !servos.some((servo) => servo.index === selectedIndex)
    ) {
      selectedIndex = null;
    }
  });

  // CSS Grid instead of a <table>: HTML tables with border-collapse are
  // prone to sub-pixel row-height rounding that visibly accumulates over
  // many rows (fine at row 1, drifted by row 10+) -- a grid sizes every row
  // independently and doesn't have that failure mode.
  //
  // Column widths are kept as a plain array (rather than hand-typed into
  // the grid-template-columns string, as before) so gridMinWidth below can
  // be computed from the exact same numbers instead of a second,
  // independently-hand-typed guess that could drift out of sync with it.
  const INDEX_COL = 44;
  const VALUE_COL = 100;
  const NAME_COL = 90;
  // Wide enough for the Reverse label + help icon on one line for most
  // locales (English "Reverse", German "Umkehr", ...) -- header-label-narrow
  // below still wraps the icon as a fallback for longer translations (e.g.
  // Bulgarian "Реверсиране") rather than relying on this width alone.
  const REVERSE_COL = 90;
  // No fixed column for the trailing Signal meter (it's the 1fr track), but
  // it still needs *some* room to be legible -- this is roughly its
  // meter-label and warning icon plus a usable stretch of the travel gauge.
  const SIGNAL_MIN_WIDTH = 130;
  const COLUMN_GAP = 4;

  let columnWidths = $derived.by(() => {
    const cols = [INDEX_COL]; // Servo #
    if (namesSupported) cols.push(NAME_COL);
    cols.push(VALUE_COL); // Center
    cols.push(VALUE_COL, VALUE_COL, VALUE_COL, VALUE_COL); // Min, Max, Scale neg/pos
    if (CONFIGURATOR.expertMode) {
      cols.push(VALUE_COL); // Speed
    }
    cols.push(REVERSE_COL); // Reverse
    return cols;
  });

  let gridColumns = $derived(
    `${columnWidths.map((w) => `${w}px`).join(" ")} 1fr`,
  );

  // The narrowest this table's *current* column set (which varies with
  // Expert Mode) can get
  // before it needs its own horizontal scrollbar -- compared against the
  // actually-measured available width below to decide whether to show the
  // grid at all, rather than guessing a single fixed viewport breakpoint
  // that can't account for the sidebar or for which column set is active.
  let gridMinWidth = $derived(
    columnWidths.reduce((sum, w) => sum + w, 0) +
      columnWidths.length * COLUMN_GAP + // one gap before each column, including before the trailing Signal track
      SIGNAL_MIN_WIDTH,
  );

  // Measured via bind:clientWidth below. Starts at 0 before the first
  // layout pass, during which showCompact defaults to true (see below) --
  // briefly showing the compact list first on a wide screen reads better
  // than briefly showing an overflowing grid.
  let containerWidth = $state(0);
  let showCompact = $derived(
    containerWidth === 0 || containerWidth < gridMinWidth,
  );

  // Min/Max keep what's typed. The firmware limits them against the center
  // when it works out the output (see servoLimits.js), and limitTitle() says
  // how much is used.
  function bounds(_servo, field) {
    if (field === "mid") return servoCenterRange();
    // Min is at or below the center and Max at or above it, as the FC keeps
    // them (validateAndFixServoConfig()).
    const travel = servoTravelRange();
    if (field === "min") return { min: travel.min, max: 0 };
    if (field === "max") return { min: 0, max: travel.max };
    return {};
  }

  function limited(servo) {
    return servoTravelLimited(FC.SERVO_CONFIG[servo.index]);
  }

  function limitTitle(servo, field) {
    if (!limited(servo)[field]) {
      return undefined;
    }
    const config = FC.SERVO_CONFIG[servo.index];
    const signal = servoSignalRange();
    return $i18n.t("servoTravelLimitedHelp", {
      1: config.mid,
      2: servoUsableTravel(config)[field],
      3: field === "max" ? signal.max : signal.min,
    });
  }

  function flag(index, mask) {
    return (FC.SERVO_CONFIG[index].flags & mask) !== 0;
  }

  // Balance curves are edited in the Balance servos section (and on the
  // Curves tab), not in this table - this is just a
  // read-only "something's set" indicator so it's not invisible from the
  // Servos tab.
  function hasActiveCurve(servo) {
    const curve = FC.SERVO_CURVES?.[servo.index];
    return (
      !!curve &&
      !ServoBalanceCurve.compareCurve(curve, ServoBalanceCurve.nullCurve())
    );
  }

  function curveTooltip() {
    return $i18n.t("servoCurveActive");
  }

  let axisGains = $derived(axisGainsFromInputs(FC.MIXER_INPUTS));

  // How far full stick on every axis at once takes each side of the servo,
  // against the Min/Max it can actually use at this center -- the Setup
  // Wizard's travel check (surfaces.js travelReach()), live as Min/Max and
  // the scales are edited. Always returns limits and a center, so every row
  // gets the gauge; the full-stick fill is only there when `estimated`.
  function reach(servo) {
    const config = FC.SERVO_CONFIG[servo.index];
    const limits = servoUsableTravel(config);
    const curved = hasActiveCurve(servo);

    const r = outputTravelReach(
      FC.MIXER_RULES ?? [],
      Mixer.servoOutput(servo.mspIndex),
      { ...config, ...limits },
      axisGains,
      curved ? FC.SERVO_CURVES[servo.index] : null,
    );
    const base = { mid: config.mid };
    if (r?.estimated) return { ...r, ...base, mixed: true, curved };

    const side = (limit) => ({ us: 0, limit: Math.max(limit, 0), fraction: 0 });
    return {
      ...base,
      estimated: false,
      mixed: !!r,
      neg: side(-limits.min),
      pos: side(limits.max),
    };
  }

  function reachClips(r) {
    return !!r?.estimated && (r.neg.fraction > 1 || r.pos.fraction > 1);
  }

  function reachSide(side) {
    return $i18n.t("setupWizardTravelValue", {
      1: Math.round(side.fraction * 100),
      2: Math.round(side.us),
      3: side.limit,
    });
  }

  function reachTitle(r) {
    const lines = [];
    if (r.estimated) {
      const sides =
        `${$i18n.t("setupWizardTravelNeg")} ${reachSide(r.neg)}, ` +
        `${$i18n.t("setupWizardTravelPos")} ${reachSide(r.pos)}`;
      lines.push(
        reachClips(r)
          ? `${$i18n.t("servoTravelClips")}: ${sides}`
          : `${$i18n.t("servoTravelReach")}: ${sides}`,
      );
      if (r.curved) lines.push($i18n.t("servoTravelCurveIncluded"));
    } else if (r.mixed) {
      lines.push($i18n.t("servoTravelNotEstimated"));
    }
    return lines.length > 0 ? lines.join("\n") : undefined;
  }

  function setFlag(index, mask, enabled) {
    FC.SERVO_CONFIG[index].flags = enabled
      ? FC.SERVO_CONFIG[index].flags | mask
      : FC.SERVO_CONFIG[index].flags & ~mask;
  }
</script>

{#snippet nameField(servo)}
  <input
    class="name-input"
    type="text"
    maxlength={SERVO_NAME_LENGTH}
    placeholder={`S${servo.label}`}
    bind:value={FC.SERVO_NAMES[servo.index]}
    onchange={() => onNameChange(servo.index)}
  />
{/snippet}

{#snippet fieldLabel(labelKey, helpKey)}
  <span class="mobile-field-label">
    {$i18n.t(labelKey)}
    {#if helpKey}<HelpIcon>{$i18n.t(helpKey)}</HelpIcon>{/if}
  </span>
{/snippet}

{#snippet signal(servo, extraClass)}
  {@const r = reach(servo)}
  <span
    class={["servo-signal", extraClass, reachClips(r) && "clips"]}
    title={reachTitle(r)}
  >
    <span class="gauge">
      <TravelGauge servo={servo.index} reach={r} mid={r.mid} />
    </span>
    {#if reachClips(r)}
      <em class="fas fa-exclamation-triangle travel-warning" aria-hidden="true"
      ></em>
    {/if}
    <span class="meter-label">{FC.SERVO_DATA[servo.index] ?? 0}</span>
  </span>
{/snippet}

{#snippet curveIconSvg()}
  <svg
    class="curve-icon"
    width="1em"
    height="1em"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2.5"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d="M3 18 C 7 18, 7 6, 12 6 C 17 6, 17 18, 21 18" />
  </svg>
{/snippet}

{#snippet curveIcon(servo)}
  <button
    type="button"
    class="curve-icon-btn"
    onclick={() =>
      onCurveClick
        ? onCurveClick(servo.index)
        : requestCurveView("servo", servo.index)}
    title={$i18n.t("servoCurveEdit")}
    aria-label={$i18n.t("servoCurveEdit")}
  >
    {@render curveIconSvg()}
  </button>
{/snippet}

<div class="responsive-table" bind:clientWidth={containerWidth}>
  {#if !showCompact}
    <div class="servo-config desktop-table">
      <div class="header-row" style="grid-template-columns: {gridColumns}">
        <span>{$i18n.t("servoNumber")}</span>
        {#if namesSupported}
          <span class="header-label-flex">
            <span>{$i18n.t("servoName")}</span>
            <HelpIcon>{$i18n.t("servoNameHelp")}</HelpIcon>
          </span>
        {/if}
        <span class="header-label-flex">
          <span>{$i18n.t("servoMid")}</span>
          <HelpIcon>{$i18n.t("servoMidHelp")}</HelpIcon>
        </span>
        <span class="header-label-flex">
          <span>{$i18n.t("servoMin")}</span>
          <HelpIcon>{$i18n.t("servoMinHelp")}</HelpIcon>
        </span>
        <span class="header-label-flex">
          <span>{$i18n.t("servoMax")}</span>
          <HelpIcon>{$i18n.t("servoMaxHelp")}</HelpIcon>
        </span>
        <span class="header-label-flex">
          <span>{$i18n.t("servoScaleNeg")}</span>
          <HelpIcon>{$i18n.t("servoScaleNegHelp")}</HelpIcon>
        </span>
        <span class="header-label-flex">
          <span>{$i18n.t("servoScalePos")}</span>
          <HelpIcon>{$i18n.t("servoScalePosHelp")}</HelpIcon>
        </span>
        {#if CONFIGURATOR.expertMode}
          <span class="header-label-flex">
            <span>{$i18n.t("servoSpeed")}</span>
            <HelpIcon>{$i18n.t("servoSpeedHelp")}</HelpIcon>
          </span>
        {/if}
        <span class="header-label-flex header-label-narrow">
          <span>{$i18n.t("servoReverse")}</span>
          <HelpIcon>{$i18n.t("servoReverseHelp")}</HelpIcon>
        </span>
        <span class="header-label-flex">
          <span>{$i18n.t("servoSignal")}</span>
          <HelpIcon>{$i18n.t("servoSignalHelp")}</HelpIcon>
        </span>
      </div>

      {#each servos as servo (servo.index)}
        {@const config = FC.SERVO_CONFIG[servo.index]}
        <div class="servo-row" style="grid-template-columns: {gridColumns}">
          <span
            class="servo-index"
            title={hasActiveCurve(servo) ? curveTooltip(servo) : undefined}
          >
            {servo.label}
            {#if hasActiveCurve(servo)}{@render curveIcon(servo)}{/if}
          </span>
          {#if namesSupported}
            <span>{@render nameField(servo)}</span>
          {/if}
          <span>
            <NumberInput
              {...bounds(servo, "mid")}
              bind:value={config.mid}
              onchange={() => onFieldChange(servo.index)}
            />
          </span>
          <span
            class="travel-cell"
            class:limited={limited(servo).min}
            title={limitTitle(servo, "min")}
          >
            <NumberInput
              {...bounds(servo, "min")}
              bind:value={config.min}
              onchange={() => onFieldChange(servo.index)}
            />
          </span>
          <span
            class="travel-cell"
            class:limited={limited(servo).max}
            title={limitTitle(servo, "max")}
          >
            <NumberInput
              {...bounds(servo, "max")}
              bind:value={config.max}
              onchange={() => onFieldChange(servo.index)}
            />
          </span>
          <span>
            <NumberInput
              min={scaleMin}
              max="1000"
              bind:value={config.rneg}
              onchange={() => onFieldChange(servo.index)}
            />
          </span>
          <span>
            <NumberInput
              min={scaleMin}
              max="1000"
              bind:value={config.rpos}
              onchange={() => onFieldChange(servo.index)}
            />
          </span>
          {#if CONFIGURATOR.expertMode}
            <span>
              <NumberInput
                min="0"
                max="60000"
                bind:value={config.speed}
                onchange={() => onFieldChange(servo.index)}
              />
            </span>
          {/if}
          <span class="servo-checkbox">
            <Switch
              bind:checked={
                () => flag(servo.index, FLAG_REVERSE),
                (v) => setFlag(servo.index, FLAG_REVERSE, v)
              }
              onchange={() => onFieldChange(servo.index)}
            />
          </span>
          {@render signal(servo)}
        </div>
      {/each}
    </div>
  {:else}
    <div class="mobile-view">
      {#if selectedServo}
        {@const servo = selectedServo}
        {@const config = FC.SERVO_CONFIG[servo.index]}
        <div class="mobile-detail">
          <button
            type="button"
            class="mobile-back"
            onclick={() => (selectedIndex = null)}
          >
            <em class="fas fa-chevron-left"></em>
            {$i18n.t("servoListBack")}
          </button>

          <div class="mobile-detail-title">
            {$i18n.t("servoNumber")}
            <span
              class="mobile-detail-index"
              title={hasActiveCurve(servo) ? curveTooltip(servo) : undefined}
            >
              {servo.label}
              {#if hasActiveCurve(servo)}{@render curveIcon(servo)}{/if}
            </span>
          </div>

          {#if namesSupported}
            <div class="mobile-field">
              {@render fieldLabel("servoName", "servoNameHelp")}
              {@render nameField(servo)}
            </div>
          {/if}

          <div class="mobile-field">
            {@render fieldLabel("servoMid", "servoMidHelp")}
            <NumberInput
              {...bounds(servo, "mid")}
              bind:value={config.mid}
              onchange={() => onFieldChange(servo.index)}
            />
          </div>

          <div class="mobile-field">
            {@render fieldLabel("servoMin", "servoMinHelp")}
            <span
              class="travel-cell"
              class:limited={limited(servo).min}
              title={limitTitle(servo, "min")}
            >
              <NumberInput
                {...bounds(servo, "min")}
                bind:value={config.min}
                onchange={() => onFieldChange(servo.index)}
              />
            </span>
          </div>

          <div class="mobile-field">
            {@render fieldLabel("servoMax", "servoMaxHelp")}
            <span
              class="travel-cell"
              class:limited={limited(servo).max}
              title={limitTitle(servo, "max")}
            >
              <NumberInput
                {...bounds(servo, "max")}
                bind:value={config.max}
                onchange={() => onFieldChange(servo.index)}
              />
            </span>
          </div>

          <div class="mobile-field">
            {@render fieldLabel("servoScaleNeg", "servoScaleNegHelp")}
            <NumberInput
              min={scaleMin}
              max="1000"
              bind:value={config.rneg}
              onchange={() => onFieldChange(servo.index)}
            />
          </div>

          <div class="mobile-field">
            {@render fieldLabel("servoScalePos", "servoScalePosHelp")}
            <NumberInput
              min={scaleMin}
              max="1000"
              bind:value={config.rpos}
              onchange={() => onFieldChange(servo.index)}
            />
          </div>

          {#if CONFIGURATOR.expertMode}
            <div class="mobile-field">
              {@render fieldLabel("servoSpeed", "servoSpeedHelp")}
              <NumberInput
                min="0"
                max="60000"
                bind:value={config.speed}
                onchange={() => onFieldChange(servo.index)}
              />
            </div>
          {/if}

          <div class="mobile-field">
            {@render fieldLabel("servoReverse", "servoReverseHelp")}
            <Switch
              bind:checked={
                () => flag(servo.index, FLAG_REVERSE),
                (v) => setFlag(servo.index, FLAG_REVERSE, v)
              }
              onchange={() => onFieldChange(servo.index)}
            />
          </div>

          <div class="mobile-field">
            {@render fieldLabel("servoSignal", "servoSignalHelp")}
            {@render signal(servo)}
          </div>

          {#if reach(servo).mixed}
            {@const r = reach(servo)}
            <div class="mobile-field">
              {@render fieldLabel("servoTravelReach", null)}
              {#if r.estimated}
                <span class="mobile-reach">
                  {#each [{ s: r.neg, label: "setupWizardTravelNeg" }, { s: r.pos, label: "setupWizardTravelPos" }] as { s, label } (label)}
                    <span class={["reach-side", s.fraction > 1 && "clips"]}>
                      <span class="reach-side-label">{$i18n.t(label)}</span>
                      {reachSide(s)}
                    </span>
                  {/each}
                </span>
              {:else}
                <span class="mobile-reach-none">
                  {$i18n.t("servoTravelNotEstimatedShort")}
                </span>
              {/if}
            </div>
          {/if}
        </div>
      {:else}
        <div class="mobile-list">
          {#each servos as servo (servo.index)}
            {@const config = FC.SERVO_CONFIG[servo.index]}
            <button
              type="button"
              class="mobile-list-row"
              onclick={() => (selectedIndex = servo.index)}
            >
              <span
                class="mobile-row-index"
                title={hasActiveCurve(servo) ? curveTooltip(servo) : undefined}
              >
                {servo.label}
                {#if hasActiveCurve(servo)}{@render curveIconSvg()}{/if}
              </span>
              {#if FC.SERVO_NAMES?.[servo.index]}
                <span class="mobile-row-name"
                  >{FC.SERVO_NAMES[servo.index]}</span
                >
              {/if}
              {@render signal(servo, "mobile-row-signal")}
              <span class="mobile-row-mid"
                >{$i18n.t("servoMid")}: {config.mid}</span
              >
              {#if flag(servo.index, FLAG_REVERSE)}
                <span class="mobile-row-rev">{$i18n.t("servoReverse")}</span>
              {/if}
              <em class="fas fa-chevron-right mobile-row-chevron"></em>
            </button>
          {/each}
        </div>
      {/if}
    </div>
  {/if}
</div>

<style lang="scss">
  .servo-config {
    width: 100%;
    margin-top: 2px;
  }

  .header-row,
  .servo-row {
    display: grid;
    align-items: center;
    column-gap: 4px;
  }

  .header-row {
    padding: 4px;
    font-weight: 600;
    font-size: 0.75rem;
    text-align: center;

    color: var(--color-text-soft);
    background-color: var(--color-surface-float, var(--color-surface));
    border-bottom: 1px solid var(--color-border);
  }

  .header-label-flex {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0;
    white-space: nowrap;
  }

  .header-label-flex :global(.container) {
    margin-left: 2px;
  }

  // REVERSE_COL is sized for the label in most locales, but a long enough
  // translation (e.g. Bulgarian "Реверсиране") can still outrun it, and with
  // nowrap the overflow wouldn't respect the grid cell -- it'd bleed into
  // the Signal column instead of staying above the switch. Wrapping the
  // icon onto its own line as a fallback keeps the label centered over its
  // actual column at any text length.
  .header-label-narrow {
    flex-wrap: wrap;
    row-gap: 1px;
    white-space: normal;
  }

  .header-label-narrow :global(.container) {
    margin-left: 0;
  }

  .servo-row {
    padding: 4px;
    text-align: center;
    border-bottom: 1px solid var(--color-border);
  }

  .servo-index {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 3px;
    font-weight: 600;
  }

  // Shown below/beside a servo's number when it has a non-default balance
  // curve set on the Curves tab - not editable from here, just a "something's
  // set" flag so it isn't invisible from this tab. Reused on the desktop
  // index cell, the mobile detail title, and the mobile list row; stacked
  // under the number where the column is narrow (desktop), inline where
  // there's more room (mobile).
  // Sized in em (matched on the element itself too, as a belt-and-braces
  // fallback - see width/height="1em" on the <svg>) so it tracks whatever
  // font-size/line-height applies at each of its three call sites, instead
  // of a fixed px size that's right in one place and wrong in the others.
  .curve-icon {
    width: 1em;
    height: 1em;
    flex-shrink: 0;
    color: var(--color-accent, var(--accent));
  }

  // Clickable variant (desktop index cell, mobile detail title) - jumps to
  // this servo's curve on the Curves tab, see curveNav.svelte.js. Not used
  // in the mobile list row, which is itself already a <button> and can't
  // nest another one - that spot renders the plain curveIconSvg instead.
  .curve-icon-btn {
    display: inline-flex;
    padding: 2px;
    border: none;
    border-radius: var(--radius-xs);
    background: none;
    color: var(--color-accent, var(--accent));
    cursor: pointer;

    @media (hover: hover) {
      &:hover {
        background-color: var(--color-surface-float, var(--color-surface));
      }
    }
  }

  .mobile-detail-index {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }

  // Min/Max limited by the center: see limitTitle().
  .travel-cell.limited :global(input) {
    color: var(--error);
    font-weight: 700;
  }

  .servo-checkbox {
    display: flex;
    justify-content: center;
  }

  .servo-signal {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  // TravelGauge: its live dot and limit marks overhang the bar a little.
  .gauge {
    flex: 1;
    min-width: 0;
    padding: 4px 7px;
  }

  .travel-warning {
    flex-shrink: 0;
    font-size: 0.8rem;
    color: var(--color-status-bad);
  }

  .mobile-reach {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 2px;
    font-size: 0.8rem;
    font-variant-numeric: tabular-nums;
  }

  .reach-side.clips {
    color: var(--color-status-bad);
    font-weight: 600;
  }

  .reach-side-label {
    margin-right: 6px;
    color: var(--color-text-soft);
    font-weight: 600;
  }

  .mobile-reach-none {
    font-size: 0.8rem;
    text-align: right;
    color: var(--color-text-soft);
  }

  .meter-label {
    min-width: 34px;
    font-size: 0.7rem;
    font-weight: 600;
    text-align: right;

    color: var(--color-text-soft);
  }

  // Which of .desktop-table / .mobile-view renders is now decided in JS
  // (showCompact, from bind:clientWidth vs. the current column set's real
  // minimum width) rather than a fixed viewport media query -- a static
  // breakpoint can't account for the sidebar eating real width, or for
  // Expert Mode/bus-vs-PWM changing how many columns are actually in
  // play, so it either overflows on ordinary wide screens (breakpoint too
  // low) or loses the grid entirely on them (breakpoint pushed high enough
  // to compensate). See gridMinWidth in the script block.
  .responsive-table {
    width: 100%;
  }

  .mobile-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 6px 2px;
  }

  .mobile-list-row {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    padding: 10px 12px;
    border: 1px solid var(--color-border);
    border-radius: 6px;
    font: inherit;
    text-align: left;
    cursor: pointer;

    color: var(--color-text);
    background-color: var(--color-surface);

    @media (hover: hover) {
      &:hover {
        background-color: var(--color-surface-float, var(--color-surface));
      }
    }
  }

  .mobile-row-index {
    position: relative;
    min-width: 1.8rem;
    font-weight: 700;
    text-align: center;
  }

  .mobile-row-signal {
    flex: 1;
    min-width: 70px;
  }

  .name-input {
    width: 100%;
    height: 1.5rem;
    padding: 0 4px;
    border-radius: var(--radius-xs);
    border: 1px solid var(--color-border-soft);
    background-color: var(--color-input-bg);
    color: inherit;
  }

  .mobile-row-name {
    flex-shrink: 0;
    font-weight: 600;
    white-space: nowrap;
  }

  .mobile-row-mid {
    flex-shrink: 0;
    font-size: 0.75rem;
    white-space: nowrap;

    color: var(--color-text-soft);
  }

  .mobile-row-rev {
    flex-shrink: 0;
    padding: 1px 6px;
    border-radius: var(--radius-xs);
    font-size: 0.65rem;
    font-weight: 700;

    color: var(--color-text-soft);
    background-color: var(--color-surface-float, var(--color-surface));
  }

  .mobile-row-chevron {
    flex-shrink: 0;
    font-size: 0.8rem;

    color: var(--color-text-soft);
  }

  .mobile-detail {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 6px 2px;
  }

  .mobile-back {
    @extend %button;

    align-self: flex-start;
    gap: 6px;
    padding: 0 10px;
  }

  .mobile-detail-title {
    margin: 6px 0 4px;
    font-weight: 700;
    font-size: 0.95rem;
    text-align: center;
  }

  .mobile-field {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 8px 4px;
    border-bottom: 1px solid var(--color-border);
  }

  .mobile-field-label {
    display: inline-flex;
    align-items: center;
    font-weight: 600;
    font-size: 0.85rem;
  }

  .mobile-field-label :global(.container) {
    margin-left: 4px;
  }

  .mobile-field .servo-signal {
    flex: 1;
    justify-content: flex-end;
  }
</style>

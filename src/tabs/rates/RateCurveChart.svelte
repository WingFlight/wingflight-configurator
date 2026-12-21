<script>
  import { FC } from "@/js/fc.svelte.js";
  import { i18n } from "@/js/i18n.js";

  import Section from "@/components/Section.svelte";

  let { currentRates, rateInUse } = $props();

  const AXES = [
    { key: "roll", label: "axisROLL", index: 0 },
    { key: "pitch", label: "axisPITCH", index: 1 },
    { key: "yaw", label: "axisYAW", index: 2 },
  ];

  // The one cubic expo of fc/rc_rates.c and flight/setpoint.c, x -1..1.
  function shape(x, expo) {
    const e = expo / 100;
    return x * (1 - e) + x * x * x * e;
  }

  // Two views of the same stick shape: RATE commands a rotation rate
  // (Rate % x 5 = deg/s at full stick), DAMPED and MANUAL move the surface
  // (throw % of the PASSTHROUGH travel at full stick).
  const VIEWS = {
    rate: {
      label: "rateSetupCurveViewRate",
      unit: "°/s",
      step: 100,
      fullStick: (axis) => currentRates[`${axis.key}_rc_rate`],
    },
    throw: {
      label: "rateSetupCurveViewThrow",
      unit: "%",
      step: 25,
      fullStick: (axis) => FC.BASE_MODE_CONFIG.stick_throw[axis.index],
    },
  };

  // Open on the curve the model flies by default: DAMPED (the throw) on
  // firmware with base modes, RATE on older firmware.
  let view = $state(FC.BASE_MODE_CONFIG.hasBaseMode ? "throw" : "rate");
  let activeView = $derived(
    !FC.BASE_MODE_CONFIG.hasBaseMode
      ? VIEWS.rate
      : rateInUse
        ? VIEWS[view]
        : VIEWS.throw,
  );

  // Chart geometry in viewBox units.
  const W = 800;
  const H = 340;
  const PAD = { left: 62, right: 16, top: 14, bottom: 30 };
  const PLOT_W = W - PAD.left - PAD.right;
  const PLOT_H = H - PAD.top - PAD.bottom;
  const CURVE_STEPS = 100;
  const X_TICKS = [-1, -0.5, 0, 0.5, 1];
  const Y_TICKS = [-1, -0.5, 0, 0.5, 1];

  let fullStick = $derived(AXES.map((axis) => activeView.fullStick(axis) ?? 0));

  // Rounded up to the view's step so the scale does not jump on every click.
  let scale = $derived(
    Math.max(
      activeView.step,
      Math.ceil(Math.max(...fullStick) / activeView.step) * activeView.step,
    ),
  );

  function xFor(stick) {
    const s = Math.max(-1, Math.min(stick, 1));
    return PAD.left + ((s + 1) / 2) * PLOT_W;
  }

  function yFor(value) {
    const v = Math.max(-scale, Math.min(value, scale));
    return PAD.top + (1 - (v / scale + 1) / 2) * PLOT_H;
  }

  function valueAt(axis, stick) {
    return (
      fullStick[axis.index] * shape(stick, currentRates[`${axis.key}_rc_expo`])
    );
  }

  let curves = $derived(
    AXES.map((axis) => {
      const points = [];
      for (let i = 0; i <= CURVE_STEPS; i++) {
        const stick = -1 + (2 * i) / CURVE_STEPS;
        points.push(
          `${xFor(stick).toFixed(1)},${yFor(valueAt(axis, stick)).toFixed(1)}`,
        );
      }
      const full = fullStick[axis.index];
      return {
        key: axis.key,
        points: points.join(" "),
        // Straight line to the same full-stick value: the curve with no expo.
        linear: { x1: xFor(-1), y1: yFor(-full), x2: xFor(1), y2: yFor(full) },
      };
    }),
  );

  // Hovering the chart reads the curves at that stick position; otherwise
  // the markers and legend follow the live sticks.
  let hoverStick = $state(null);
  let svgEl;

  function onPointerMove(event) {
    const rect = svgEl.getBoundingClientRect();
    const vx = ((event.clientX - rect.left) / rect.width) * W;
    const stick = ((vx - PAD.left) / PLOT_W) * 2 - 1;
    hoverStick =
      stick < -1.02 || stick > 1.02 ? null : Math.max(-1, Math.min(stick, 1));
  }

  let readings = $derived(
    AXES.map((axis) => {
      const stick =
        hoverStick ??
        Math.max(-1, Math.min((FC.RC_COMMAND[axis.index] ?? 0) / 500, 1));
      const value = valueAt(axis, stick);
      return { ...axis, stick, value, x: xFor(stick), y: yFor(value) };
    }),
  );

  function formatValue(value, signed = false) {
    const sign = signed && value > 0 ? "+" : "";
    return `${sign}${value.toFixed(0)}${activeView.unit}`;
  }
</script>

<Section label="rateSetupRatesCurve" summary="rateSetupRatesCurveTip">
  <div class="rate-curve">
    <div class="toolbar">
      {#if FC.BASE_MODE_CONFIG.hasBaseMode && rateInUse}
        <div class="view-switch" role="group">
          {#each ["throw", "rate"] as key (key)}
            <button
              class={["view-btn", view === key && "active"]}
              aria-pressed={view === key}
              onclick={() => (view = key)}
            >
              {$i18n.t(VIEWS[key].label)}
            </button>
          {/each}
        </div>
      {/if}
      <div class="grow"></div>
      <span class="stick-readout">
        {$i18n.t(
          hoverStick === null ? "rateSetupCurveLive" : "rateSetupCurveStick",
        )}
        {#if hoverStick !== null}
          {(hoverStick * 100).toFixed(0)}%
        {/if}
      </span>
    </div>

    <div class="legend">
      {#each readings as r (r.key)}
        <div class="legend-item {r.key}">
          <span class="legend-dot"></span>
          <span class="legend-name">{$i18n.t(r.label)}</span>
          <span class="legend-value">{formatValue(r.value, true)}</span>
          <span class="legend-max">
            / {formatValue(fullStick[r.index])}
          </span>
        </div>
      {/each}
    </div>

    <svg
      bind:this={svgEl}
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={$i18n.t("rateSetupRatesCurve")}
      onpointermove={onPointerMove}
      onpointerleave={() => (hoverStick = null)}
    >
      {#each Y_TICKS as f (f)}
        <line
          class={["grid-line", f === 0 && "zero"]}
          x1={PAD.left}
          x2={W - PAD.right}
          y1={yFor(f * scale)}
          y2={yFor(f * scale)}
        />
        <text
          class="tick-label"
          x={PAD.left - 8}
          y={yFor(f * scale) + 4}
          text-anchor="end"
        >
          {f === 0 ? "0" : formatValue(f * scale, true)}
        </text>
      {/each}

      {#each X_TICKS as s (s)}
        <line
          class={["grid-line", s === 0 && "zero"]}
          x1={xFor(s)}
          x2={xFor(s)}
          y1={PAD.top}
          y2={H - PAD.bottom}
        />
        <text class="tick-label" x={xFor(s)} y={H - 9} text-anchor="middle">
          {s === 0 ? "0" : `${s > 0 ? "+" : ""}${s * 100}%`}
        </text>
      {/each}

      {#each curves as curve (curve.key)}
        <line class={["linear", curve.key]} {...curve.linear} />
      {/each}

      {#each curves as curve (curve.key)}
        <polyline class={["curve", curve.key]} points={curve.points} />
      {/each}

      {#if hoverStick !== null}
        <line
          class="cursor"
          x1={xFor(hoverStick)}
          x2={xFor(hoverStick)}
          y1={PAD.top}
          y2={H - PAD.bottom}
        />
      {/if}

      {#each readings as r (r.key)}
        <circle class={["marker", r.key]} cx={r.x} cy={r.y} r="5" />
      {/each}
    </svg>

    <div class="footnote">
      <svg class="dash-sample" viewBox="0 0 24 4" aria-hidden="true">
        <line x1="0" y1="2" x2="24" y2="2" />
      </svg>
      {$i18n.t("rateSetupCurveNoExpo")}
    </div>
  </div>
</Section>

<style lang="scss">
  .rate-curve {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 2px 4px 0;
  }

  .toolbar {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 6px;
  }

  .grow {
    flex-grow: 1;
  }

  .view-switch {
    display: flex;
    gap: 2px;
  }

  .view-btn {
    @extend %button;
    padding: 0 10px;
    font-size: 0.78rem;

    &.active {
      color: var(--color-text-inverse, #000);
      background-color: var(--color-accent, var(--accent));
    }
  }

  .stick-readout {
    font-size: 0.78rem;
    color: var(--color-text-muted);
    font-variant-numeric: tabular-nums;
  }

  .legend {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 18px;
    padding: 0 6px;
    font-size: 0.82rem;
    color: var(--color-text-muted);
  }

  .legend-item {
    display: flex;
    align-items: baseline;
    gap: 6px;
  }

  .legend-dot {
    align-self: center;
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background-color: var(--axis-color);
  }

  .legend-name {
    font-weight: 600;
    color: var(--color-text-soft);
  }

  .legend-value {
    min-width: 4.5ch;
    text-align: right;
    color: var(--color-text);
    font-variant-numeric: tabular-nums;
  }

  .legend-max {
    font-size: 0.75rem;
    font-variant-numeric: tabular-nums;
  }

  // Axis colours match the table headers and the 3D model's indicators.
  .roll {
    --axis-color: #d64545;
  }

  .pitch {
    --axis-color: #2f9e44;
  }

  .yaw {
    --axis-color: #3b5bdb;
  }

  :global(html[data-theme="dark"]) .roll {
    --axis-color: #ff8787;
  }

  :global(html[data-theme="dark"]) .pitch {
    --axis-color: #69db7c;
  }

  :global(html[data-theme="dark"]) .yaw {
    --axis-color: #748ffc;
  }

  svg {
    display: block;
    width: 100%;
    height: auto;
    min-width: 0;
    overflow: visible;
    touch-action: none;
  }

  .grid-line {
    stroke: var(--color-border-soft);
    stroke-width: 1;
    vector-effect: non-scaling-stroke;
  }

  .grid-line.zero {
    stroke: var(--color-border);
  }

  .tick-label {
    fill: var(--color-text-muted);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
  }

  .linear {
    stroke: var(--axis-color);
    stroke-width: 1;
    stroke-dasharray: 4 4;
    opacity: 0.45;
    vector-effect: non-scaling-stroke;
  }

  .curve {
    fill: none;
    stroke: var(--axis-color);
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
    vector-effect: non-scaling-stroke;
  }

  .cursor {
    stroke: var(--color-text-muted);
    stroke-width: 1;
    vector-effect: non-scaling-stroke;
  }

  .marker {
    fill: var(--axis-color);
    stroke: var(--color-surface);
    stroke-width: 2;
    vector-effect: non-scaling-stroke;
  }

  .footnote {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0 6px 4px;
    font-size: 0.75rem;
    color: var(--color-text-muted);
  }

  .dash-sample {
    width: 24px;
    height: 4px;
    overflow: visible;

    line {
      stroke: var(--color-text-muted);
      stroke-width: 1;
      stroke-dasharray: 4 4;
    }
  }
</style>

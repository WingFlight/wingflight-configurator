<script>
  import { FC } from "@/js/fc.svelte.js";
  import { i18n } from "@/js/i18n.js";
  import { RateCurve } from "@/js/RateCurve.js";

  import Section from "@/components/Section.svelte";

  let { currentRates, maxAngularVel, liveSetpoints } = $props();

  const RATES_TYPE_WINGFLIGHT = 0;
  const SUPER_EXPO = true;
  const DEADBAND = 0;

  const rateCurve = new RateCurve();

  const AXES = [
    {
      key: "roll",
      label: "axisROLL",
      index: 0,
      rateKey: "roll_rc_rate",
      expoKey: "roll_rc_expo",
    },
    {
      key: "pitch",
      label: "axisPITCH",
      index: 1,
      rateKey: "pitch_rc_rate",
      expoKey: "pitch_rc_expo",
    },
    {
      key: "yaw",
      label: "axisYAW",
      index: 2,
      rateKey: "yaw_rc_rate",
      expoKey: "yaw_rc_expo",
    },
  ];

  // Chart geometry in viewBox units. Keeping the plot inset leaves room for
  // the axis labels and stops the curves touching the card edges.
  const W = 800;
  const H = 340;
  const PAD = { left: 58, right: 16, top: 20, bottom: 30 };
  const PLOT_W = W - PAD.left - PAD.right;
  const PLOT_H = H - PAD.top - PAD.bottom;
  const X_MIN = -500;
  const X_MAX = 500;
  const CURVE_STEPS = 80;
  const X_GRID = [-500, -250, 0, 250, 500];
  const X_LABELS = [-500, 0, 500];
  const Y_GRID_FRACTIONS = [-1, -0.5, 0, 0.5, 1];

  function xFor(rc) {
    const clamped = Math.max(X_MIN, Math.min(rc, X_MAX));
    return PAD.left + ((clamped - X_MIN) / (X_MAX - X_MIN)) * PLOT_W;
  }

  function yFor(rate) {
    const scale = maxAngularVel || 1;
    const clamped = Math.max(-scale, Math.min(rate, scale));
    return PAD.top + (1 - (clamped / scale + 1) / 2) * PLOT_H;
  }

  let curves = $derived.by(() => {
    if (!maxAngularVel) {
      return [];
    }

    return AXES.map((axis) => {
      const rcRate = currentRates[axis.rateKey];
      const rcExpo = currentRates[axis.expoKey];
      const points = [];

      for (let i = 0; i <= CURVE_STEPS; i++) {
        const rc = X_MIN + (i / CURVE_STEPS) * (X_MAX - X_MIN);
        const value = rateCurve.rcCommandRawToDegreesPerSecond(
          1500 + rc,
          RATES_TYPE_WINGFLIGHT,
          rcRate,
          rcExpo,
          SUPER_EXPO,
          DEADBAND,
        );
        points.push(`${xFor(rc).toFixed(1)},${yFor(value).toFixed(1)}`);
      }

      return { key: axis.key, points: points.join(" ") };
    });
  });

  let markers = $derived(
    AXES.map((axis) => ({
      key: axis.key,
      x: xFor(FC.RC_COMMAND[axis.index] ?? 0),
      y: yFor(liveSetpoints[axis.key] ?? 0),
    })),
  );
</script>

{#snippet axisLegendValue(axis)}
  <span class="legend-dot"></span>
  <span class="legend-name">{$i18n.t(axis.label)}</span>
  <span class="legend-value">
    {(liveSetpoints[axis.key] ?? 0).toFixed(0)}°/s
  </span>
{/snippet}

<Section label="rateSetupRatesCurve" summary="rateSetupRatesCurveTip">
  <div class="rate-curve">
    <div class="legend">
      {#each AXES as axis (axis.key)}
        <div class="legend-item {axis.key}">
          {@render axisLegendValue(axis)}
        </div>
      {/each}
    </div>

    <svg
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={$i18n.t("rateSetupRatesCurve")}
    >
      {#each Y_GRID_FRACTIONS as fraction (fraction)}
        <line
          class={["grid-line", fraction === 0 && "zero"]}
          x1={PAD.left}
          x2={W - PAD.right}
          y1={yFor(fraction * maxAngularVel)}
          y2={yFor(fraction * maxAngularVel)}
        />
      {/each}

      {#each X_GRID as tick (tick)}
        <line
          class={["grid-line", tick === 0 && "zero"]}
          x1={xFor(tick)}
          x2={xFor(tick)}
          y1={PAD.top}
          y2={H - PAD.bottom}
        />
      {/each}

      <text
        class="tick-label"
        x={PAD.left - 8}
        y={yFor(maxAngularVel) + 4}
        text-anchor="end"
      >
        +{maxAngularVel.toFixed(0)}°/s
      </text>
      <text
        class="tick-label"
        x={PAD.left - 8}
        y={yFor(0) + 4}
        text-anchor="end"
      >
        0
      </text>
      <text
        class="tick-label"
        x={PAD.left - 8}
        y={yFor(-maxAngularVel) + 4}
        text-anchor="end"
      >
        -{maxAngularVel.toFixed(0)}°/s
      </text>

      {#each X_LABELS as tick (tick)}
        <text class="tick-label" x={xFor(tick)} y={H - 7} text-anchor="middle">
          {tick > 0 ? `+${tick / 5}%` : tick < 0 ? `${tick / 5}%` : "0"}
        </text>
      {/each}

      {#each curves as curve (curve.key)}
        <polyline class={["curve", curve.key]} points={curve.points} />
      {/each}

      {#each markers as marker (marker.key)}
        <circle
          class={["marker", marker.key]}
          cx={marker.x}
          cy={marker.y}
          r="5"
        />
      {/each}
    </svg>
  </div>
</Section>

<style lang="scss">
  .rate-curve {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 2px 4px 0;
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
    align-items: center;
    gap: 6px;
  }

  .legend-dot {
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
    color: var(--color-text);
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

  .curve {
    fill: none;
    stroke: var(--axis-color);
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
    vector-effect: non-scaling-stroke;
  }

  .marker {
    fill: var(--axis-color);
    stroke: var(--color-surface);
    stroke-width: 2;
    vector-effect: non-scaling-stroke;
  }
</style>

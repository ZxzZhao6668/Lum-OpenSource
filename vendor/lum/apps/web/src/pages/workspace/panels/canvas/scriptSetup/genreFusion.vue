<template>
  <div class="genreFusion">
    <svg class="fusionArtwork" :viewBox="scene.viewBox" role="img" :aria-label="label" focusable="false">
      <defs>
        <path :id="id('contour')" class="fusionContour" :d="scene.rest" :style="scene.motion" />
        <clipPath :id="id('glass')">
          <use :href="refTo('contour')" />
        </clipPath>
        <linearGradient :id="id('blend')" gradientUnits="userSpaceOnUse"
          :x1="scene.fade.x1" :y1="scene.fade.y1" :x2="scene.fade.x2" :y2="scene.fade.y2">
          <stop offset="0" stop-color="#fff" stop-opacity="0" />
          <stop offset=".25" stop-color="#fff" stop-opacity=".14" />
          <stop offset=".75" stop-color="#fff" stop-opacity=".86" />
          <stop offset="1" stop-color="#fff" />
        </linearGradient>
        <mask :id="id('secondImage')" class="fusionMask" maskUnits="userSpaceOnUse"
          :x="0" :y="0" :width="scene.width" :height="scene.height">
          <rect :width="scene.width" :height="scene.height" :fill="paint('blend')" />
        </mask>
        <radialGradient :id="id('daylight')" cx="19%" cy="3%" r="57%">
          <stop stop-color="#f6fcff" stop-opacity=".62" />
          <stop offset=".44" stop-color="#dcefff" stop-opacity=".14" />
          <stop offset="1" stop-color="#dcefff" stop-opacity="0" />
        </radialGradient>
        <radialGradient :id="id('bounce')" cx="77%" cy="109%" r="63%">
          <stop stop-color="#9cd9f5" stop-opacity=".43" />
          <stop offset=".53" stop-color="#6bbce9" stop-opacity=".13" />
          <stop offset="1" stop-color="#6bbce9" stop-opacity="0" />
        </radialGradient>
        <radialGradient :id="id('glint')">
          <stop stop-color="#f3fbff" stop-opacity=".62" />
          <stop offset=".38" stop-color="#bde9ff" stop-opacity=".27" />
          <stop offset="1" stop-color="#a8dcff" stop-opacity="0" />
        </radialGradient>
        <linearGradient :id="id('rim')" x1="15%" y1="0%" x2="86%" y2="96%">
          <stop stop-color="#eef8ff" stop-opacity=".95" />
          <stop offset=".35" stop-color="#b5daf4" stop-opacity=".38" />
          <stop offset=".66" stop-color="#43698c" stop-opacity=".16" />
          <stop offset="1" stop-color="#b8e6fa" stop-opacity=".72" />
        </linearGradient>
      </defs>
      <g :clip-path="paint('glass')">
        <rect class="glassBacking" :width="scene.width" :height="scene.height" />
        <image :href="mainImage" v-bind="scene.mainArt" preserveAspectRatio="xMidYMid slice" />
        <image :href="fusionImage" v-bind="scene.fusionArt" :mask="paint('secondImage')" preserveAspectRatio="xMidYMid slice" />
        <g class="glassReflection">
          <rect :width="scene.width" :height="scene.height" :fill="paint('daylight')" />
          <rect :width="scene.width" :height="scene.height" :fill="paint('bounce')" />
        </g>
        <g class="glassGlint" :style="scene.glint.motion">
          <ellipse :cx="scene.glint.x" :cy="scene.glint.y" :rx="16" :ry="30"
            :transform="scene.glint.rotation" :fill="paint('glint')" />
        </g>
        <use class="glassRimSoft" :href="refTo('contour')" :stroke="paint('rim')" />
      </g>
      <use class="glassRim" :href="refTo('contour')" :stroke="paint('rim')" />
    </svg>
    <div class="fusionAction" :style="scene.action">
      <slot />
    </div>
  </div>
</template>

<script setup lang="ts">
import { useId } from "vue";

defineProps<{ label: string; mainImage?: string; fusionImage?: string }>();

const instanceId = useId();
const id = (name: string) => `${instanceId}-${name}`;
const refTo = (name: string) => `#${id(name)}`;
const paint = (name: string) => `url(${refTo(name)})`;

type Circle = { x: number; y: number; radius: number };

const scene = fusionScene(416, 252, { x: 117, y: 136, radius: 103 }, { x: 302, y: 108, radius: 91 });

function fusionScene(width: number, height: number, main: Circle, second: Circle) {
  const spreadX = second.x - main.x;
  const spreadY = second.y - main.y;
  const distance = Math.hypot(spreadX, spreadY);
  const axisX = spreadX / distance;
  const axisY = spreadY / distance;
  const worldX = (along: number, across: number) => main.x + along * axisX - across * axisY;
  const worldY = (along: number, across: number) => main.y + along * axisY + across * axisX;
  const point = (along: number, across: number) => `${worldX(along, across).toFixed(2)},${worldY(along, across).toFixed(2)}`;

  function contour(degrees: number) {
    const angle = degrees * Math.PI / 180;
    const sine = Math.sin(angle);
    const cosine = Math.cos(angle);
    const before = main.radius * cosine;
    const after = distance - second.radius * cosine;
    const mainEdge = main.radius * sine;
    const secondEdge = second.radius * sine;
    // The two Bézier bridges follow the tangents at the circular shoulders.
    const handle = Math.min(36, (after - before) * .44 / sine);
    const offset = handle * sine;
    const bend = handle * cosine;
    return [
      `M ${point(before, -mainEdge)}`,
      `A ${main.radius},${main.radius} 0 1 0 ${point(before, mainEdge)}`,
      `C ${point(before + offset, mainEdge - bend)} ${point(after - offset, secondEdge - bend)} ${point(after, secondEdge)}`,
      `A ${second.radius},${second.radius} 0 1 0 ${point(after, -secondEdge)}`,
      `C ${point(after - offset, -secondEdge + bend)} ${point(before + offset, -mainEdge + bend)} ${point(before, -mainEdge)} Z`,
    ].join(" ");
  }

  const seam = (distance + main.radius - second.radius) / 2;
  const fadeRadius = 21;
  const imageBleed = 33;
  const art = (circle: Circle, extendBack: boolean) => ({
    x: circle.x - circle.radius - (extendBack ? imageBleed : 0),
    y: circle.y - circle.radius,
    width: circle.radius * 2 + imageBleed,
    height: circle.radius * 2,
  });
  const rest = contour(35);
  const glintX = worldX(seam, 0);
  const glintY = worldY(seam, 0);
  const moveGlint = (along: number, across: number) => {
    const x = worldX(seam + along, across) - glintX;
    const y = worldY(seam + along, across) - glintY;
    return `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px)`;
  };
  return {
    width,
    height,
    viewBox: `0 0 ${width} ${height}`,
    rest,
    mainArt: art(main, false),
    fusionArt: art(second, true),
    fade: { x1: worldX(seam - fadeRadius, 0), y1: worldY(seam - fadeRadius, 0), x2: worldX(seam + fadeRadius, 0), y2: worldY(seam + fadeRadius, 0) },
    motion: {
      "--fusion-entry": `path("${contour(24)}")`,
      "--fusion-rest": `path("${rest}")`,
      "--fusion-pull": `path("${contour(27)}")`,
      "--fusion-swell": `path("${contour(47)}")`,
      "--fusion-overshoot": `path("${contour(49)}")`,
    },
    glint: {
      x: glintX,
      y: glintY,
      rotation: `rotate(${Math.atan2(spreadY, spreadX) * 180 / Math.PI} ${glintX} ${glintY})`,
      motion: {
        "--glint-upper": moveGlint(-7, -38),
        "--glint-lower": moveGlint(8, 38),
      },
    },
    action: { left: `${(second.x + second.radius * .79) / width * 100}%`, top: `${(second.y - second.radius * .73) / height * 100}%` },
  };
}
</script>

<style scoped lang="scss">
.genreFusion {
  position: relative;
  width: 100%;
  max-width: 440px;
  flex: none;

  .fusionArtwork {
    display: block;
    width: 100%;
    height: auto;
    overflow: visible;
    pointer-events: none;
    filter: drop-shadow(0 9px 14px rgb(1 12 26 / 25%));

    .fusionContour {
      animation: glassGather 840ms ease-in-out both,
        glassBreathe 3.6s 840ms ease-in-out infinite;
    }

    .fusionMask { mask-type: alpha; }
    .glassBacking { fill: var(--el-fill-color-light); }
    .glassReflection { animation: reflectionDrift 3.6s 840ms ease-in-out infinite; }
    .glassGlint { opacity: 0; animation: glintSweep 3.6s 840ms linear infinite; }
    .glassRim, .glassRimSoft { fill: none; }
    .glassRim { stroke-width: 1.15px; }
    .glassRimSoft { stroke-width: 5px; opacity: .42; filter: blur(2px); }
  }

  .fusionAction {
    position: absolute;
    transform: translate(-50%, -50%);
  }
}

@keyframes glassGather {
  from { d: var(--fusion-entry); }
  56% { d: var(--fusion-overshoot); }
  79% { d: var(--fusion-pull); }
  to { d: var(--fusion-rest); }
}

@keyframes glassBreathe {
  0%, 100% { d: var(--fusion-rest); }
  24% { d: var(--fusion-pull); }
  65% { d: var(--fusion-swell); }
}

@keyframes reflectionDrift {
  0%, 100% { opacity: .84; }
  24% { opacity: .66; }
  65% { opacity: 1; }
}

@keyframes glintSweep {
  0%, 100% { transform: var(--glint-upper); opacity: .18; }
  20% { opacity: .72; }
  50% { transform: var(--glint-lower); opacity: .86; }
  76% { opacity: .42; }
}

@media (prefers-reduced-motion: reduce) {
  .genreFusion .fusionArtwork {
    .fusionContour, .glassReflection, .glassGlint { animation: none; }
  }
}
</style>

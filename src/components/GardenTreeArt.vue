<script setup lang="ts">
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue'
import { treeDrawing } from '@/utils/gardenArt'
import { treeName } from '@/utils/garden'
import type { GardenAction, TreeType } from '@/types/garden'
const props = defineProps<{
  score: number
  type: TreeType
  seed: string
  effect?: { id: string; action: GardenAction }
}>()
const id = useId().replaceAll(':', ''),
  art = computed(() => treeDrawing(props.score, props.seed))
const mood = computed(() => props.type === 'mood'),
  active = ref<GardenAction | null>(null)
let timer: ReturnType<typeof setTimeout> | undefined
watch(
  () => props.effect?.id,
  () => {
    if (!props.effect) return
    clearTimeout(timer)
    active.value = props.effect.action
    timer = setTimeout(() => (active.value = null), 2800)
  },
)
onBeforeUnmount(() => clearTimeout(timer))
const leafColors = computed(() =>
  mood.value
    ? ['#688787', '#8ba29d', '#a8b5bd', '#b1aacb']
    : ['#50734d', '#779450', '#9bad67', '#b4c582'],
)
</script>
<template>
  <svg
    class="garden-art"
    :class="[{ mood }, active ? 'effect-' + active : '']"
    viewBox="-20 -25 440 380"
    role="img"
    :aria-label="`${treeName(type)}，${score} / 100`"
    :data-score="score"
  >
    <defs>
      <radialGradient :id="id + 'sky'">
        <stop :stop-color="mood ? '#e7edf1' : '#f7e8d8'" />
        <stop offset="1" stop-color="#fffdf8" stop-opacity="0" />
      </radialGradient>
      <linearGradient :id="id + 'bark'" x1="0" x2="1">
        <stop :stop-color="mood ? '#766a64' : '#83553d'" />
        <stop offset=".47" :stop-color="mood ? '#a19283' : '#ba8a5b'" />
        <stop offset="1" :stop-color="mood ? '#6a625e' : '#724c38'" />
      </linearGradient>
      <linearGradient :id="id + 'leaf'" x1="0" y1="1" x2="1" y2="0">
        <stop :stop-color="leafColors[0]" />
        <stop offset="1" :stop-color="leafColors[2]" />
      </linearGradient>
      <linearGradient :id="id + 'petal'" x1="0" y1="0" x2="1" y2="1">
        <stop :stop-color="mood ? '#eee8f8' : '#fff4ed'" />
        <stop offset="1" :stop-color="mood ? '#b4aacd' : '#df9fac'" />
      </linearGradient>
      <symbol :id="id + 'flower'" viewBox="-12 -12 24 24">
        <path
          v-for="angle in [0, 72, 144, 216, 288]"
          :key="angle"
          d="M0 1 C-9 -2 -7 -10 -2 -10 C3 -10 5 -3 0 1"
          :transform="`rotate(${angle})`"
          :fill="`url(#${id}petal)`"
        />
        <circle r="1.8" fill="#c29a5c" />
        <path d="M-2 -1 L2 1 M0 -2 V2" stroke="#e3bd7a" stroke-width=".5" />
      </symbol>
    </defs>
    <ellipse cx="200" cy="178" rx="202" ry="166" :fill="`url(#${id}sky)`" />
    <g class="weather" :opacity="mood ? score / 135 : 0">
      <path
        d="M281 58 C270 60 264 51 271 44 C269 29 286 23 297 33 C309 24 326 30 325 42 C342 41 344 59 329 61 Z"
        fill="#c5cbd7"
        opacity=".75"
      />
      <path
        d="M55 91 C39 90 42 75 54 74 C51 61 69 52 79 65 C93 61 102 71 96 81 C109 87 99 98 90 94 Z"
        fill="#d4d9de"
        opacity=".65"
      />
      <path
        v-for="n in 7"
        :key="n"
        :d="`M${269 + n * 8} ${74 + (n % 3) * 8} l-3 8`"
        stroke="#a5bbd0"
        stroke-width="1.4"
        stroke-linecap="round"
        opacity=".7"
      />
    </g>
    <g v-if="mood" class="sunlight" :opacity="1 - score / 115">
      <path
        d="M303 23 L299 18 M323 23 L327 18 M313 16 V10 M293 33 H286 M333 33 H340"
        stroke="#e5c488"
        stroke-linecap="round"
        stroke-width="1.7"
      />
      <circle cx="313" cy="33" r="10" fill="#f0d39a" opacity=".7" />
    </g>
    <path
      d="M62 308 C101 299 127 304 164 300 C209 292 236 302 269 302 C296 298 319 305 339 310 C299 322 98 325 62 308"
      :fill="mood ? '#dce3dd' : '#e4e8d2'"
    />
    <path d="M125 312 C164 305 235 304 274 312" stroke="#b8bba2" fill="none" opacity=".5" />
    <g
      :transform="`translate(200 305) scale(${art.scaleX} ${art.scaleY}) translate(-200 -305)`"
      class="tree-growth"
    >
      <path :d="art.trunkPath" :fill="`url(#${id}bark)`" />
      <path
        d="M197 299 C197 277 202 268 196 247 M201 231 C194 214 195 202 196 193 M195 162 L196 139"
        stroke="#e2c299"
        :stroke-width="Math.max(0.6, score / 90)"
        fill="none"
        opacity=".45"
      />
      <path
        d="M200 300 Q190 306 181 309 M202 300 Q214 306 224 307"
        :stroke="`url(#${id}bark)`"
        :stroke-width="art.trunkWidth * 0.45"
        fill="none"
        stroke-linecap="round"
      />
      <path
        v-for="branch in art.limbs"
        :key="branch.id"
        :d="branch.path"
        :stroke="`url(#${id}bark)`"
        :stroke-width="branch.width"
        stroke-linecap="round"
        fill="none"
      />
      <g class="canopy">
        <g v-if="score < 28" :opacity="Math.max(0, 1 - score / 35)">
          <path d="M192 81 C152 86 147 47 158 35 C184 40 192 54 192 81" :fill="`url(#${id}leaf)`" />
          <path d="M192 66 C197 38 223 26 238 36 C234 58 214 71 192 66" fill="#9ab16d" />
          <path d="M192 77 L159 38 M194 63 L233 39" stroke="#567851" stroke-width="1" fill="none" />
        </g>
        <g
          v-for="leaf in art.leaves"
          :key="leaf.id"
          :transform="`translate(${leaf.x} ${leaf.y}) rotate(${leaf.angle}) scale(${leaf.size})`"
        >
          <path
            d="M0 2 C-5 -2 -12 -10 -9 -17 C-6 -23 -1 -25 2 -28 C10 -17 12 -6 0 2"
            :fill="leaf.id % 3 === 0 ? `url(#${id}leaf)` : leafColors[leaf.shade]"
            :opacity="0.84 + (leaf.id % 3) * 0.07"
          />
          <path
            v-if="leaf.id % 4 === 0"
            d="M0 1 Q1 -10 2 -25 M1 -9 L-5 -14 M1 -16 L6 -20"
            :stroke="mood ? '#566e78' : '#4e7046'"
            stroke-width=".65"
            fill="none"
            opacity=".5"
          />
          <use
            v-if="leaf.flower"
            :key="effect?.id || 'rest'"
            :href="`#${id}flower`"
            x="-10"
            y="-22"
            width="20"
            height="20"
          />
          <path
            v-if="leaf.fruit && !mood"
            d="M0 -6 C-13 -14 -7 -22 0 -16 C7 -23 14 -14 0 -6"
            fill="#c77d87"
            stroke="#a66570"
            stroke-width=".6"
          />
        </g>
      </g>
    </g>
    <g v-if="mood && score > 45" class="rain-front" transform="translate(24 -10)" :opacity="Math.min(0.8, (score - 45) / 60)">
      <path
        d="M291 28 C276 29 271 15 282 9 C279 -8 301 -12 309 1 C323 -7 341 2 336 15 C351 15 354 30 338 32 Z"
        fill="#bac6d1"
        opacity=".85"
      />
      <path
        v-for="n in 7"
        :key="n"
        :d="`M${286 + n * 8} ${43 + (n % 3) * 9} l-3 8`"
        stroke="#8ca9c0"
        stroke-width="1.5"
        stroke-linecap="round"
      />
      <path d="M357 85 l-4 10 M370 110 l-4 10 M360 139 l-4 10 M376 155 l-4 10" stroke="#91adc2" stroke-width="1.4" stroke-linecap="round"/>
    </g>
    <g opacity=".8" :stroke="mood ? '#8b9e91' : '#9ba86e'" fill="none" stroke-linecap="round">
      <path
        d="M117 307 Q119 299 115 294 M118 305 Q123 297 126 298 M277 308 Q276 300 280 294 M279 307 Q285 300 286 302 M152 310 L149 304 M247 313 L250 304"
        stroke-width="1.6"
      />
    </g>
    <g
      v-for="n in 5"
      :key="n"
      :transform="`translate(${128 + n * 26} ${310 + (n % 2) * 3}) rotate(${n * 23})`"
    >
      <path d="M-5 0 Q-1 -5 4 -1 Q3 3 -5 0" :fill="mood ? '#b5b7ca' : '#d5b9a1'" opacity=".7" />
    </g>
    <use :href="`#${id}flower`" x="139" y="297" width="10" height="10" />
    <use :href="`#${id}flower`" x="264" y="302" width="8" height="8" />
    <g v-if="active === 'water'" :key="effect?.id" class="watering">
      <g class="watering-can" transform="translate(264 175) rotate(-24)">
        <path
          d="M0 0 H28 L25 27 H4 Z M28 6 Q47 3 38 21 L26 22 M3 8 L-18 1 L-21 8 L3 20"
          fill="#9cbaae"
          stroke="#6d9183"
          stroke-width="2"
        />
        <path d="M7 -1 Q12 -17 24 -2" fill="none" stroke="#6d9183" stroke-width="3" />
      </g>
      <path
        d="M246 193 Q222 224 213 274 M255 201 Q235 225 224 281 M242 207 Q219 237 210 265"
        stroke="#a5c2cf"
        fill="none"
        stroke-width="2.5"
        stroke-dasharray="5 9"
        class="water-stream"
      />
    </g>
    <g v-if="active === 'leaf'" :key="effect?.id" class="falling-petals">
      <path
        v-for="n in 6"
        :key="n"
        d="M0 0 Q-7 -10 3 -12 Q12 -7 0 0"
        :fill="n % 2 ? '#dba7b4' : '#a5b381'"
        :style="{ '--petal-x': 80 + n * 35 + 'px', '--delay': n * 0.11 + 's' }"
      />
    </g>
    <g v-if="active === 'rain'" :key="effect?.id" class="action-rain">
      <path
        d="M130 53 C116 54 116 37 129 36 C131 18 154 20 158 33 C176 28 184 48 169 53 Z"
        fill="#c5cbd7"
      />
      <path
        v-for="n in 9"
        :key="n"
        :d="`M${115 + n * 12} ${70 + (n % 3) * 17} l-5 15`"
        stroke="#9bb6cc"
        stroke-width="2"
        stroke-linecap="round"
      />
    </g>
    <g v-if="active === 'sun'" :key="effect?.id" class="action-sun">
      <circle cx="289" cy="62" r="16" fill="#edcd86" />
      <path
        d="M289 33 V24 M289 91 V100 M260 62 H251 M318 62 H327 M268 41 L262 35 M310 41 L316 35 M268 83 L262 89 M310 83 L316 89"
        stroke="#e3bb70"
        stroke-width="2"
        stroke-linecap="round"
      />
    </g>
    <g v-if="score > 85 && !mood" class="glimmers" fill="#c7aa6d" opacity=".65">
      <path
        d="M61 139 l2 -5 2 5 5 2 -5 2 -2 5 -2 -5 -5 -2 Z M331 118 l1 -4 2 4 4 1 -4 2 -2 4 -1 -4 -4 -2 Z"
      />
    </g>
  </svg>
</template>
<style scoped>
.garden-art {
  display: block;
  width: 100%;
  height: auto;
  overflow: visible;
  isolation: isolate;
}
.tree-growth {
  transition: transform 1.1s cubic-bezier(0.2, 0.7, 0.2, 1);
}
.canopy {
  transform-origin: 200px 250px;
  animation: garden-sway 8s ease-in-out infinite alternate;
}
.weather,
.sunlight {
  transition: opacity 1.2s;
}
.watering {
  animation: garden-appear 2.8s both;
}
.water-stream {
  animation: garden-water 0.65s linear infinite;
}
.falling-petals path {
  transform: translate(var(--petal-x), 120px);
  animation: garden-fall 2.4s ease-in var(--delay) both;
}
.action-rain {
  animation: garden-appear 2.8s both;
}
.action-rain path:not(:first-child) {
  animation: garden-rain 0.8s ease-in infinite alternate;
}
.action-sun {
  transform-origin: 289px 62px;
  animation: garden-sun 2.8s ease-out both;
}
.effect-water .canopy use {
  transform-box: fill-box;
  transform-origin: center;
  animation: garden-bloom 0.9s ease-out both;
}
.effect-sun .weather,
.effect-sun .rain-front {
  opacity: 0.08 !important;
  transform: translateX(-20px);
  transition:
    opacity 1s,
    transform 2s;
}
@keyframes garden-sway {
  from {
    transform: rotate(-0.45deg);
  }
  to {
    transform: rotate(0.45deg);
  }
}
@keyframes garden-bloom {
  from {
    transform: scale(0.6);
    opacity: 0.5;
  }
  to {
    transform: scale(1);
    opacity: 1;
  }
}
@keyframes garden-appear {
  0%,
  100% {
    opacity: 0;
  }
  15%,
  80% {
    opacity: 1;
  }
}
@keyframes garden-water {
  to {
    stroke-dashoffset: -28;
  }
}
@keyframes garden-fall {
  0% {
    opacity: 0;
    transform: translate(var(--petal-x), 120px) rotate(0);
  }
  15% {
    opacity: 0.9;
  }
  100% {
    opacity: 0;
    transform: translate(calc(var(--petal-x) + 24px), 305px) rotate(110deg);
  }
}
@keyframes garden-rain {
  from {
    opacity: 0.3;
    transform: translateY(-5px);
  }
  to {
    opacity: 0.9;
    transform: translateY(9px);
  }
}
@keyframes garden-sun {
  0% {
    opacity: 0;
    transform: scale(0.6);
  }
  25%,
  80% {
    opacity: 1;
    transform: scale(1);
  }
  100% {
    opacity: 0;
    transform: scale(1.1);
  }
}
@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    animation: none !important;
    transition: none !important;
  }
  .watering,
  .falling-petals,
  .action-rain,
  .action-sun {
    display: none;
  }
}
</style>

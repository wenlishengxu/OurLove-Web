<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import * as L from 'leaflet'
import type { GeoJsonObject } from 'geojson'
import world from '@/assets/maps/world.json'
import type { CityFootprint } from '@/utils/travel'
import { formatDate } from '@/utils/dates'
import 'leaflet/dist/leaflet.css'

const props = defineProps<{ points: CityFootprint[]; selected?: string }>()
const emit = defineEmits<{ select: [point: CityFootprint] }>()
const canvas = ref<HTMLDivElement>()
const view = ref<'china' | 'world' | 'visited'>('china')
let map: L.Map | undefined
let layer: L.LayerGroup | undefined
let observer: ResizeObserver | undefined
const markers = new Map<string, L.Marker>()
const isChina = (point: CityFootprint) =>
  ['CN', 'HK', 'MO', 'TW'].includes(point.location.country_code || '')
function fitChina() {
  view.value = 'china'
  map?.fitBounds(
    [
      [17, 73],
      [54, 136],
    ],
    { padding: [12, 12], animate: false },
  )
}
function fitWorld() {
  view.value = 'world'
  map?.fitBounds(
    [
      [-56, -177],
      [79, 177],
    ],
    { padding: [8, 8], animate: false },
  )
}
function fitVisited() {
  if (!props.points.length) {
    fitChina()
    return
  }
  view.value = 'visited'
  const bounds = L.latLngBounds(
    props.points.map(
      (point) => [point.location.latitude, point.location.longitude] as [number, number],
    ),
  )
  map?.fitBounds(bounds, { padding: [50, 50], maxZoom: 5, animate: false })
}
function selectMarker() {
  for (const [key, marker] of markers)
    marker.getElement()?.classList.toggle('is-selected', key === props.selected)
}
function drawPoints() {
  if (!map || !layer) return
  const previous = new Set(markers.keys())
  layer.clearLayers()
  markers.clear()
  for (const [index, point] of props.points.entries()) {
    const label = document.createElement('span')
    label.textContent = point.location.city_name
    const marker = L.marker([point.location.latitude, point.location.longitude], {
      icon: L.divIcon({
        className: 'city-light',
        html: '<span class="city-light-dot"></span>',
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      }),
      keyboard: true,
      title: point.location.city_name,
    }).addTo(layer)
    marker.bindTooltip(label, {
      permanent: props.points.length <= 12,
      direction: index % 2 === 0 ? 'left' : 'right',
      offset: [index % 2 === 0 ? -12 : 12, 0],
      className: 'footprint-label',
    })
    marker.on('click', () => emit('select', point))
    marker
      .getElement()
      ?.setAttribute(
        'aria-label',
        point.location.city_name +
          '，去过 ' +
          point.visits +
          ' 次，最近 ' +
          formatDate(point.latest),
      )
    markers.set(point.key, marker)
  }
  selectMarker()
  if (!previous.size && props.points.length && props.points.some((point) => !isChina(point)))
    fitVisited()
  else if (previous.size && props.points.some((point) => !previous.has(point.key))) fitVisited()
}
watch(() => props.points, drawPoints)
watch(() => props.selected, selectMarker)
onMounted(async () => {
  await nextTick()
  if (!canvas.value) return
  map = L.map(canvas.value, {
    scrollWheelZoom: false,
    zoomSnap: 0.1,
    zoomDelta: 0.5,
    minZoom: 1,
    maxZoom: 8,
    attributionControl: false,
    zoomAnimation: false,
    fadeAnimation: false,
    markerZoomAnimation: false,
    maxBounds: [
      [-85, -180],
      [85, 180],
    ],
    maxBoundsViscosity: 1,
  })
  L.geoJSON(world as GeoJsonObject, {
    interactive: false,
    style: { color: '#fffdf9', weight: 1, fillColor: '#d8dcd0', fillOpacity: 1 },
  }).addTo(map)
  layer = L.layerGroup().addTo(map)
  fitChina()
  drawPoints()
  observer = new ResizeObserver(() => map?.invalidateSize({ pan: false }))
  observer.observe(canvas.value)
})
onBeforeUnmount(() => {
  observer?.disconnect()
  map?.remove()
  map = undefined
})
</script>
<template>
  <div class="footprint-map">
    <div class="toolbar map-views" role="group" aria-label="地图范围">
      <button
        type="button"
        class="btn secondary"
        :aria-pressed="view === 'china'"
        @click="fitChina"
      >
        中国
      </button>
      <button
        type="button"
        class="btn secondary"
        :aria-pressed="view === 'world'"
        @click="fitWorld"
      >
        世界
      </button>
      <button
        type="button"
        class="btn secondary"
        :disabled="!points.length"
        :aria-pressed="view === 'visited'"
        @click="fitVisited"
      >
        我的足迹
      </button>
    </div>
    <div ref="canvas" class="footprint-canvas" role="region" aria-label="城市足迹地图"></div>
    <div class="map-footer">
      <small>城市级足迹示意 · 点击亮点查看旅行记录</small
      ><small
        >Made with
        <a href="https://www.naturalearthdata.com/" target="_blank" rel="noopener noreferrer"
          >Natural Earth</a
        ></small
      >
    </div>
  </div>
</template>
<style scoped>
.footprint-map {
  display: grid;
  gap: 12px;
}
.footprint-canvas {
  height: 430px;
  width: 100%;
  border-radius: 14px;
  background: #eaf0f1;
  isolation: isolate;
  z-index: 0;
  font: inherit;
}
.map-views .btn {
  min-height: 36px;
  padding: 5px 12px;
}
.map-views .btn[aria-pressed='true'],
.map-views .btn[aria-pressed='true']:hover {
  background: var(--accent);
  color: white;
}
.map-footer {
  display: flex;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px;
}
.map-footer small {
  font-size: 0.75rem;
}
.footprint-canvas :deep(.city-light) {
  display: grid;
  place-items: center;
  background: transparent;
  border: 0;
}
.footprint-canvas :deep(.city-light-dot) {
  width: 14px;
  height: 14px;
  background: var(--accent);
  border: 3px solid #fff;
  border-radius: 50%;
  box-shadow:
    0 0 0 6px #974f6225,
    0 3px 12px #743b5055;
}
.footprint-canvas :deep(.city-light.is-selected .city-light-dot) {
  box-shadow:
    0 0 0 9px #974f6245,
    0 3px 12px #743b5060;
}
.footprint-canvas :deep(.footprint-label) {
  border: 0;
  background: var(--surface);
  color: var(--ink);
  font:
    600 0.85rem/1.4 'Microsoft YaHei',
    sans-serif;
  box-shadow: 0 2px 8px #352b2c18;
  padding: 4px 8px;
}
.footprint-canvas :deep(.leaflet-control-zoom a) {
  color: var(--ink);
  background: var(--surface);
}
.footprint-canvas :deep(.leaflet-control-zoom) {
  border: 1px solid var(--line);
}
@media (max-width: 600px) {
  .footprint-canvas {
    height: 340px;
  }
}
</style>

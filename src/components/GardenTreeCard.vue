<script setup lang="ts">
import { computed } from 'vue'
import GardenTreeArt from './GardenTreeArt.vue'
import { actionName, gardenTime, growthStage, treeName } from '@/utils/garden'
import type { GardenAction, GardenEvent, GardenTree } from '@/types/garden'
const props = defineProps<{
  tree: GardenTree
  editable?: boolean
  busy?: boolean
  latest?: GardenEvent
  effect?: { id: string; action: GardenAction }
}>()
defineEmits<{ act: [tree: GardenTree, action: GardenAction]; details: [tree: GardenTree] }>()
const stage = computed(() => growthStage(props.tree.score))
const actions = computed<GardenAction[]>(() =>
  props.tree.tree_type === 'heart' ? ['water', 'leaf'] : ['rain', 'sun'],
)
</script>
<template>
  <article
    class="garden-tree-card"
    :class="tree.tree_type"
    :data-direction="editable ? 'outgoing' : 'incoming'"
    :data-tree="tree.tree_type"
  >
    <button
      type="button"
      class="mobile-tree-details"
      :aria-label="`${editable ? '照料' : '查看'}${treeName(tree.tree_type)}${editable ? '' : '详情'}`"
      :disabled="busy"
      @click="$emit('details', tree)"
    >
      <span>{{ editable ? '点按照料' : '只读 · 详情' }}</span>
    </button>
    <header>
      <div>
        <p class="tree-eyebrow">
          {{ tree.tree_type === 'heart' ? '把温柔，养成一树繁花' : '让每一份小情绪，都被看见' }}
        </p>
        <h3>{{ treeName(tree.tree_type) }}</h3>
      </div>
      <span class="growth-tag">{{ stage.name }}</span>
    </header>
    <GardenTreeArt :score="tree.score" :type="tree.tree_type" :seed="tree.id" :effect="effect" />
    <div class="tree-score">
      <span>{{ tree.tree_type === 'heart' ? '心动值' : '情绪值' }}</span>
      <div>
        <strong>{{ tree.score }}</strong
        ><span> / 100</span>
      </div>
    </div>
    <progress :value="tree.score" max="100" :aria-label="`${treeName(tree.tree_type)}成长进度`" />
    <p class="growth-note">
      {{ stage.note }}<span v-if="stage.max < 100"> · {{ stage.max + 1 }} 分进入下一阶段</span>
    </p>
    <div class="tree-last">
      <template v-if="latest"
        ><time :datetime="latest.created_at">{{ gardenTime(latest.created_at) }}</time> ·
        {{ actionName(latest.action) }} {{ latest.delta > 0 ? '+1' : '−1' }}
        <p>{{ latest.reason || '这次心意，没有附上文字。' }}</p></template
      >
      <p v-else>还没有心意记录，等一次用心的照料。</p>
    </div>
    <div v-if="editable" class="tree-actions">
      <button
        v-for="action in actions"
        :key="action"
        type="button"
        class="btn"
        :class="{ secondary: action === 'leaf' || action === 'sun' }"
        :disabled="
          busy || (action === 'water' || action === 'rain' ? tree.score >= 100 : tree.score <= 0)
        "
        @click="$emit('act', tree, action)"
      >
        {{ actionName(action) }} {{ action === 'water' || action === 'rain' ? '+1' : '−1' }}
      </button>
    </div>
    <p v-else class="tree-readonly">由对方照料 · 仅可查看</p>
    <small v-if="editable && (tree.score === 0 || tree.score === 100)" class="tree-boundary">{{
      tree.score === 0 ? '已经是 0 分，不能再减少。' : '已经是 100 分，不能再增加。'
    }}</small>
  </article>
</template>
<style scoped>
.garden-tree-card {
  position: relative;
  min-width: 0;
  border: 1px solid var(--line);
  border-radius: 20px;
  padding: 25px 26px 22px;
  background: linear-gradient(160deg, #fffdf9, #fcf7f2);
  box-shadow: 0 8px 35px #74513d05;
}
.mobile-tree-details {
  display: none;
}
.garden-tree-card.mood {
  background: linear-gradient(160deg, #fffdfb, #f2f5f5);
}
header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
h3 {
  font-size: 1.55rem;
  font-weight: 500;
  margin: 5px 0 0;
  font-family: Georgia, 'Songti SC', serif;
}
.tree-eyebrow {
  font-size: 0.875rem;
  color: var(--muted);
  margin: 0;
}
.growth-tag {
  font-size: 0.875rem;
  border: 1px solid #e8d9cf;
  border-radius: 20px;
  padding: 5px 12px;
  white-space: nowrap;
  color: #856c59;
}
.mood .growth-tag {
  border-color: #d7e0e1;
  color: #637883;
}
.tree-score {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: -6px;
}
.tree-score > span {
  font-size: 0.95rem;
  color: var(--muted);
}
.tree-score strong {
  font-size: 2.25rem;
  font-family: var(--serif);
  font-weight: 500;
  color: var(--accent);
}
.mood .tree-score strong {
  color: #687c89;
}
.tree-score div > span {
  font-size: 0.875rem;
  color: var(--muted);
}
progress {
  display: block;
  width: 100%;
  height: 5px;
  border: 0;
  appearance: none;
  background: #ece4dd;
  border-radius: 10px;
  margin: 12px 0;
}
progress::-webkit-progress-bar {
  background: #ece4dd;
  border-radius: 10px;
}
progress::-webkit-progress-value {
  background: #bc8996;
  border-radius: 10px;
  transition: width 1s;
}
progress::-moz-progress-bar {
  background: #bc8996;
  border-radius: 10px;
}
.mood progress::-webkit-progress-value {
  background: #8aa3ad;
}
.mood progress::-moz-progress-bar {
  background: #8aa3ad;
}
.growth-note {
  font-size: 0.875rem;
  color: var(--muted);
  margin: 10px 0 18px;
}
.tree-last {
  font-size: 0.875rem;
  min-height: 63px;
  border-top: 1px solid var(--line);
  padding-top: 13px;
  color: var(--muted);
}
.tree-last p {
  margin: 5px 0 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  color: var(--ink);
  line-height: 1.7;
}
.tree-actions {
  display: flex;
  gap: 10px;
  margin-top: 20px;
}
.tree-actions .btn {
  flex: 1;
  min-height: 44px;
}
.mood .tree-actions .btn:not(.secondary) {
  background: #718b99;
}
.tree-readonly {
  font-size: 0.875rem;
  text-align: center;
  margin: 17px 0 0;
  color: var(--muted);
}
.tree-boundary {
  display: block;
  margin-top: 10px;
  text-align: center;
}
@media (max-width: 700px) {
  .garden-tree-card {
    padding: 10px 10px 26px;
    min-height: 180px;
    border-radius: 14px;
  }
  .tree-eyebrow,
  .growth-note,
  .tree-last,
  .tree-actions,
  .tree-readonly,
  .tree-boundary,
  .tree-score > span {
    display: none;
  }
  header {
    gap: 4px;
    min-height: 20px;
  }
  h3 {
    font-size: 0.9rem;
    line-height: 1.3;
    margin: 0;
    white-space: nowrap;
  }
  .growth-tag {
    font-size: 0.75rem;
    padding: 1px 5px;
    line-height: 1.3;
  }
  :deep(.garden-art) {
    height: 88px;
    width: 100%;
  }
  .tree-score {
    justify-content: center;
    margin: 0;
    line-height: 1.1;
  }
  .tree-score strong {
    font-size: 1.4rem;
    line-height: 1.1;
  }
  .tree-score div > span {
    font-size: 0.75rem;
  }
  progress {
    height: 4px;
    margin: 5px 0 0;
  }
  .mobile-tree-details {
    display: block;
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    border: 0;
    border-radius: inherit;
    background: transparent;
    z-index: 1;
    padding: 0;
    color: var(--muted);
  }
  .mobile-tree-details span {
    position: absolute;
    bottom: 7px;
    right: 10px;
    font-size: 0.75rem;
    line-height: 1.4;
  }
  .mobile-tree-details:focus-visible {
    outline: 3px solid var(--accent);
    outline-offset: 2px;
  }
}
@media (prefers-reduced-motion: reduce) {
  progress::-webkit-progress-value {
    transition: none;
  }
}
</style>

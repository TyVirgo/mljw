<script setup>
import { computed } from 'vue'
import WeekScheduleGrid from './WeekScheduleGrid.vue'

const props = defineProps({
  title: { type: String, default: '' },
  schedule: { type: Array, default: () => [] },
  hint: { type: String, default: '' },
  /**
   * default：标题区灰字 hint
   * banner：图例上方浅蓝 tip（申请课表预览；与 header 去重）
   */
  hintPlacement: { type: String, default: 'default' },
  /** 抽屉/表单内嵌时更紧凑，去掉大块灰底占位感 */
  embedded: { type: Boolean, default: false },
  /**
   * 增量 bu：申请表内嵌紧凑课表（无 704 硬底、缩字）
   */
  compact: { type: Boolean, default: false },
  /** 展示图层图例（学生课表抽屉默认开） */
  showLegend: { type: Boolean, default: true },
  /** register | myResult | addDropPreview */
  legendMode: { type: String, default: 'register' },
  /**
   * 增量 cr：是否按容器拉伸；未传时跟随 embedded。
   * 审批左栏传 false：自然高度、无课表体内竖滑。
   */
  stretch: { type: Boolean, default: undefined },
})

/** 实际传给 WeekScheduleGrid 的 stretch：显式优先，否则 embedded */
const stretchEffective = computed(() =>
  props.stretch === undefined ? props.embedded : props.stretch,
)
</script>

<template>
  <div
    class="schedule-preview-panel"
    :class="{
      'is-embedded': embedded,
      'is-compact': compact,
      'is-natural-height': embedded && stretchEffective === false,
    }"
  >
    <div v-if="title || (hint && hintPlacement === 'default')" class="schedule-preview-head">
      <h4 v-if="title" class="schedule-preview-title">{{ title }}</h4>
      <p v-if="hint && hintPlacement === 'default'" class="schedule-preview-hint">{{ hint }}</p>
    </div>
    <!-- 无课块仍渲染图例+周时间轴空表（全退后不整页空白） -->
    <WeekScheduleGrid
      :schedule="schedule"
      :show-legend="showLegend"
      :legend-mode="legendMode"
      :banner-hint="hintPlacement === 'banner' ? hint : ''"
      :stretch="stretchEffective"
      :compact="compact"
    />
  </div>
</template>

<style scoped>
.schedule-preview-panel {
  padding: 12px;
  background: #f9fafb;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
}

.schedule-preview-panel.is-embedded {
  margin: 0;
  padding: 0;
  background: transparent;
  border: none;
  border-radius: 0;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

/* 增量 cr：自然高度内嵌，不占满剩余空间、不触发体内竖滑 */
.schedule-preview-panel.is-embedded.is-natural-height {
  flex: 0 0 auto;
  min-height: 0;
  height: auto;
}

.schedule-preview-head {
  margin-bottom: 8px;
}

.schedule-preview-title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: #111827;
}

.schedule-preview-panel.is-compact .schedule-preview-title {
  font-size: 12px;
}

.schedule-preview-hint {
  margin: 4px 0 0;
  font-size: 12px;
  color: #6b7280;
}

.schedule-preview-panel.is-compact .schedule-preview-head {
  margin-bottom: 4px;
}
</style>

<script setup>
/**
 * 在线选课学分要求双区表（增量 dh，对齐图示1）
 * 左：本学期要求；右：毕业要求。子页可在末分类右侧插入「允许提交最大学分」。
 * 增量 dj：曾支持子页收放（收起仅总分）；增量 dk 取消收放，始终完整表，并压矮行高。
 * 增量 dl：entry 与批次同宽；round 列更松、表随内容变宽靠右。
 * 增量 dm：根节点 display:block，避免被父页旧 grid 污染。
 */
import { computed, ref } from 'vue'
import { useAppI18n } from '../../composables/useAppI18n.js'

const props = defineProps({
  /** GE | ME */
  creditType: { type: String, default: 'GE' },
  /** 学期总分 { current, max } */
  termTotal: { type: Object, default: () => ({ current: 0, max: 0 }) },
  /** 毕业总分 { current, max } */
  gradTotal: { type: Object, default: () => ({ current: 0, max: 0 }) },
  /**
   * 学期分类行
   * @type {{ key: string, label: string, current: number, max: number, isStat?: boolean }[]}
   */
  termCategories: { type: Array, default: () => [] },
  /**
   * 毕业分类行
   * @type {{ key: string, label: string, current: number, max: number, isStat?: boolean }[]}
   */
  gradCategories: { type: Array, default: () => [] },
  /**
   * 是否展示允许提交最大学分（仅子页 R1）
   * 增量 di：列在学期末分类（GE-04 / ME选课）右侧，不插在首分类后
   */
  showSubmitMax: { type: Boolean, default: false },
  /** 允许提交最大学分数值 */
  submitMax: { type: [Number, String], default: 0 },
  /**
   * 布局变体（增量 dl）
   * entry：铺满内容区，与选课批次同宽
   * round：列 min-width 加大，表随内容变宽
   */
  variant: {
    type: String,
    default: 'entry',
    validator: (value) => ['entry', 'round'].includes(String(value || '')),
  },
  /**
   * @deprecated 增量 dk：收放已取消，始终展示完整表；保留 prop 以免外部引用断裂
   */
  collapsible: { type: Boolean, default: false },
  /**
   * @deprecated 增量 dk：收放已取消，本 prop 忽略；保留以免外部引用断裂
   */
  defaultExpanded: { type: Boolean, default: false },
})

/** 是否为轮次子页松列布局 */
const isRoundVariant = computed(() => String(props.variant || '') === 'round')

const { t } = useAppI18n()

/**
 * @deprecated 增量 dk：收放已取消，expanded 固定为 true 语义；保留以免旧逻辑引用断裂
 */
const expanded = ref(true)

/**
 * @deprecated 增量 dk：收放已取消，切换无效
 */
function toggleExpanded() {
  // 弃用：dk 后不再收起
  expanded.value = true
}

/** 增量 dk：始终渲染分类+数值明细行（忽略 collapsible） */
const showDetailRows = computed(() => true)

const isGe = computed(() => String(props.creditType || '').toUpperCase() === 'GE')

/** 学期大表头文案 */
const termHeaderLabel = computed(() =>
  t(
    isGe.value
      ? 'courseRegistration.student.creditMatrix.termHeaderGe'
      : 'courseRegistration.student.creditMatrix.termHeaderMe',
  ),
)

/** 毕业大表头文案 */
const gradHeaderLabel = computed(() =>
  t(
    isGe.value
      ? 'courseRegistration.student.creditMatrix.gradHeaderGe'
      : 'courseRegistration.student.creditMatrix.gradHeaderMe',
  ),
)

const termColSpan = computed(
  () => (props.termCategories?.length || 0) + (props.showSubmitMax ? 1 : 0),
)

const gradColSpan = computed(() => props.gradCategories?.length || 1)

/**
 * 大表头 colspan（完整表按分类跨列）
 */
const termHeaderColSpan = computed(() => Math.max(termColSpan.value, 1))

const gradHeaderColSpan = computed(() => Math.max(gradColSpan.value, 1))

/**
 * 是否满足：current >= max 且 max>0
 * @param {{ current?: number, max?: number }|null|undefined} bar
 */
function isMet(bar) {
  const current = Number(bar?.current) || 0
  const max = Number(bar?.max) || 0
  return max > 0 && current >= max
}

/**
 * 是否未满足（有要求但未达）
 * @param {{ current?: number, max?: number }|null|undefined} bar
 */
function isShort(bar) {
  const current = Number(bar?.current) || 0
  const max = Number(bar?.max) || 0
  return max > 0 && current < max
}

/**
 * 单元格展示文案：统计格仅已选；其余 current/max
 * @param {{ current?: number, max?: number, isStat?: boolean }} bar
 */
function cellText(bar) {
  const current = Number(bar?.current) || 0
  const max = Number(bar?.max) || 0
  if (bar?.isStat) return String(current)
  if (max > 0) return `${current}/${max}`
  return String(current)
}

/**
 * 单元格色态 class
 * @param {{ current?: number, max?: number, isStat?: boolean }} bar
 * @param {'term'|'grad'} zone
 */
function cellToneClass(bar, zone) {
  // GE 学期分类统计格：中性（图示1 学期行白底）
  if (zone === 'term' && bar?.isStat) return ''
  if (isMet(bar)) return 'is-met'
  if (isShort(bar)) return 'is-short'
  return ''
}

/**
 * 大表头总分区色态
 * @param {{ current?: number, max?: number }} total
 */
function headerToneClass(total) {
  if (isMet(total)) return 'is-met'
  if (isShort(total)) return 'is-short'
  return ''
}
</script>

<template>
  <div
    class="cr-credit-matrix"
    :class="{
      'is-variant-entry': !isRoundVariant,
      'is-variant-round': isRoundVariant,
    }"
    :data-type="creditType"
  >
    <table class="cr-credit-matrix-table">
      <thead>
        <tr>
          <th
            class="cr-credit-matrix-section"
            :class="headerToneClass(termTotal)"
            :colspan="termHeaderColSpan"
          >
            <div class="cr-credit-matrix-section-label">{{ termHeaderLabel }}</div>
            <div
              class="cr-credit-matrix-section-total"
              :class="{ 'is-short-num': isShort(termTotal) }"
            >
              {{ Number(termTotal.current) || 0 }}/{{ Number(termTotal.max) || 0 }}
            </div>
          </th>
          <th
            class="cr-credit-matrix-section"
            :class="headerToneClass(gradTotal)"
            :colspan="gradHeaderColSpan"
          >
            <div class="cr-credit-matrix-section-label">{{ gradHeaderLabel }}</div>
            <div
              class="cr-credit-matrix-section-total"
              :class="{ 'is-short-num': isShort(gradTotal) }"
            >
              {{ Number(gradTotal.current) || 0 }}/{{ Number(gradTotal.max) || 0 }}
            </div>
          </th>
        </tr>
        <tr v-if="showDetailRows" class="cr-credit-matrix-cats">
          <!-- 增量 di：最大学分在学期末分类右侧（GE-04 / ME选课 后），不嵌中间 -->
          <th
            v-for="bar in termCategories"
            :key="`th-term-${bar.key}`"
          >
            {{ bar.label }}
          </th>
          <th v-if="showSubmitMax" class="cr-credit-matrix-submit-max-head">
            {{ t('courseRegistration.student.r1Credit.submitMax') }}
          </th>
          <th
            v-for="bar in gradCategories"
            :key="`th-grad-${bar.key}`"
          >
            {{ bar.label }}
          </th>
        </tr>
      </thead>
      <tbody v-if="showDetailRows">
        <tr>
          <td
            v-for="bar in termCategories"
            :key="`td-term-${bar.key}`"
            :class="cellToneClass(bar, 'term')"
          >
            <span :class="{ 'is-short-num': cellToneClass(bar, 'term') === 'is-short' }">
              {{ cellText(bar) }}
            </span>
          </td>
          <td v-if="showSubmitMax" class="cr-credit-matrix-submit-max-cell">
            {{ submitMax }}
          </td>
          <td
            v-for="bar in gradCategories"
            :key="`td-grad-${bar.key}`"
            :class="cellToneClass(bar, 'grad')"
          >
            <span :class="{ 'is-short-num': cellToneClass(bar, 'grad') === 'is-short' }">
              {{ cellText(bar) }}
            </span>
          </td>
        </tr>
      </tbody>
    </table>
    <!--
      @deprecated 增量 dk：收放已取消，不再渲染展开/收起按钮。
      原增量 dj 控件保留注释备查，勿恢复除非规格回退。
      <button type="button" class="cr-credit-matrix-toggle" @click="toggleExpanded">...</button>
    -->
  </div>
</template>

<style scoped>
.cr-credit-matrix {
  /* 增量 dm：显式块级，覆盖父页旧 capsule grid 若再泄漏 */
  display: block;
  width: 100%;
  max-width: 100%;
  overflow-x: auto;
  box-sizing: border-box;
}

/*
 * @deprecated 增量 dk：收放布局已取消；保留选择器以免残留 class 无样式。
 * 原 dj：.is-collapsible 表宽随内容 + 旁侧 toggle。
 */
.cr-credit-matrix.is-collapsible {
  display: block;
  width: 100%;
  max-width: 100%;
  margin-left: 0;
}

.cr-credit-matrix-table {
  border-collapse: collapse;
  table-layout: fixed;
  font-size: 11px;
  border: 1px solid #86efac;
  background: #fff;
}

/* 增量 dl：入口铺满，与选课批次同宽 */
.cr-credit-matrix.is-variant-entry .cr-credit-matrix-table {
  width: 100%;
  min-width: 100%;
}

/* 增量 dl：子页随内容变宽，列更松 */
.cr-credit-matrix.is-variant-round {
  width: max-content;
  max-width: 100%;
}

.cr-credit-matrix.is-variant-round .cr-credit-matrix-table {
  width: max-content;
  min-width: 0;
}

.cr-credit-matrix.is-collapsible .cr-credit-matrix-table {
  min-width: 100%;
}

.cr-credit-matrix-table th,
.cr-credit-matrix-table td {
  border: 1px solid #86efac;
  text-align: center;
  vertical-align: middle;
  /* 增量 dk：压矮行高 */
  padding: 3px 6px;
  font-variant-numeric: tabular-nums;
}

.cr-credit-matrix-section {
  background: #dcfce7;
  color: #14532d;
  font-weight: 600;
  padding: 4px 8px;
}

.cr-credit-matrix-section.is-met {
  background: #bbf7d0;
}

.cr-credit-matrix-section.is-short {
  background: #f0fdf4;
}

.cr-credit-matrix-section-label {
  font-size: 10px;
  font-weight: 600;
  line-height: 1.25;
  white-space: nowrap;
}

/* 增量 dm：入口大表头允许换行，避免卡内无内容横滑 */
.cr-credit-matrix.is-variant-entry .cr-credit-matrix-section-label {
  white-space: normal;
}

.cr-credit-matrix-section-total {
  margin-top: 1px;
  font-size: 13px;
  font-weight: 700;
  line-height: 1.15;
  color: #14532d;
}

.cr-credit-matrix-cats th {
  background: #f8fafc;
  color: #334155;
  font-weight: 600;
  font-size: 10px;
  white-space: nowrap;
  padding: 2px 6px;
  min-width: 3rem;
}

.cr-credit-matrix-submit-max-head {
  background: #dbeafe;
  color: #1e3a8a;
  min-width: 6.5rem;
}

.cr-credit-matrix-submit-max-cell {
  background: #eff6ff;
  color: #1e3a8a;
  font-weight: 700;
  font-size: 12px;
  min-width: 6.5rem;
}

.cr-credit-matrix-table td {
  background: #fff;
  color: #0f172a;
  font-weight: 600;
  font-size: 12px;
  min-width: 2.75rem;
}

/* 增量 dl：子页加大分类/数值/最大学分列最小宽 */
.cr-credit-matrix.is-variant-round .cr-credit-matrix-cats th {
  min-width: 4.25rem;
  padding: 3px 10px;
}

.cr-credit-matrix.is-variant-round .cr-credit-matrix-table td {
  min-width: 4.25rem;
  padding: 4px 10px;
}

.cr-credit-matrix.is-variant-round .cr-credit-matrix-submit-max-head,
.cr-credit-matrix.is-variant-round .cr-credit-matrix-submit-max-cell {
  min-width: 8.5rem;
  padding-left: 12px;
  padding-right: 12px;
}

/* 增量 dh：满足 → 整格绿底 */
.cr-credit-matrix-table td.is-met {
  background: #bbf7d0;
  color: #14532d;
}

/* 增量 dh：未满足 → 仅数字红，底保持白 */
.cr-credit-matrix-table td.is-short {
  background: #fff;
}

.is-short-num {
  color: #dc2626;
}

/*
 * @deprecated 增量 dk：收放按钮不再使用；保留样式以免残留 class 无定义
 */
.cr-credit-matrix-toggle {
  display: none;
  flex: 0 0 auto;
  align-items: center;
  gap: 2px;
  margin: 0;
  padding: 4px 8px;
  border: 1px solid #86efac;
  border-radius: 4px;
  background: #f0fdf4;
  color: #14532d;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.2;
  cursor: pointer;
  white-space: nowrap;
  align-self: center;
}

.cr-credit-matrix-toggle:hover {
  background: #dcfce7;
}

.cr-credit-matrix-toggle-chevron {
  font-size: 11px;
  line-height: 1;
}
</style>

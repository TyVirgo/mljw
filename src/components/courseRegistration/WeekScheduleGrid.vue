<script setup>
import { computed, ref, watch, onMounted, onUnmounted, nextTick } from 'vue'
import { useAppI18n } from '../../composables/useAppI18n.js'
import {
  formatHourRangeLabel,
  formatVenueDisplay,
} from '../../data/courseRegistration/sectionScheduleFields.js'
import '../../styles/course-registration-list.css'

const props = defineProps({
  schedule: { type: Array, default: () => [] },
  /** 展示图层图例 */
  showLegend: { type: Boolean, default: false },
  /**
   * register：必修 / 已确认选修 / 本轮选择（浅黄+黄虚线，增量 cz）
   * myResult：必修课 / 选修课
   * addDropPreview：必修/选修 + 待定申请仅黄底 / 费用课程红虚线（增量 dq）
   */
  legendMode: { type: String, default: 'register' },
  /** 撑满父级高度，行高随可用空间放大 */
  stretch: { type: Boolean, default: false },
  /**
   * 增量 bu：申请表内嵌紧凑模式 — 取消 704 硬底、缩列宽/字号，避免左右滑
   */
  compact: { type: Boolean, default: false },
  /**
   * 图例上方浅蓝短 tip（申请课表预览等）；有值时在图例之前展示
   */
  bannerHint: { type: String, default: '' },
})

const isMyResultLegend = computed(
  () => props.legendMode === 'myResult' || props.legendMode === 'addDropPreview',
)
const isAddDropPreviewLegend = computed(() => props.legendMode === 'addDropPreview')

const { t, isZh } = useAppI18n()

const timeLocale = computed(() => (isZh.value ? 'zh' : 'en'))

/** 内部 day key 仍用英文，与 time 解析一致 */
const DAY_KEYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const WEEKEND_KEYS = new Set(['Sat', 'Sun'])
/** 8:00–21:00 行，末格覆盖至 22:00 */
const HOUR_START = 8
const hours = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21]
const ROW_H = 48
const ROW_H_MIN = 40
/** 申请表内嵌紧凑：行高下限更低，尽量塞进一屏 */
const ROW_H_MIN_COMPACT = 28
const ROW_H_MAX = 72
/** 增量 ch：compact+stretch 上限压低，避免左栏过高时行高撑到 72 显得疏朗 */
const ROW_H_MAX_COMPACT = 40
const HOUR_COUNT = hours.length
const BODY_H = HOUR_COUNT * ROW_H

const bodyRef = ref(null)
const rowH = ref(ROW_H)

/** 当前 stretch 行高下限（compact 更低） */
const stretchRowMin = computed(() => (props.compact ? ROW_H_MIN_COMPACT : ROW_H_MIN))

/** 当前 stretch 行高上限（compact 更紧） */
const stretchRowMax = computed(() => (props.compact ? ROW_H_MAX_COMPACT : ROW_H_MAX))

/**
 * 按容器高度计算 stretch 行高
 */
function measureRowHeight() {
  if (!props.stretch || !bodyRef.value) {
    rowH.value = ROW_H
    return
  }
  const h = bodyRef.value.clientHeight
  if (h > 0) {
    rowH.value = Math.min(
      stretchRowMax.value,
      Math.max(stretchRowMin.value, Math.floor(h / HOUR_COUNT)),
    )
  }
}

let resizeObserver = null

function setupStretchObserver() {
  resizeObserver?.disconnect()
  resizeObserver = null
  if (!props.stretch || !bodyRef.value) {
    rowH.value = ROW_H
    return
  }
  resizeObserver = new ResizeObserver(measureRowHeight)
  resizeObserver.observe(bodyRef.value)
  measureRowHeight()
}

onMounted(() => {
  watch(
    () => [props.stretch, props.compact],
    async () => {
      await nextTick()
      setupStretchObserver()
    },
    { immediate: true },
  )
})

onUnmounted(() => {
  resizeObserver?.disconnect()
})

const effectiveRowH = computed(() => (props.stretch ? rowH.value : ROW_H))
const effectiveBodyH = computed(() => HOUR_COUNT * effectiveRowH.value)

const dayHeaders = computed(() =>
  DAY_KEYS.map((key) => ({
    key,
    label: t(`courseRegistration.student.scheduleDay.${key}`),
    weekend: WEEKEND_KEYS.has(key),
  })),
)

function normalizeSlot(slot) {
  const startH = Math.floor(slot.start)
  const endH = Math.ceil(slot.end)
  return {
    ...slot,
    startH,
    endH,
    spanH: Math.max(1, endH - startH),
  }
}

/**
 * 是否为退课申请格（拟退幽灵；预览中不占冲突时段）
 * @param {object} slot
 */
function isDropApplicationSlot(slot) {
  return String(slot?.applicationOp || '').toLowerCase() === 'drop'
}

/**
 * 同组内并行 lane + 可选冲突对
 * @param {object[]} groupSlots 已 normalize、已按天过滤
 * @param {{ computeConflicts?: boolean }} [opts]
 * @returns {object[]}
 */
function placeSlotGroup(groupSlots, opts = {}) {
  const computeConflicts = opts.computeConflicts !== false
  const sorted = [...groupSlots].sort(
    (a, b) => a.startH - b.startH || b.spanH - a.spanH,
  )
  const laneEnds = []
  const placed = []

  for (const slot of sorted) {
    let lane = laneEnds.findIndex((end) => end <= slot.startH)
    if (lane === -1) {
      lane = laneEnds.length
      laneEnds.push(0)
    }
    laneEnds[lane] = slot.endH
    placed.push({ ...slot, lane })
  }

  for (const slot of placed) {
    const timePeers = placed.filter(
      (other) => other.startH < slot.endH && other.endH > slot.startH,
    )
    slot.laneCount = Math.max(...timePeers.map((p) => p.lane), 0) + 1
    if (!computeConflicts) {
      slot.conflictPeers = []
      continue
    }
    slot.conflictPeers = [
      ...new Set(
        timePeers
          .filter(
            (other) =>
              other !== slot &&
              (other.course !== slot.course ||
                String(other.sectionCode || '') !== String(slot.sectionCode || '')),
          )
          .map((p) => p.course)
          .filter(Boolean),
      ),
    ]
  }

  return placed
}

/**
 * 同天并行 lane：支持不同起始时间重叠
 * addDropPreview：拟退视为已腾出，退课格不参与占用组冲突/lane（与选课基线一致）
 */
function placeSlotsForDay(day) {
  const slots = (props.schedule || [])
    .filter((s) => s.day === day)
    .map(normalizeSlot)

  // 加退预览：占用组=保留+加+重修；幽灵组=退课（可展示、不算冲突）
  if (isAddDropPreviewLegend.value) {
    const occupying = slots.filter((s) => !isDropApplicationSlot(s))
    const dropGhosts = slots.filter((s) => isDropApplicationSlot(s))
    return [
      ...placeSlotGroup(occupying, { computeConflicts: true }),
      ...placeSlotGroup(dropGhosts, { computeConflicts: false }),
    ]
  }

  return placeSlotGroup(slots, { computeConflicts: true })
}

const placedByDay = computed(() => {
  const map = {}
  for (const day of DAY_KEYS) {
    map[day] = placeSlotsForDay(day)
  }
  return map
})

function blockStyle(slot) {
  const rh = effectiveRowH.value
  const inset = 1
  const topPx = (slot.startH - HOUR_START) * rh + inset
  const heightPx = slot.spanH * rh - inset * 2
  const laneWidth = 100 / slot.laneCount
  const leftPct = slot.lane * laneWidth
  return {
    top: `${topPx}px`,
    height: `${Math.max(heightPx, rh - inset * 2)}px`,
    left: `calc(${leftPct}% + ${inset}px)`,
    width: `calc(${laneWidth}% - ${inset * 2}px)`,
  }
}

/**
 * 本单操作虚线 class：add | drop | retake
 * @param {object} slot
 */
function applicationOpClass(slot) {
  const op = String(slot?.applicationOp || '').toLowerCase()
  if (op === 'add') return 'is-op-add'
  if (op === 'drop') return 'is-op-drop'
  if (op === 'retake') return 'is-op-retake'
  return ''
}

/**
 * 增量 dp：仅 hasFee → 红虚线（费用课程）；不再「重修必红」
 * @param {object} slot
 */
function feeBorderClass(slot) {
  if (slot?.hasFee) return 'is-fee'
  return ''
}

/**
 * 格子描边 class：增量 dq — 待定加课/重修无费用仅黄底（solid）；费用/拟退/本轮选择仍 dashed
 * @param {object} slot
 * @param {string} opClass applicationOpClass 结果
 * @param {string} feeClass feeBorderClass 结果
 */
function strokeClass(slot, opClass, feeClass) {
  const layer = slot.layer || (slot.preview ? 'preview' : 'confirmed')
  // 费用课程：红虚线
  if (feeClass) return 'is-dashed'
  // 拟退：灰虚线
  if (opClass === 'is-op-drop') return 'is-dashed'
  // 待定加课/重修无费用：仅黄底，无虚线（增量 dq）
  if (opClass === 'is-op-add' || opClass === 'is-op-retake') return 'is-solid'
  // 在线选课本轮选择等：保留黄虚
  if (slot.stroke === 'dashed' || layer === 'preview') return 'is-dashed'
  return 'is-solid'
}

function blockClass(slot) {
  const layer = slot.layer || (slot.preview ? 'preview' : 'confirmed')
  const stacked = slot.laneCount > 1 ? 'is-narrow' : ''
  const op = applicationOpClass(slot)
  const fee = feeBorderClass(slot)
  const stroke = strokeClass(slot, op, fee)
  if (layer === 'required') return ['cell-block', 'is-required', stroke, stacked, op, fee]
  if (layer === 'preview') return ['cell-block', 'is-preview', stroke, stacked, op, fee]
  // 旧 other/application/admin：我的课程并入选修色
  if (layer === 'other' || layer === 'application' || layer === 'admin') {
    return ['cell-block', 'is-confirmed', stroke, stacked, op, fee]
  }
  if (layer === 'elective') return ['cell-block', 'is-confirmed', stroke, stacked, op, fee]
  return ['cell-block', 'is-confirmed', stroke, stacked, op, fee]
}

function displayCourseCode(slot) {
  return slot?.course || ''
}

function displayName(slot) {
  if (!slot) return ''
  if (isZh.value) return slot.courseName || slot.courseNameEn || ''
  return slot.courseNameEn || slot.courseName || ''
}

function displayLecturer(slot) {
  if (!slot) return ''
  if (isZh.value) return slot.lecturer || slot.lecturerEn || ''
  return slot.lecturerEn || slot.lecturer || ''
}

function displayRoom(slot) {
  if (!slot?.room) return ''
  return formatVenueDisplay(slot.room)
}

function blockTitle(slot) {
  const parts = [
    displayCourseCode(slot),
    displayName(slot),
    displayLecturer(slot)
      ? `${t('courseRegistration.student.scheduleCellLecturer')}: ${displayLecturer(slot)}`
      : '',
    displayRoom(slot)
      ? `${t('courseRegistration.student.scheduleCellRoom')}: ${displayRoom(slot)}`
      : '',
    slot.weekRange
      ? `${t('courseRegistration.student.scheduleCellWeeks')}: ${slot.weekRange}`
      : '',
    layerLabel(slot),
  ]
  return parts.filter(Boolean).join(' · ')
}

function layerLabel(slot) {
  const op = String(slot?.applicationOp || '').toLowerCase()
  // 增量 dp：费用课程 / 待定申请（加课·重修统一）
  if (slot?.hasFee && (op === 'add' || op === 'retake' || op === 'drop')) {
    return t('courseRegistration.student.scheduleLegendFeeCourse')
  }
  if (op === 'add' || op === 'retake') {
    return t('courseRegistration.student.scheduleLegendAppPending')
  }
  if (op === 'drop') return t('courseRegistration.student.scheduleLegendAppDrop')
  const layer = slot.layer || (slot.preview ? 'preview' : 'confirmed')
  if (layer === 'required') return t('courseRegistration.student.scheduleLegendRequired')
  if (layer === 'preview') return t('courseRegistration.student.scheduleLegendPreview')
  if (layer === 'elective' || layer === 'other' || layer === 'application' || layer === 'admin') {
    return isMyResultLegend.value
      ? t('courseRegistration.student.scheduleLegendElective')
      : t('courseRegistration.student.scheduleLegendConfirmed')
  }
  if (isMyResultLegend.value) return t('courseRegistration.student.scheduleLegendElective')
  return t('courseRegistration.student.scheduleLegendConfirmed')
}

function weekLine(slot) {
  if (!slot?.weekRange) return ''
  return t('courseRegistration.student.scheduleCellWeeksValue', { range: slot.weekRange })
}

function hourLabel(hour) {
  return formatHourRangeLabel(hour, timeLocale.value)
}

function slotKey(slot) {
  return `${slot.course}-${slot.sectionCode || ''}-${slot.startH}-${slot.lane}`
}

function isDashedSlot(slot) {
  const layer = slot.layer || (slot.preview ? 'preview' : 'confirmed')
  return slot.stroke === 'dashed' || layer === 'preview'
}

function showConflictMark(slot) {
  // 退课申请格不打冲突（拟退已腾出；与选课允许加/重修一致）
  if (isDropApplicationSlot(slot)) return false
  return isDashedSlot(slot) && Array.isArray(slot.conflictPeers) && slot.conflictPeers.length > 0
}

function formatConflictCourses(codes) {
  return (codes || []).filter(Boolean).join(isZh.value ? '、' : ', ')
}

function conflictTip(slot) {
  return t('courseRegistration.student.volunteerSheet.clashRowTip', {
    courses: formatConflictCourses(slot.conflictPeers),
  })
}
</script>

<template>
  <div
    class="week-grid-wrap"
    :class="{
      'is-stretch': stretch,
      'is-compact': compact,
      'is-my-result': isMyResultLegend,
    }"
    :style="{
      '--week-grid-row-h': `${effectiveRowH}px`,
      '--week-grid-body-h': stretch ? '100%' : `${BODY_H}px`,
      '--week-grid-stretch-h': stretch ? `${effectiveBodyH}px` : undefined,
      '--week-grid-time-col': compact ? '56px' : '88px',
      '--week-grid-day-min': compact ? '56px' : '88px',
    }"
  >
    <!-- 浅蓝短 tip 在图例之上（申请预览；与 header 去重） -->
    <p v-if="bannerHint" class="week-grid-banner-hint">{{ bannerHint }}</p>
    <ul v-if="showLegend" class="week-grid-legend" aria-label="schedule legend">
      <li>
        <span class="lg-swatch is-required is-solid" />{{
          t('courseRegistration.student.scheduleLegendRequired')
        }}
      </li>
      <template v-if="isAddDropPreviewLegend">
        <li>
          <span class="lg-swatch is-confirmed is-solid" />{{
            t('courseRegistration.student.scheduleLegendElective')
          }}
        </li>
        <!-- 增量 dq：待定仅黄底；费用红虚 -->
        <li>
          <span class="lg-swatch is-op-pending is-solid" />{{
            t('courseRegistration.student.scheduleLegendAppPending')
          }}
        </li>
        <li>
          <span class="lg-swatch is-fee is-dashed" />{{
            t('courseRegistration.student.scheduleLegendFeeCourse')
          }}
        </li>
      </template>
      <template v-else-if="isMyResultLegend">
        <li>
          <span class="lg-swatch is-confirmed is-solid" />{{
            t('courseRegistration.student.scheduleLegendElective')
          }}
        </li>
      </template>
      <template v-else>
        <li>
          <span class="lg-swatch is-confirmed is-solid" />{{
            t('courseRegistration.student.scheduleLegendConfirmed')
          }}
        </li>
        <li>
          <span class="lg-swatch is-preview is-dashed" />{{
            t('courseRegistration.student.scheduleLegendPreview')
          }}
        </li>
      </template>
    </ul>

    <div class="week-grid">
      <div class="week-grid-header">
        <div class="hour-head corner" />
        <div
          v-for="day in dayHeaders"
          :key="`head-${day.key}`"
          class="day-head"
          :class="{ 'is-weekend': day.weekend }"
        >
          {{ day.label }}
        </div>
      </div>

      <div ref="bodyRef" class="week-grid-body">
        <div class="time-gutter">
          <div
            v-for="hour in hours"
            :key="`time-${hour}`"
            class="hour-label"
          >
            {{ hourLabel(hour) }}
          </div>
        </div>

        <div class="days-board">
          <div
            v-for="day in dayHeaders"
            :key="`col-${day.key}`"
            class="day-column"
            :class="{ 'is-weekend': day.weekend }"
          >
            <div
              v-for="hour in hours"
              :key="`${day.key}-cell-${hour}`"
              class="grid-cell"
            />
            <div class="day-blocks">
              <div
                v-for="slot in placedByDay[day.key]"
                :key="slotKey(slot)"
                :class="blockClass(slot)"
                :style="blockStyle(slot)"
                :title="blockTitle(slot)"
              >
                <span
                  v-if="showConflictMark(slot)"
                  class="hint-popover-wrap cell-conflict-mark"
                  @click.stop
                >
                  <span
                    class="hint-popover-trigger cell-conflict-icon"
                    tabindex="0"
                    role="img"
                    :aria-label="conflictTip(slot)"
                  >
                    !
                  </span>
                  <span class="hint-popover-content hint-popover-content--sm" role="tooltip">
                    {{ conflictTip(slot) }}
                  </span>
                </span>
                <div class="cell-code">{{ displayCourseCode(slot) }}</div>
                <div v-if="displayName(slot)" class="cell-name">{{ displayName(slot) }}</div>
                <div v-if="displayLecturer(slot)" class="cell-meta">{{ displayLecturer(slot) }}</div>
                <div v-if="displayRoom(slot)" class="cell-meta">{{ displayRoom(slot) }}</div>
                <div v-if="slot.weekRange" class="cell-meta cell-weeks">{{ weekLine(slot) }}</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.week-grid-wrap {
  overflow-x: auto;
  flex-shrink: 0;
  --week-grid-time-col: 88px;
  --week-grid-day-min: 88px;
}

.week-grid-wrap.is-stretch {
  flex: 1;
  min-height: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

/* 增量 bu：申请表内嵌 — 无横滑，列宽随容器 */
.week-grid-wrap.is-compact {
  overflow-x: hidden;
}

/* 增量 bv：空间不足时竖滑，勿 hidden 裁切底部时段 */
.week-grid-wrap.is-compact.is-stretch .week-grid-body {
  overflow-y: auto;
}

.week-grid-wrap.is-compact .week-grid-legend {
  gap: 6px 10px;
  margin: 0 0 4px;
  font-size: 10px;
}

.week-grid-wrap.is-compact .lg-swatch {
  width: 11px;
  height: 11px;
}

.week-grid-wrap.is-compact .day-head {
  min-height: 24px;
  padding: 2px;
  font-size: 11px;
}

.week-grid-wrap.is-compact .hour-head,
.week-grid-wrap.is-compact .hour-label {
  font-size: 9px;
  padding: 1px 2px;
}

.week-grid-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 14px;
  margin: 0 0 6px;
  padding: 0;
  list-style: none;
  font-size: 12px;
  color: #4b5563;
}

.week-grid-banner-hint {
  margin: 0 0 8px;
  padding: 8px 12px;
  border-radius: 6px;
  border: 1px solid #bfdbfe;
  border-left: 3px solid #2563eb;
  background: #eff6ff;
  color: #1e3a8a;
  font-size: 12px;
  line-height: 1.5;
}

.week-grid-banner-hint + .week-grid-legend {
  margin-top: 0;
}

.week-grid-legend li {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.lg-swatch {
  width: 14px;
  height: 14px;
  border-radius: 3px;
  box-sizing: border-box;
}

.lg-swatch.is-required.is-solid {
  background: #1d4ed8;
}

.lg-swatch.is-confirmed.is-solid {
  background: #bfdbfe;
  border: 1px solid #93c5fd;
}

.lg-swatch.is-other.is-solid {
  background: #f59e0b;
}

/* 增量 cz/db：本轮选择图例 — 浅黄 + 粗琥珀虚线 */
.lg-swatch.is-preview.is-dashed {
  background: #fef9c3;
  border: 3px dashed #d97706;
}

.week-grid {
  width: 100%;
  min-width: 704px;
  font-size: 12px;
  border: 1px solid #e5e7eb;
  background: #fff;
  text-align: center;
  flex-shrink: 0;
}

.week-grid-wrap.is-compact .week-grid {
  min-width: 0;
  font-size: 10px;
}

.week-grid-wrap.is-stretch .week-grid {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.week-grid-header {
  display: grid;
  grid-template-columns: var(--week-grid-time-col, 88px) repeat(
      7,
      minmax(var(--week-grid-day-min, 88px), 1fr)
    );
  border-bottom: 1px solid #e5e7eb;
}

.hour-head,
.hour-label {
  display: flex;
  align-items: center;
  justify-content: center;
  background: #f9fafb;
  color: #6b7280;
  font-weight: 500;
  padding: 2px 4px;
  text-align: center;
  font-size: 10px;
  line-height: 1.25;
  white-space: normal;
  word-break: break-word;
  box-sizing: border-box;
}

.hour-head.corner {
  border-right: 1px solid #e5e7eb;
}

.day-head {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 4px;
  min-height: 32px;
  text-align: center;
  background: #f3f4f6;
  font-weight: 600;
  color: #374151;
  border-right: 1px solid #e5e7eb;
  box-sizing: border-box;
}

.day-head.is-weekend {
  background: #fafafa;
  color: #9ca3af;
}

.week-grid-body {
  display: flex;
  align-items: stretch;
  min-height: var(--week-grid-body-h, 672px);
}

.week-grid-wrap.is-stretch .week-grid-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}

.week-grid-wrap.is-stretch .time-gutter,
.week-grid-wrap.is-stretch .day-column {
  height: var(--week-grid-stretch-h, auto);
  flex-shrink: 0;
}

.week-grid-wrap.is-stretch .day-column {
  min-height: var(--week-grid-stretch-h, auto);
}

.time-gutter {
  width: var(--week-grid-time-col, 88px);
  flex-shrink: 0;
  border-right: 1px solid #e5e7eb;
}

.hour-label {
  height: var(--week-grid-row-h, 48px);
  min-height: var(--week-grid-row-h, 48px);
  border-bottom: 1px solid #e5e7eb;
}

.days-board {
  flex: 1;
  display: grid;
  grid-template-columns: repeat(7, minmax(var(--week-grid-day-min, 88px), 1fr));
  min-width: 0;
}

.day-column {
  position: relative;
  border-right: 1px solid #e5e7eb;
  min-height: var(--week-grid-body-h, 672px);
}

.day-column.is-weekend .grid-cell {
  background: #f1f5f9;
}

.grid-cell {
  height: var(--week-grid-row-h, 48px);
  min-height: var(--week-grid-row-h, 48px);
  border-bottom: 1px solid #e5e7eb;
  background: #fff;
  box-sizing: border-box;
}

.day-blocks {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 1;
}

.cell-block {
  position: absolute;
  pointer-events: auto;
  padding: 2px 3px;
  border-radius: 4px;
  overflow: visible;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 0;
  text-align: center;
  line-height: 1.2;
  gap: 0;
  min-width: 0;
}

.cell-conflict-mark {
  position: absolute;
  top: 2px;
  right: 2px;
  z-index: 3;
  display: inline-flex;
  align-items: center;
}

.cell-conflict-icon {
  display: inline-flex;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: #d97706;
  color: #fff;
  font-size: 11px;
  font-weight: 700;
  align-items: center;
  justify-content: center;
  line-height: 1;
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.85);
}

.cell-conflict-mark .hint-popover-content {
  top: auto;
  bottom: calc(100% + 6px);
  left: auto;
  right: 0;
  transform: none;
  z-index: 50;
  min-width: 160px;
  max-width: min(280px, 50vw);
  text-align: left;
  white-space: normal;
}

/* 必修 / 已确认选修（我的课表 + 在线选课预览共用） */
.cell-block.is-required.is-solid {
  background: #1d4ed8;
  color: #fff;
}

.cell-block.is-confirmed.is-solid {
  background: #bfdbfe;
  color: #111827;
}

.cell-block.is-other.is-solid {
  background: #f59e0b;
  color: #78350f;
}

/*
 * 增量 dq：
 * - 待定申请（加课/重修无费用）：浅黄底，无虚线描边
 * - 费用课程（hasFee）：浅黄底 + 红虚线
 * - 本轮选择（register preview）：仍浅黄底 + 黄/琥珀虚线
 * @deprecated dp 待定曾用黄虚线；dq 改为仅黄底
 */
.cell-block.is-solid.is-op-add:not(.is-fee),
.cell-block.is-solid.is-op-retake:not(.is-fee) {
  z-index: 2;
  background: #fef9c3;
  color: #713f12;
  border: none;
  box-shadow: none;
}

.cell-block.is-preview.is-dashed:not(.is-fee) {
  z-index: 2;
  background: #fef9c3;
  color: #713f12;
  border: 3px dashed #d97706;
  box-shadow: none;
}

.cell-block.is-dashed.is-fee,
.cell-block.is-preview.is-dashed.is-fee,
.cell-block.is-solid.is-fee {
  z-index: 2;
  background: #fef9c3;
  color: #713f12;
  border: 3px dashed #ef4444;
  box-shadow: none;
}

/*
 * @deprecated 增量 cz 前：无 op 的虚线曾用绿底；现并入本轮选择黄虚
 */
.cell-block.is-required.is-dashed:not(.is-op-add):not(.is-op-drop):not(.is-op-retake):not(.is-fee),
.cell-block.is-confirmed.is-dashed:not(.is-op-add):not(.is-op-drop):not(.is-op-retake):not(.is-fee) {
  background: #fef9c3;
  color: #713f12;
  border: 3px dashed #d97706;
}

/* 拟退幽灵压在占用组之下，避免盖住同档加课/重修 */
.cell-block.is-dashed.is-op-drop {
  z-index: 1;
  border: 2px dashed #9ca3af;
  opacity: 0.88;
}

/* 图例 dq：待定仅黄底；费用红虚 */
.lg-swatch.is-op-pending.is-solid {
  background: #fef9c3;
  border: 1px solid #fde68a;
}

.lg-swatch.is-op-add.is-dashed {
  background: #fef9c3;
  border: 3px dashed #d97706;
}

.lg-swatch.is-op-drop.is-dashed {
  background: transparent;
  border: 2px dashed #9ca3af;
}

.lg-swatch.is-fee.is-dashed,
.lg-swatch.is-op-retake.is-dashed {
  background: #fef9c3;
  border: 3px dashed #ef4444;
}

.cell-code {
  font-weight: 700;
  font-size: clamp(10px, calc(var(--week-grid-row-h, 48px) * 0.24), 14px);
  line-height: 1.2;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
}

.cell-name {
  font-size: clamp(10px, calc(var(--week-grid-row-h, 48px) * 0.22), 13px);
  font-weight: 600;
  line-height: 1.2;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cell-meta {
  font-size: clamp(9px, calc(var(--week-grid-row-h, 48px) * 0.2), 12px);
  font-weight: 500;
  line-height: 1.2;
  opacity: 0.92;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cell-weeks {
  font-weight: 600;
}

.cell-block.is-narrow .cell-code {
  font-size: clamp(9px, calc(var(--week-grid-row-h, 48px) * 0.2), 12px);
}

.cell-block.is-narrow .cell-name {
  font-size: clamp(9px, calc(var(--week-grid-row-h, 48px) * 0.18), 11px);
}

.cell-block.is-narrow .cell-meta {
  font-size: clamp(8px, calc(var(--week-grid-row-h, 48px) * 0.16), 10px);
}
</style>

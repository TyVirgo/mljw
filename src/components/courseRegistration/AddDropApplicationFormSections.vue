<script setup>
/**
 * 加退重修申请弹窗分节表单（对齐学籍异动 section-bar）
 */
import { computed, onUnmounted, ref } from 'vue'
import { useAppI18n } from '../../composables/useAppI18n.js'
import CourseRegistrationCallout from './CourseRegistrationCallout.vue'
import {
  RETAKE_TYPE_OPTIONS,
  getVisibleAddDropSections,
  buildAddDropSectionBars,
  applyIntentFlagsPatch,
  getDropLineRemoveBlockInfo,
} from '../../data/courseRegistration/addDropFormSections.js'
import {
  retakeHistoryFromCourse,
  formatGradeToZh,
  listTranscriptLatestByRetakeType,
  listTranscriptForRetakeCourse,
  formatPreviousCourseGradesText,
} from '../../data/courseRegistration/studentTranscript.js'
import { getPreviousAcademicSession } from '../../data/intakeSets.js'
import {
  getAddDropFormNoteKeys,
  getAddDropFormNotesTitleKey,
  getAddDropDeclarationExtraKey,
} from '../../data/courseRegistration/addDropListColumns.js'
import { formatCourseSectionName } from '../../utils/courseSectionDisplay.js'
import {
  resolveRetakeStudyModeKey,
  studyModeLabel,
} from '../../data/courseRegistration/studyMode.js'
import {
  CREDIT_FEE_RATES,
  SST_RATE,
  formatAmountRmb,
  sumAddGraduationExcessBillable,
  isAddGraduationExcessFeeLine,
} from '../../data/courseRegistration/addDropFeeRates.js'
import {
  addDropLineKey,
  buildDropCreditBreakdown,
} from '../../data/courseRegistration/addDropMultiItems.js'
import {
  displayClassTimeVenueFromFields,
} from '../../data/courseRegistration/sectionScheduleFields.js'
import { formatUnifiedCourseCategoryFromLine } from '../../data/courseRegistration/unifiedCourseCategory.js'
import {
  getCourseById,
  getCourseByCode,
} from '../../data/courseRegistration/selectableCourses.js'
import AttachmentPreviewTrigger from '../common/AttachmentPreviewTrigger.vue'
import AddDropTermCreditStrip from './AddDropTermCreditStrip.vue'
import { resolveDropRefundNeedText } from '../../data/courseRegistration/addDropPaidRetakeRefund.js'

const MAX_DROP_ATTACHMENTS = 5

function formatAttachSize(bytes) {
  const n = Number(bytes) || 0
  if (n <= 0) return ''
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(2)} MB`
}

const props = defineProps({
  form: { type: Object, required: true },
  studentFields: { type: Object, required: true },
  academicSessionOptions: { type: Array, default: () => [] },
  availableActionOptions: { type: Array, default: () => [] },
  /** 由列表 Tab 锁定类型时只读展示，不可切换（已废弃 Tab；默认 false） */
  actionLocked: { type: Boolean, default: false },
  /** 主类型三选一（加/退/重修）；缺省从 availableActionOptions 推导 */
  availablePrimaryOptions: { type: Array, default: () => [] },
  /** 当前主类型是否允许勾选「同时退课」 */
  canLinkDrop: { type: Boolean, default: true },
  /** 已解析的主课 / 加课 / 退课对象 */
  primaryCourse: { type: Object, default: null },
  dropCourse: { type: Object, default: null },
  addCourse: { type: Object, default: null },
  /** 费用试算汇总 { items, total } */
  feeEstimate: { type: Object, default: null },
  /** 学期三卡学分条 { ge, me, mandatory } */
  termCreditStrip: { type: Object, default: null },
  /**
   * 硬拦用因修未修（含拟退不含拟加）
   * { ge, me, mandatory }
   */
  termCatchUpCredits: {
    type: Object,
    default: () => ({ ge: 0, me: 0, mandatory: 0 }),
  },
  /**
   * 蓝底 tip 固定落下快照（增量 ah：仅 tip；矩阵未修跟 strip）；不传则回退 termCatchUpCredits
   */
  situationCatchUpCredits: {
    type: Object,
    default: null,
  },
  /**
   * 学分条基线（GE/ME/必修等）；条投影用，不再作为退课红字「退课前」
   */
  termCreditStripBaseline: { type: Object, default: null },
  /**
   * 可退池学分总和（与退课选课器 courses / listMyResultCourses 同源）
   * 「选择」旁摘要：退课前 = 本值
   */
  dropPoolCreditsTotal: { type: Number, default: 0 },
  /** 净学分超出学期上限（当前 − 拟退 + 拟加/重修 − 上限） */
  termCreditExcess: { type: Number, default: 0 },
  /** 学期学分上限（拟退移除闸门用） */
  termCreditMax: { type: Number, default: 0 },
  /** 未审投影后学期净学分基线（拟退移除闸门用） */
  termCurrentCredits: { type: Number, default: 0 },
  /** 白名单绕过学期学分上限 */
  bypassCreditMax: { type: Boolean, default: false },
  /** 学分条基于未审申请估算时展示感叹号 tip */
  showPendingEstimateTip: { type: Boolean, default: false },
  /** 二次申请门控（未审/待缴）：用于展示拦截提示 */
  primaryTypePendingBlocked: { type: Boolean, default: false },
  /** 窗内拦截提示文案（未审/待缴原因） */
  secondApplicationBlockTip: { type: String, default: '' },
  /** 门控时禁用选课等操作（三是否仍可看） */
  formOpsDisabled: { type: Boolean, default: false },
})

const emit = defineEmits([
  'update:form',
  'pick-course',
  'attachments-add',
  'remove-attachment',
  'clear-attachments',
  /**
   * @deprecated 增量 x：预览按钮已移到申请弹窗底栏左侧，表单内不再触发
   */
  'preview-schedule',
])

const { t, isZh } = useAppI18n()
const timeLocale = computed(() => (isZh.value ? 'zh' : 'en'))

/** 增量 co：默认左栏加宽，避免学分条 GE/ME 胶囊默认缩略 */
const SPLIT_LEFT_DEFAULT_PERCENT = 56
const SPLIT_LEFT_MIN_PERCENT = 36
const SPLIT_LEFT_MAX_PERCENT = 68

/** 分栏根节点，用于按容器宽度算百分比 */
const splitRootRef = ref(null)
/** 左栏宽度百分比 */
const leftWidthPercent = ref(SPLIT_LEFT_DEFAULT_PERCENT)
/** 是否正在拖拽分栏 */
const isSplitDragging = ref(false)
/** 增量 dp：左栏课表信息区是否收起 */
const leftPaneCollapsed = ref(false)
/** 收起前记住的左栏宽度，展开时还原 */
const leftWidthBeforeCollapse = ref(SPLIT_LEFT_DEFAULT_PERCENT)

/**
 * 切换左栏课表信息区收起/展开
 */
function toggleLeftPaneCollapsed() {
  if (leftPaneCollapsed.value) {
    leftPaneCollapsed.value = false
    leftWidthPercent.value = clampSplitLeftPercent(leftWidthBeforeCollapse.value)
    return
  }
  leftWidthBeforeCollapse.value = leftWidthPercent.value
  leftPaneCollapsed.value = true
  teardownSplitDragListeners()
}

/** 拖拽过程中挂在 window 上的监听，卸载时清理 */
let splitPointerMoveHandler = null
let splitPointerUpHandler = null

/**
 * 将左栏百分比限制在允许范围内
 * @param {number} percent 原始百分比
 * @returns {number}
 */
function clampSplitLeftPercent(percent) {
  const n = Number(percent)
  if (!Number.isFinite(n)) return SPLIT_LEFT_DEFAULT_PERCENT
  return Math.min(SPLIT_LEFT_MAX_PERCENT, Math.max(SPLIT_LEFT_MIN_PERCENT, n))
}

/** 仅移除 window 上的分栏拖拽监听（不改拖拽态） */
function clearSplitDragListeners() {
  if (splitPointerMoveHandler) {
    window.removeEventListener('pointermove', splitPointerMoveHandler)
    splitPointerMoveHandler = null
  }
  if (splitPointerUpHandler) {
    window.removeEventListener('pointerup', splitPointerUpHandler)
    window.removeEventListener('pointercancel', splitPointerUpHandler)
    splitPointerUpHandler = null
  }
}

/** 解除分栏拖拽监听并结束拖拽态 */
function teardownSplitDragListeners() {
  clearSplitDragListeners()
  isSplitDragging.value = false
}

/**
 * 开始拖拽中间分栏滑块
 * @param {PointerEvent} event
 */
function onSplitterPointerDown(event) {
  if (leftPaneCollapsed.value) return
  if (event.button != null && event.button !== 0) return
  event.preventDefault()
  const root = splitRootRef.value
  if (!root) return
  clearSplitDragListeners()
  isSplitDragging.value = true

  /**
   * 按指针横坐标更新左栏百分比
   * @param {PointerEvent} moveEvent
   */
  splitPointerMoveHandler = (moveEvent) => {
    const rect = root.getBoundingClientRect()
    if (!rect.width) return
    const nextPercent = ((moveEvent.clientX - rect.left) / rect.width) * 100
    leftWidthPercent.value = clampSplitLeftPercent(nextPercent)
  }
  splitPointerUpHandler = () => {
    teardownSplitDragListeners()
  }
  window.addEventListener('pointermove', splitPointerMoveHandler)
  window.addEventListener('pointerup', splitPointerUpHandler)
  window.addEventListener('pointercancel', splitPointerUpHandler)
}

/** 双击分栏滑块：恢复默认左右比例 */
function resetSplitRatio() {
  leftWidthPercent.value = SPLIT_LEFT_DEFAULT_PERCENT
}

/**
 * 键盘微调左栏宽度（左右方向键）
 * @param {KeyboardEvent} event
 */
function onSplitterKeydown(event) {
  const step = event.shiftKey ? 5 : 2
  if (event.key === 'ArrowLeft') {
    leftWidthPercent.value = clampSplitLeftPercent(leftWidthPercent.value - step)
    event.preventDefault()
  } else if (event.key === 'ArrowRight') {
    leftWidthPercent.value = clampSplitLeftPercent(leftWidthPercent.value + step)
    event.preventDefault()
  } else if (event.key === 'Home') {
    resetSplitRatio()
    event.preventDefault()
  }
}

onUnmounted(() => {
  teardownSplitDragListeners()
})

const formAttachments = computed(() => {
  const list = Array.isArray(props.form.attachments) ? props.form.attachments : []
  if (list.length) return list
  if (props.form.attachmentName) return [{ name: props.form.attachmentName, size: 0 }]
  return []
})

function onAttachInputChange(event) {
  const files = Array.from(event.target.files || [])
  emit('attachments-add', files)
  event.target.value = ''
}

function timeVenueDisplay(fields) {
  return displayClassTimeVenueFromFields(
    {
      time: fields?.time,
      classTime: fields?.classTime,
      venue: fields?.venue,
      room: fields?.venue,
      weekRange: fields?.weekRange,
      meetings: fields?.meetings,
    },
    timeLocale.value,
  )
}

function timeVenueLines(fields) {
  const text = timeVenueDisplay(fields)
  if (!text || text === '—') return []
  return String(text)
    .split(/\n/)
    .map((s) => s.trim())
    .filter(Boolean)
}

const intentFlags = computed(() => ({
  needDrop: props.form.needDrop === 'yes' ? 'yes' : 'no',
  needAdd: props.form.needAdd === 'yes' ? 'yes' : 'no',
  needRetake: props.form.needRetake === 'yes' ? 'yes' : 'no',
}))

const sections = computed(() =>
  getVisibleAddDropSections(props.form.action, intentFlags.value),
)
const sectionBars = computed(() =>
  buildAddDropSectionBars(props.form.action, t, intentFlags.value),
)
const noteKeys = computed(() => getAddDropFormNoteKeys(props.form.action))
const notesTitleKey = computed(() => getAddDropFormNotesTitleKey(props.form.action))
/** 增量 bs：申请说明默认收起 */
const formNotesExpanded = ref(false)
/**
 * 切换申请说明展开/收起
 */
function toggleFormNotesExpanded() {
  formNotesExpanded.value = !formNotesExpanded.value
}
const declarationExtraKey = computed(() => getAddDropDeclarationExtraKey(props.form.action))

const isAddDropLinked = computed(
  () =>
    props.form.action === 'AddDrop' ||
    props.form.action === 'AddDropRetake' ||
    (props.form.needAdd === 'yes' && props.form.needDrop === 'yes'),
)
/**
 * @deprecated 重修说明已改为 showIV 内独立 retakeNotes，不再依赖该计算属性；保留以免旧模板引用报错
 */
const isRetakeDropLinked = computed(
  () =>
    props.form.action === 'RetakeDrop' ||
    props.form.action === 'AddDropRetake' ||
    (props.form.needRetake === 'yes' && props.form.needDrop === 'yes'),
)
void isRetakeDropLinked
/** 有退课意图即用 drop 槽位选课 */
const usesDropSlot = computed(() => props.form.needDrop === 'yes')

const addCourseCredits = computed(() => {
  const lines = props.form.addLines || []
  if (lines.length) {
    return String(lines.reduce((s, l) => s + (Number(l.credits) || 0), 0))
  }
  const course =
    isAddDropLinked.value ? props.addCourse : props.primaryCourse
  const n = course?.credits
  return n == null || n === '' ? '' : String(n)
})

/** 重修课学分合计（独立 retakeLines） */
const retakeCourseCredits = computed(() => {
  const lines = props.form.retakeLines || []
  if (!lines.length) return ''
  return String(lines.reduce((s, l) => s + (Number(l.credits) || 0), 0))
})

const dropCreditBreakdown = computed(() => {
  const raw = buildDropCreditBreakdown(props.form.dropLines || [])
  return {
    total: String(raw.total),
    mandatory: String(raw.mandatory),
    me: String(raw.me),
    ge: String(raw.ge),
  }
})

const hasDropLines = computed(() => (props.form.dropLines || []).length > 0)

/** 拟退学分合计 */
const dropCreditsSum = computed(() =>
  (props.form.dropLines || []).reduce((sum, line) => sum + (Number(line.credits) || 0), 0),
)

/**
 * 退课前 = 可退池学分总和（与弹窗表内可全选课程一致）
 * @returns {number}
 */
const dropMetaOriginalTermTotal = computed(() => Number(props.dropPoolCreditsTotal) || 0)

/*
 * @deprecated 旧「退课前」=学分条 GE+ME+必修已选；增量 al 摘要改读 dropPoolCreditsTotal，保留对照勿删。
 * function dropMetaOriginalFromTermStripBaseline() {
 *   const baseline = props.termCreditStripBaseline
 *   if (!baseline) return 0
 *   return (Number(baseline.geCurrent)||0)+(Number(baseline.meCurrent)||0)+(Number(baseline.mandatorySelected)||0)
 * }
 */

/** 还剩 = 可退池总 − 拟退（不小于 0） */
const dropMetaRemainTermTotal = computed(() =>
  Math.max(0, dropMetaOriginalTermTotal.value - dropCreditsSum.value),
)

/** 「选择」旁退课摘要文案 */
const dropToolbarSummaryText = computed(() => {
  if (!hasDropLines.value) {
    return t('courseRegistration.student.coursePickerNone')
  }
  return t('courseRegistration.student.coursePickerSelectedDropCredits', {
    count: (props.form.dropLines || []).length,
    credits: dropCreditsSum.value,
    original: dropMetaOriginalTermTotal.value,
    remain: dropMetaRemainTermTotal.value,
  })
})

/**
 * 明细「课程类型」：统一类别（必修课 / GE01–04 / ME01–04）
 * @param {object|null|undefined} line
 */
function lineTypeLabel(line) {
  return formatUnifiedCourseCategoryFromLine(line, t, {
    getCourseById,
    getCourseByCode,
  })
}

/**
 * 费用行金额合计（按加课/重修拆分，不含 SST）
 * @param {'Add'|'Retake'} feeAction
 */
function sumFeeAmountByAction(feeAction) {
  const items = props.feeEstimate?.items || []
  return items.reduce((sum, line) => {
    const isRetake =
      line.action === 'Retake' || line.reason === 'retake_full_credits'
    if (feeAction === 'Retake') {
      return isRetake ? sum + (Number(line.amount) || 0) : sum
    }
    if (!isAddGraduationExcessFeeLine(line) || isRetake) return sum
    return sum + (Number(line.amount) || 0)
  }, 0)
}

/** 加课预估费用（仅加课侧，不含 SST） */
const sectionAddFeeAmount = computed(() => {
  if (!(props.form.addLines || []).length && !props.addCourse) return ''
  return formatAmountRmb(sumFeeAmountByAction('Add'))
})

/** 重修预估费用（仅重修侧，不含 SST） */
const sectionRetakeFeeAmount = computed(() => {
  if (!(props.form.retakeLines || []).length) return ''
  return formatAmountRmb(sumFeeAmountByAction('Retake'))
})

/** 费用预估块：加课费用合计 */
const feeBoxAddAmount = computed(() => sumFeeAmountByAction('Add'))

/** 费用预估块：重修费用合计 */
const feeBoxRetakeAmount = computed(() => sumFeeAmountByAction('Retake'))

/** 费用预估块：SST */
const feeBoxSstAmount = computed(() => Math.max(0, Number(props.feeEstimate?.sstAmount) || 0))

/** 费用预估块：课程费合计（不含 SST，供 SST 公式） */
const feeBoxCourseFeeTotal = computed(() => feeBoxAddAmount.value + feeBoxRetakeAmount.value)

/** 费用预估块：应付合计 */
const feeBoxPayableTotal = computed(() => {
  const est = props.feeEstimate
  if (est?.payableTotal != null && est.payableTotal !== '') return Number(est.payableTotal) || 0
  return feeBoxAddAmount.value + feeBoxRetakeAmount.value + feeBoxSstAmount.value
})

/**
 * 按计费动作过滤费用明细行
 * @param {'Add'|'Retake'} feeAction
 */
function feeItemsByAction(feeAction) {
  const items = props.feeEstimate?.items || []
  return items.filter((line) => {
    const isRetake =
      line.action === 'Retake' || line.reason === 'retake_full_credits'
    if (feeAction === 'Retake') return isRetake
    return isAddGraduationExcessFeeLine(line) && !isRetake
  })
}

/** 加课费用逐课过程文案列表 */
const feeBoxAddDetailLines = computed(() =>
  feeItemsByAction('Add').map((line) => formatFeeDetailProcessLine(line)),
)

/** 重修费用逐课过程文案列表 */
const feeBoxRetakeDetailLines = computed(() =>
  feeItemsByAction('Retake').map((line) => formatFeeDetailProcessLine(line)),
)

/**
 * 单条计费过程：课号 · 科类 · 应收学分 × 单价 = 金额
 * @param {object} line feeEstimate item
 */
function formatFeeDetailProcessLine(line) {
  const code = String(line?.courseCode || line?.courseName || '—').trim() || '—'
  const stream = feeStreamLabel(line?.feeStream) || '—'
  const n = Math.max(0, Number(line?.billableCredits) || 0)
  const rate = Math.max(0, Number(line?.rate) || 0)
  const amount = formatAmountRmb(Number(line?.amount) || 0)
  return t('courseRegistration.student.feeDetailProcessLine', {
    code,
    stream,
    n,
    rate,
    amount,
  })
}

/**
 * SST 过程文案：有税则课程费合计 × 税率；否则空（模板显示 0 RMB）
 */
const feeBoxSstProcessText = computed(() => {
  const sst = feeBoxSstAmount.value
  if (!(sst > 0)) return ''
  const ratePct = Math.round(
    (Number(props.feeEstimate?.sstRate) || SST_RATE) * 100,
  )
  return t('courseRegistration.student.feeSstProcessLine', {
    fee: formatAmountRmb(feeBoxCourseFeeTotal.value),
    rate: ratePct,
    sst: formatAmountRmb(sst),
  })
})

function hasAddOrRetakeLines() {
  if ((props.form.addLines || []).length || (props.form.retakeLines || []).length) {
    return true
  }
  const course = isAddDropLinked.value ? props.addCourse : props.primaryCourse
  return Boolean(course)
}

/** 学期超出：仅学分条 GE/ME 学期总分（由父级传入） */
const sectionTermExcessCredits = computed(() => {
  const action = props.form.action
  if (action === 'Drop') return ''
  if (!hasAddOrRetakeLines() && !(Number(props.termCreditExcess) > 0)) return ''
  return String(Math.max(0, Number(props.termCreditExcess) || 0))
})

/** 毕业超出（计费）：仅加课侧，不含重修全额 */
const sectionGradExcessCredits = computed(() => {
  const action = props.form.action
  if (action === 'Drop') return ''
  if (!hasAddOrRetakeLines()) return ''
  return String(Math.max(0, sumAddGraduationExcessBillable(props.feeEstimate)))
})

/**
 * 增量 cb：demo 常显学期超出 / 毕业超出 / 加课费用（仅 tip，不因无超出隐藏）
 * @deprecated 增量 ca 条件显隐已撤回；保留计算属性以免模板误引用时报错
 */
const showAddTermExcessField = computed(() => true)

/**
 * @deprecated 增量 ca 条件显隐已撤回；demo 常显
 */
const showAddGradFeeFields = computed(() => true)

/** 加课摘要行列数（demo 固定四列） */
const addCreditsFieldCount = computed(() => 4)

const feeRateTipText = computed(() =>
  t('courseRegistration.student.feeEstimateAddTip', {
    arts: CREDIT_FEE_RATES.arts,
    science: CREDIT_FEE_RATES.science,
    business: CREDIT_FEE_RATES.business,
  }),
)

const sstTipText = computed(() =>
  t('courseRegistration.student.sstTip', { rate: Math.round(SST_RATE * 100) }),
)

const hasFeeBoxContent = computed(
  () =>
    Number(props.feeEstimate?.total) > 0 ||
    Number(props.feeEstimate?.sstAmount) > 0 ||
    (props.feeEstimate?.items || []).length > 0,
)

/**
 * 唯一费用预估块：有加课或重修应付时，放在声明前
 * @deprecated showInlineAddFeeBox / showBottomFeeBox 已合并为此
 */
const showUnifiedFeeBox = computed(() => hasFeeBoxContent.value)

/** @deprecated 已合并到 showUnifiedFeeBox */
const showInlineAddFeeBox = computed(() => false)

/** @deprecated 已合并到 showUnifiedFeeBox */
const showBottomFeeBox = computed(() => false)

/** 原课程区外层类别 Tab（必修 / 公选 / 专选）；仅重修用 */
const RETAKE_ORIGINAL_TYPE_TABS = [
  { key: 'core', labelKey: 'courseRegistration.student.retakePickerTab.core' },
  { key: 'ge', labelKey: 'courseRegistration.student.retakePickerTab.ge' },
  { key: 'me', labelKey: 'courseRegistration.student.retakePickerTab.me' },
]
const retakeOriginalCourseTypeTab = ref('core')

/**
 * 当前重修类型池中各类别门数（供 Tab「（N门课程）」）
 * @returns {{ core: number, ge: number, me: number }}
 */
const retakeOriginalTabCourseCounts = computed(() => {
  const counts = { core: 0, ge: 0, me: 0 }
  if (!canPickRetakeCourse.value) return counts
  const sid = props.studentFields?.studentId
  for (const row of listTranscriptLatestByRetakeType(props.form.retakeType, sid)) {
    if (transcriptMatchesOriginalTypeTab(row, 'core')) counts.core += 1
    else if (transcriptMatchesOriginalTypeTab(row, 'ge')) counts.ge += 1
    else if (transcriptMatchesOriginalTypeTab(row, 'me')) counts.me += 1
  }
  return counts
})

const retakeOriginalCourseTypeTabs = computed(() =>
  RETAKE_ORIGINAL_TYPE_TABS.map((tab) => {
    const count = Number(retakeOriginalTabCourseCounts.value[tab.key]) || 0
    return {
      key: tab.key,
      label: `${t(tab.labelKey)}${t('courseRegistration.student.retakeOriginalTabCourseCount', {
        count,
      })}`,
    }
  }),
)

/**
 * 成绩单行是否匹配外层类别 Tab
 * @param {object|null|undefined} row
 * @param {string} tabKey core|ge|me
 */
function transcriptMatchesOriginalTypeTab(row, tabKey) {
  const type = String(row?.type || '').toUpperCase()
  const source = String(row?.sourceType || '').toLowerCase()
  if (tabKey === 'core') {
    return type === 'CORE' || type === 'MANDATORY' || source === 'required'
  }
  if (tabKey === 'ge') return type === 'GE'
  if (tabKey === 'me') return type === 'ME'
  return true
}

/**
 * 原课程「课程类型」列文案（与外层 Tab 口径一致）
 * @param {object|null|undefined} row
 */
function originalCourseTypeLabel(row) {
  const type = String(row?.type || '').toUpperCase()
  const source = String(row?.sourceType || '').toLowerCase()
  if (type === 'CORE' || type === 'MANDATORY' || source === 'required') {
    return t('courseRegistration.student.retakePickerTab.core')
  }
  if (type === 'GE') return t('courseRegistration.student.retakePickerTab.ge')
  if (type === 'ME') return t('courseRegistration.student.retakePickerTab.me')
  return formatUnifiedCourseCategoryFromLine(row, t, {
    getCourseById,
    getCourseByCode,
  })
}

/** 原课程区标题键（两侧均带必填星） */
const retakeOriginalListTitleKey = computed(() =>
  props.form.retakeType === 'improve_grade'
    ? 'courseRegistration.student.retakeOriginalListTitleImprove'
    : 'courseRegistration.student.retakeOriginalListTitleFailed',
)

/**
 * 一层：挂科/可提升原课列表（重修类型池 ∩ 外层类别 Tab）
 * 附带多行「学年学期：成绩」文本
 */
const retakeOriginalRows = computed(() => {
  if (!canPickRetakeCourse.value) return []
  const sid = props.studentFields?.studentId
  const tabKey = retakeOriginalCourseTypeTab.value
  return listTranscriptLatestByRetakeType(props.form.retakeType, sid)
    .filter((row) => transcriptMatchesOriginalTypeTab(row, tabKey))
    .map((row) => {
      const history = listTranscriptForRetakeCourse(
        row.retakeCourseId || row.courseCode,
        sid,
        row,
      )
      return {
        ...row,
        sessionGradeText: formatPreviousCourseGradesText(history) || formatGradeToZh(row) || '—',
      }
    })
})

/**
 * @param {string} key core|ge|me
 */
function selectRetakeOriginalCourseTypeTab(key) {
  if (retakeOriginalCourseTypeTab.value === key) return
  retakeOriginalCourseTypeTab.value = key
}

/** @deprecated 已改为 sessionGradeText 多行展示；保留兼容 */
function originalGradeZh(row) {
  return formatGradeToZh(row) || '—'
}

function pickRetakeForOriginal(row) {
  emit('pick-course', { target: 'retake', original: row })
}

function sectionFields(mode) {
  const f = props.form
  if (mode === 'drop') {
    // 关联退课槽位只用 drop*，避免误显主课（重修）已选分组/课表
    if (usesDropSlot.value) {
      return {
        sectionId: f.dropSectionId || '',
        groupNo: f.dropSectionCode || '',
        groupName: f.dropSectionName || '',
        weekRange: f.dropWeekRange || '',
        classTime: f.dropClassTime || '',
        venue: f.dropVenue || '',
        lecturers: f.dropLecturers || '',
        time: f.dropTime || '',
        meetings: f.dropMeetings || null,
        classTimeVenue: f.dropClassTimeVenue || '',
      }
    }
    return {
      sectionId: f.dropSectionId || f.sectionId,
      groupNo: f.dropSectionCode || f.sectionCode,
      groupName: f.dropSectionName || f.sectionName,
      weekRange: f.dropWeekRange || f.weekRange,
      classTime: f.dropClassTime || f.classTime,
      venue: f.dropVenue || f.venue,
      lecturers: f.dropLecturers || f.lecturers,
      time: f.dropTime || f.time,
      meetings: f.dropMeetings || f.meetings,
      classTimeVenue: f.dropClassTimeVenue || f.classTimeVenue,
    }
  }
  if (mode === 'add') {
    return {
      sectionId: f.addSectionId || f.sectionId,
      groupNo: f.addSectionCode || f.sectionCode,
      groupName: f.addSectionName || f.sectionName,
      weekRange: f.addWeekRange || f.weekRange,
      classTime: f.addClassTime || f.classTime,
      venue: f.addVenue || f.venue,
      lecturers: f.addLecturers || f.lecturers,
      time: f.addTime || f.time,
      meetings: f.addMeetings || f.meetings,
      classTimeVenue: f.addClassTimeVenue || f.classTimeVenue,
    }
  }
  return {
    sectionId: f.sectionId,
    groupNo: f.sectionCode,
    groupName: f.sectionName,
    weekRange: f.weekRange,
    classTime: f.classTime,
    venue: f.venue,
    lecturers: f.lecturers,
    time: f.time,
    meetings: f.meetings,
    classTimeVenue: f.classTimeVenue,
  }
}

const dropFields = computed(() =>
  sectionFields(usesDropSlot.value ? 'drop' : 'primary'),
)
const addFields = computed(() =>
  sectionFields(isAddDropLinked.value ? 'add' : 'primary'),
)
const primaryFields = computed(() => sectionFields('primary'))

const primaryLabel = computed(() => {
  if (!props.primaryCourse) return ''
  return `${props.primaryCourse.code} — ${props.primaryCourse.name}`
})
const dropLabel = computed(() => {
  if (!props.dropCourse) return ''
  return `${props.dropCourse.code} — ${props.dropCourse.name}`
})
const addLabel = computed(() => {
  if (!props.addCourse) return ''
  return `${props.addCourse.code} — ${props.addCourse.name}`
})

function patch(partial) {
  emit('update:form', { ...props.form, ...partial })
}

function onField(key, event) {
  const value = event?.target ? event.target.value : event
  // 三是否：同步 action 并清空关掉的分区
  if (key === 'needDrop' || key === 'needAdd' || key === 'needRetake') {
    emit('update:form', applyIntentFlagsPatch(props.form, { [key]: value }))
    return
  }
  if (key === 'retakeType') {
    const prev = props.form.retakeType || ''
    // 候选池不同：仅清空重修课行；外层类别 Tab 回到必修
    const poolChanged = prev && value && prev !== value
    retakeOriginalCourseTypeTab.value = 'core'
    if (poolChanged) {
      patch({
        retakeType: value,
        retakeLines: [],
        transcriptId: '',
        previouslyTakenCourse: '',
        gradeEarned: '',
        academicSessionTaken: getPreviousAcademicSession(props.form.academicSession),
        previousCourseGradesText: '',
      })
      return
    }
    patch({ retakeType: value })
    return
  }
  patch({ [key]: value })
}

const canPickRetakeCourse = computed(() => {
  const tpe = props.form.retakeType
  return tpe === 'failed' || tpe === 'improve_grade'
})

const isRetakeFailedType = computed(() => props.form.retakeType === 'failed')

function lineLatestGradeZh(line) {
  if (line?.latestGradeZh) return line.latestGradeZh
  if (line?.latestGradeScore != null && line.latestGradeScore !== '') {
    return formatGradeToZh({ grade: line.latestGrade, score: line.latestGradeScore }) || '—'
  }
  if (line?.latestGrade) return formatGradeToZh(line.latestGrade) || '—'
  const hist = retakeHistoryFromCourse(
    { id: line?.courseId, code: line?.courseCode, name: line?.courseName },
    props.form.academicSession,
  )
  if (hist.latestGradeZh) return hist.latestGradeZh
  const g = hist.latestGrade || hist.gradeEarned
  return g ? formatGradeToZh({ grade: g, score: hist.latestGradeScore }) || g : '—'
}

/**
 * 行内曾修课程成绩（多学期分行）
 * @deprecated 汇总表已改为「重修原课程」列；保留供其它入口或回退读取
 */
function linePreviousCourseGrades(line) {
  const raw = String(line?.previousCourseGradesText || '').trim()
  if (raw) return raw
  const hist = retakeHistoryFromCourse(
    { id: line?.courseId, code: line?.courseCode, name: line?.courseName },
    props.form.academicSession,
  )
  return String(hist.previousCourseGradesText || '').trim()
}

/**
 * 重修原课程展示：不及格原课「代码/名称」
 * @param {object} line retakeLines 行
 */
function lineRetakeOriginalCourse(line) {
  const code = String(line?.replacesCourseCode || '').trim()
  let name = String(line?.replacesCourseName || '').trim()
  // 同课重修未写 replaces 名称时回退本行课名
  if (!name && code && code === String(line?.courseCode || '').trim()) {
    name = String(line?.courseName || '').trim()
  }
  if (!code && !name) {
    const fallbackCode = String(line?.courseCode || '').trim()
    const fallbackName = String(line?.courseName || '').trim()
    if (!fallbackCode && !fallbackName) return '—'
    return fallbackName ? `${fallbackCode}/${fallbackName}` : fallbackCode
  }
  if (code && name) return `${code}/${name}`
  return code || name || '—'
}

/**
 * 本学期重修课展示：「代码/名称」
 * @param {object} line retakeLines 行
 * @returns {string}
 */
function lineRetakeCourseDisplay(line) {
  const code = String(line?.courseCode || '').trim()
  const name = String(line?.courseName || '').trim()
  if (!code && !name) return '—'
  if (code && name) return `${code}/${name}`
  return code || name
}

/**
 * 曾修课号（与 lineRetakeOriginalCourse 回退一致，用于同课判定）
 * @param {object} line retakeLines 行
 * @returns {string}
 */
function lineRetakeOriginalCourseCode(line) {
  const replaces = String(line?.replacesCourseCode || '').trim()
  if (replaces) return replaces
  return String(line?.courseCode || '').trim()
}

/**
 * @deprecated 已改为修读方式三值；保留供旧引用，等价于同课号判断文案
 * @param {object} line retakeLines 行
 * @returns {string}
 */
function lineRetakeSameCourseAsOriginal(line) {
  return lineRetakeStudyModeLabel(line)
}

/**
 * 重修汇总表「修读方式」：同课号重修 / 同课程组重修（无「正常」）
 * @param {object} line retakeLines 行
 * @returns {string}
 */
function lineRetakeStudyModeLabel(line) {
  const key = resolveRetakeStudyModeKey(line?.courseCode, lineRetakeOriginalCourseCode(line))
  return studyModeLabel(key, t)
}

function onCheckbox(key, event) {
  patch({ [key]: Boolean(event.target.checked) })
}

function dash(v) {
  return v && String(v).trim() ? v : '—'
}

function lineKey(line) {
  return addDropLineKey(line)
}

function lineTimeVenue(line) {
  return (
    displayClassTimeVenueFromFields(
      {
        time: line?.time,
        classTime: line?.classTime,
        venue: line?.venue,
        room: line?.venue,
        weekRange: line?.weekRange,
        meetings: line?.meetings,
      },
      timeLocale.value,
    ) || '—'
  )
}

function lineTimeVenueLines(line) {
  const text = lineTimeVenue(line)
  if (!text || text === '—') return []
  return String(text)
    .split(/\n/)
    .map((s) => s.trim())
    .filter(Boolean)
}

function lineTimeVenueTitle(line) {
  const lines = lineTimeVenueLines(line)
  return lines.length ? lines.join('\n') : ''
}

function removeLine(listKey, line) {
  // 拟退移除被加课/重修依赖时禁止操作
  if (listKey === 'dropLines' && dropLineRemoveBlocked(line)) return
  const key = lineKey(line)
  const nextList = (props.form[listKey] || []).filter((l) => lineKey(l) !== key)
  patch({ [listKey]: nextList })
}

/**
 * 拟退移除闸门：是否因加课/重修依赖而置灰
 * @param {object} line 拟退行
 */
function dropLineRemoveBlocked(line) {
  return dropLineRemoveInfo(line).blocked
}

/**
 * 拟退移除依赖信息（时段冲突 / 学分超限）
 * @param {object} line 拟退行
 */
function dropLineRemoveInfo(line) {
  return getDropLineRemoveBlockInfo(line, {
    dropLines: props.form.dropLines || [],
    addLines: props.form.addLines || [],
    retakeLines: props.form.retakeLines || [],
    currentCredits: props.termCurrentCredits,
    creditMax: props.termCreditMax,
    bypassCreditMax: props.bypassCreditMax,
    termCreditStripBaseline: props.termCreditStripBaseline,
    electiveCatchUpCredits: props.termCatchUpCredits,
  })
}

/**
 * 退课行「是否需要退费」文案（增量 dl）
 * @param {object} line 拟退课行
 */
function dropLineRefundNeedLabel(line) {
  return resolveDropRefundNeedText(
    {
      studentId: props.studentFields?.studentId,
      courseCode: line?.courseCode,
      academicSession: props.form?.academicSession || '',
    },
    t,
  )
}

/**
 * 拟退移除置灰时的 tooltip 文案
 * @param {object} line 拟退行
 */
function dropLineRemoveTooltip(line) {
  const { blocked, blockers } = dropLineRemoveInfo(line)
  if (!blocked || !blockers.length) return ''
  const parts = blockers.map((item) => {
    const kindLabel =
      item.kind === 'retake'
        ? t('courseRegistration.student.dropRemoveDependsRetake')
        : t('courseRegistration.student.dropRemoveDependsAdd')
    return `${kindLabel} ${item.courseCode}`
  })
  return t('courseRegistration.student.dropRemoveBlockedTip', {
    courses: parts.join('、'),
  })
}

function feeStreamLabel(stream) {
  if (!stream) return ''
  return t(`courseRegistration.student.feeStream.${stream}`)
}
</script>

<template>
  <!-- 增量 bt/bz：左右分栏 + 中间可拖拽滑块 -->
  <div
    ref="splitRootRef"
    class="adddrop-sections adddrop-sections--split"
    :class="{
      'is-split-dragging': isSplitDragging,
      'is-left-collapsed': leftPaneCollapsed,
    }"
  >
    <aside
      class="adddrop-sections__left"
      aria-label="credit and schedule preview"
      :class="{ 'is-collapsed': leftPaneCollapsed }"
      :style="leftPaneCollapsed ? undefined : { width: `${leftWidthPercent}%` }"
    >
      <div v-show="!leftPaneCollapsed" class="adddrop-sections__left-scroll">
        <div v-if="termCreditStrip" class="adddrop-form-credit-strip">
          <AddDropTermCreditStrip
            :strip="termCreditStrip"
            :term-catch-up-credits="situationCatchUpCredits || termCatchUpCredits"
            :application-type="form.action"
            :show-pending-estimate-tip="showPendingEstimateTip"
            :collapsible-situation-tip="true"
          />
        </div>
        <div class="adddrop-form-schedule">
          <slot name="schedule-preview" />
        </div>
        <div v-if="$slots['schedule-footer-hint']" class="adddrop-form-schedule-hint" role="note">
          <slot name="schedule-footer-hint" />
        </div>
      </div>
    </aside>

    <!--
      增量 bz/dq：分缝可拖拽；页签挂在分缝上。
      收起时分缝变窄轨放 ›，不叠右栏内容。
    -->
    <div
      class="adddrop-sections__splitter"
      :class="{ 'is-collapse-rail': leftPaneCollapsed }"
      role="separator"
      aria-orientation="vertical"
      :aria-valuenow="Math.round(leftWidthPercent)"
      :aria-valuemin="SPLIT_LEFT_MIN_PERCENT"
      :aria-valuemax="SPLIT_LEFT_MAX_PERCENT"
      :aria-label="
        leftPaneCollapsed
          ? t('courseRegistration.student.splitPaneExpand')
          : t('courseRegistration.student.splitPaneDragLabel')
      "
      :title="
        leftPaneCollapsed
          ? t('courseRegistration.student.splitPaneExpand')
          : t('courseRegistration.student.splitPaneDragHint')
      "
      :tabindex="leftPaneCollapsed ? -1 : 0"
      @pointerdown="onSplitterPointerDown"
      @dblclick="resetSplitRatio"
      @keydown="onSplitterKeydown"
    >
      <button
        type="button"
        class="split-pane-toggle"
        :class="{ 'is-collapsed': leftPaneCollapsed }"
        :aria-expanded="leftPaneCollapsed ? 'false' : 'true'"
        :aria-label="
          leftPaneCollapsed
            ? t('courseRegistration.student.splitPaneExpand')
            : t('courseRegistration.student.splitPaneCollapse')
        "
        :title="
          leftPaneCollapsed
            ? t('courseRegistration.student.splitPaneExpand')
            : t('courseRegistration.student.splitPaneCollapse')
        "
        @click.stop="toggleLeftPaneCollapsed"
        @pointerdown.stop
      >
        <span class="split-pane-toggle-rail" aria-hidden="true"></span>
        <span class="split-pane-toggle-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <polyline v-if="leftPaneCollapsed" points="9 18 15 12 9 6" />
            <polyline v-else points="15 18 9 12 15 6" />
          </svg>
        </span>
      </button>
    </div>

    <div class="adddrop-sections__right">
      <div class="adddrop-sections__right-pin">
        <CourseRegistrationCallout variant="rule">
          <!-- 增量 bs：默认收起；标题+条数常显，条文可展开 -->
          <button
            type="button"
            class="notes-toggle"
            :aria-expanded="formNotesExpanded ? 'true' : 'false'"
            @click="toggleFormNotesExpanded"
          >
            <span class="notes-toggle__main">
              <span class="notes-title">{{ t(notesTitleKey) }}</span>
              <span class="notes-collapsed-hint">
                {{
                  t('courseRegistration.student.formNotesCollapsedHint', { count: noteKeys.length })
                }}
              </span>
            </span>
            <span class="notes-toggle__action">
              {{
                formNotesExpanded
                  ? t('courseRegistration.student.formNotesCollapse')
                  : t('courseRegistration.student.formNotesExpand')
              }}
              <span
                class="notes-chevron"
                :class="{ 'is-expanded': formNotesExpanded }"
                aria-hidden="true"
                >▾</span
              >
            </span>
          </button>
          <ol v-show="formNotesExpanded" class="notes-list">
            <li v-for="key in noteKeys" :key="key">{{ t(key) }}</li>
          </ol>
        </CourseRegistrationCallout>
      </div>

      <!-- 增量 cd：二次申请拦截标语钉在说明与「申请信息」之间，大红加粗 -->
      <p
        v-if="primaryTypePendingBlocked || secondApplicationBlockTip"
        class="adddrop-second-app-tip"
        role="alert"
      >
        <span class="adddrop-second-app-bang" aria-hidden="true">!</span>
        <span class="adddrop-second-app-tip__text">{{
          secondApplicationBlockTip ||
          t('courseRegistration.student.secondApplicationBlocked')
        }}</span>
      </p>

      <div
        class="adddrop-sections__scroll"
        :class="{ 'adddrop-sections__scroll--ops-disabled': formOpsDisabled }"
      >
    <div class="section-bar">{{ t('courseRegistration.student.sectionCommon') }}</div>
    <!-- 学年学期 + 三是否：宽屏四字段一行 -->
    <div class="form-grid form-grid--intent-row">
      <div class="form-field">
        <label>
          {{ t('courseRegistration.batch.academicSession') }}
          <span class="required">*</span>
        </label>
        <input
          type="text"
          class="form-control"
          readonly
          disabled
          :value="form.academicSession || '—'"
        />
      </div>
      <!-- 增量 bx：展示顺序 加课 → 重修 → 退课 -->
      <div class="form-field">
        <label>
          {{ t('courseRegistration.student.needAddLabel') }}
          <span class="required">*</span>
        </label>
        <div class="radio-row">
          <label class="radio-option">
            <input
              type="radio"
              name="needAdd"
              value="yes"
              :checked="form.needAdd === 'yes'"
              :disabled="actionLocked || formOpsDisabled"
              @change="onField('needAdd', 'yes')"
            />
            {{ t('common.yes') }}
          </label>
          <label class="radio-option">
            <input
              type="radio"
              name="needAdd"
              value="no"
              :checked="form.needAdd !== 'yes'"
              :disabled="actionLocked || formOpsDisabled"
              @change="onField('needAdd', 'no')"
            />
            {{ t('common.no') }}
          </label>
        </div>
      </div>
      <div class="form-field">
        <label>
          {{ t('courseRegistration.student.needRetakeLabel') }}
          <span class="required">*</span>
        </label>
        <div class="radio-row">
          <label class="radio-option">
            <input
              type="radio"
              name="needRetake"
              value="yes"
              :checked="form.needRetake === 'yes'"
              :disabled="actionLocked || formOpsDisabled"
              @change="onField('needRetake', 'yes')"
            />
            {{ t('common.yes') }}
          </label>
          <label class="radio-option">
            <input
              type="radio"
              name="needRetake"
              value="no"
              :checked="form.needRetake !== 'yes'"
              :disabled="actionLocked || formOpsDisabled"
              @change="onField('needRetake', 'no')"
            />
            {{ t('common.no') }}
          </label>
        </div>
      </div>
      <div class="form-field">
        <label>
          {{ t('courseRegistration.student.needDropLabel') }}
          <span class="required">*</span>
        </label>
        <div class="radio-row">
          <label class="radio-option">
            <input
              type="radio"
              name="needDrop"
              value="yes"
              :checked="form.needDrop === 'yes'"
              :disabled="actionLocked || formOpsDisabled || !canLinkDrop"
              @change="onField('needDrop', 'yes')"
            />
            {{ t('common.yes') }}
          </label>
          <label class="radio-option">
            <input
              type="radio"
              name="needDrop"
              value="no"
              :checked="form.needDrop !== 'yes'"
              :disabled="actionLocked || formOpsDisabled"
              @change="onField('needDrop', 'no')"
            />
            {{ t('common.no') }}
          </label>
        </div>
        <p v-if="!canLinkDrop" class="field-hint">
          {{ t('courseRegistration.student.needDropNotAllowed') }}
        </p>
      </div>
    </div>

    <div class="section-bar">{{ sectionBars.student }}</div>
    <div class="form-grid">
      <div class="form-field">
        <label>{{ t('courseRegistration.student.fieldStudentId') }}</label>
        <input type="text" class="form-control" readonly :value="studentFields.studentId" />
      </div>
      <div class="form-field">
        <label>{{ t('courseRegistration.student.fieldStudentName') }}</label>
        <input type="text" class="form-control" readonly :value="studentFields.studentName" />
      </div>
      <div class="form-field">
        <label>{{ t('courseRegistration.student.fieldProgramme') }}</label>
        <input type="text" class="form-control" readonly :value="studentFields.programme" />
      </div>
      <div class="form-field">
        <label>
          {{ t('courseRegistration.student.contactPhone') }}
          <span class="required">*</span>
        </label>
        <input
          type="text"
          class="form-control"
          :value="form.contactPhone"
          :placeholder="t('courseRegistration.student.contactPhonePlaceholder')"
          @input="onField('contactPhone', $event)"
        />
      </div>
    </div>

    <!-- Section III Drop（AddDrop / RetakeDrop 时先退课） -->
    <template v-if="sections.showIII">
      <div class="section-bar">{{ sectionBars.drop }}</div>
      <div class="form-grid">
        <div class="form-field span-2">
          <label>
            {{ t('courseRegistration.student.dropCourse') }}
            <span class="required">*</span>
          </label>
          <div class="lines-toolbar">
            <button
              type="button"
              class="btn btn-primary"
              :disabled="formOpsDisabled"
              @click="emit('pick-course', usesDropSlot ? 'drop' : 'primary')"
            >
              {{ t('courseRegistration.student.pickCourse') }}
            </button>
            <span
              class="drop-toolbar-summary"
              :class="{ 'drop-toolbar-summary--emphasis': hasDropLines }"
            >
              {{ dropToolbarSummaryText }}
            </span>
          </div>
          <div class="lines-table-wrap">
            <table class="lines-table">
              <thead>
                <tr>
                  <th class="col-index">{{ t('common.serialNo') }}</th>
                  <th class="col-code">{{ t('courseRegistration.courses.code') }}</th>
                  <th class="col-name">{{ t('courseRegistration.courses.name') }}</th>
                  <th class="col-group">{{ t('courseRegistration.student.fieldGroupNo') }}</th>
                  <th class="col-type">{{ t('courseRegistration.courses.type') }}</th>
                  <th class="col-credits">{{ t('courseRegistration.courses.credits') }}</th>
                  <th class="col-time">{{ t('courseRegistration.student.fieldClassTimeVenue') }}</th>
                  <!-- 增量 dl：是否需要退费（操作列之前） -->
                  <th class="col-refund-need">{{ t('courseRegistration.student.fieldDropRefundNeed') }}</th>
                  <th class="col-op">{{ t('common.actions') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(line, di) in form.dropLines || []" :key="lineKey(line)">
                  <td class="col-index">{{ di + 1 }}</td>
                  <td class="col-code" :title="line.courseCode">{{ line.courseCode }}</td>
                  <td class="col-name" :title="line.courseName">{{ line.courseName }}</td>
                  <td
                    class="col-group"
                    :title="formatCourseSectionName(line.sectionCode || line.sectionName, t)"
                  >
                    {{ formatCourseSectionName(line.sectionCode || line.sectionName, t) }}
                  </td>
                  <td class="col-type" :title="lineTypeLabel(line)">{{ lineTypeLabel(line) }}</td>
                  <td class="col-credits">{{ line.credits }}</td>
                  <td class="cr-time-venue col-time" :title="lineTimeVenueTitle(line)">
                    <template v-if="lineTimeVenueLines(line).length">
                      <div
                        v-for="(tv, li) in lineTimeVenueLines(line)"
                        :key="li"
                        class="cr-time-venue-line"
                        :title="tv"
                      >
                        {{ tv }}
                      </div>
                    </template>
                    <template v-else>—</template>
                  </td>
                  <td class="col-refund-need">
                    {{ dropLineRefundNeedLabel(line) }}
                  </td>
                  <td class="col-op op-cell">
                    <!-- 增量 x：加课/重修依赖本拟退时置灰 + tooltip -->
                    <button
                      type="button"
                      class="link-btn"
                      :class="{ 'is-disabled': dropLineRemoveBlocked(line) }"
                      :disabled="dropLineRemoveBlocked(line) || formOpsDisabled"
                      :title="dropLineRemoveTooltip(line) || undefined"
                      @click="removeLine('dropLines', line)"
                    >
                      {{ t('common.remove') }}
                    </button>
                  </td>
                </tr>
                <tr v-if="!(form.dropLines || []).length">
                  <td colspan="9" class="empty-cell">{{ t('courseRegistration.student.selectCourse') }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
        <div v-if="hasDropLines" class="form-field span-2 fields-row-4">
          <div class="form-field">
            <label>{{ t('courseRegistration.student.fieldDropTotalCredits') }}</label>
            <input type="text" class="form-control" readonly :value="dropCreditBreakdown.total" />
          </div>
          <div class="form-field">
            <label>{{ t('courseRegistration.student.fieldDropMandatoryCredits') }}</label>
            <input
              type="text"
              class="form-control"
              readonly
              :value="dropCreditBreakdown.mandatory"
            />
          </div>
          <div class="form-field">
            <label>{{ t('courseRegistration.student.fieldDropMeCredits') }}</label>
            <input type="text" class="form-control" readonly :value="dropCreditBreakdown.me" />
          </div>
          <div class="form-field">
            <label>{{ t('courseRegistration.student.fieldDropGeCredits') }}</label>
            <input type="text" class="form-control" readonly :value="dropCreditBreakdown.ge" />
          </div>
        </div>
        <div class="form-field span-2">
          <label>
            {{ t('courseRegistration.student.dropReason') }}
            <span class="optional">（{{ t('courseRegistration.student.dropReasonOptional') }}）</span>
          </label>
          <textarea
            class="form-control"
            rows="3"
            :value="form.dropReason"
            :placeholder="t('courseRegistration.student.dropReasonPlaceholder')"
            :disabled="formOpsDisabled"
            @input="onField('dropReason', $event)"
          />
        </div>
      </div>
    </template>

    <!-- Section II Add -->
    <template v-if="sections.showII">
      <div class="section-bar">{{ sectionBars.add }}</div>
      <div class="form-grid">
        <div class="form-field span-2">
          <label>
            {{ t('courseRegistration.student.addCourse') }}
            <span class="required">*</span>
          </label>
          <div class="lines-toolbar">
            <button
              type="button"
              class="btn btn-primary"
              :disabled="formOpsDisabled"
              @click="emit('pick-course', isAddDropLinked ? 'add' : 'primary')"
            >
              {{ t('courseRegistration.student.pickCourse') }}
            </button>
          </div>
          <div class="lines-table-wrap">
            <table class="lines-table">
              <thead>
                <tr>
                  <th class="col-index">{{ t('common.serialNo') }}</th>
                  <th class="col-code">{{ t('courseRegistration.courses.code') }}</th>
                  <th class="col-name">{{ t('courseRegistration.courses.name') }}</th>
                  <th class="col-group">{{ t('courseRegistration.student.fieldGroupNo') }}</th>
                  <th class="col-type">{{ t('courseRegistration.courses.type') }}</th>
                  <th class="col-credits">{{ t('courseRegistration.courses.credits') }}</th>
                  <th class="col-time">{{ t('courseRegistration.student.fieldClassTimeVenue') }}</th>
                  <th class="col-op">{{ t('common.actions') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(line, ai) in form.addLines || []" :key="lineKey(line)">
                  <td class="col-index">{{ ai + 1 }}</td>
                  <td class="col-code" :title="line.courseCode">{{ line.courseCode }}</td>
                  <td class="col-name" :title="line.courseName">{{ line.courseName }}</td>
                  <td
                    class="col-group"
                    :title="formatCourseSectionName(line.sectionCode || line.sectionName, t)"
                  >
                    {{ formatCourseSectionName(line.sectionCode || line.sectionName, t) }}
                  </td>
                  <td class="col-type" :title="lineTypeLabel(line)">{{ lineTypeLabel(line) }}</td>
                  <td class="col-credits">{{ line.credits }}</td>
                  <td class="cr-time-venue col-time" :title="lineTimeVenueTitle(line)">
                    <template v-if="lineTimeVenueLines(line).length">
                      <div
                        v-for="(tv, li) in lineTimeVenueLines(line)"
                        :key="li"
                        class="cr-time-venue-line"
                        :title="tv"
                      >
                        {{ tv }}
                      </div>
                    </template>
                    <template v-else>—</template>
                  </td>
                  <td class="col-op op-cell">
                    <button type="button" class="link-btn" @click="removeLine('addLines', line)">
                      {{ t('common.remove') }}
                    </button>
                  </td>
                </tr>
                <tr v-if="!(form.addLines || []).length">
                  <td colspan="8" class="empty-cell">{{ t('courseRegistration.student.selectCourse') }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
        <!-- 增量 ca：普通生仅总学分；学期超出/毕业计费按条件显 -->
        <div
          class="form-field span-2 fields-row-4"
          :class="`fields-row-cols-${addCreditsFieldCount}`"
        >
          <div class="form-field">
            <label>{{ t('courseRegistration.student.fieldAddTotalCredits') }}</label>
            <input
              type="text"
              class="form-control"
              readonly
              :value="dash(addCourseCredits)"
            />
          </div>
          <div v-if="showAddTermExcessField" class="form-field">
            <label class="label-with-tip">
              <span>{{ t('courseRegistration.student.fieldTermExcessCredits') }}</span>
              <span
                class="tip-icon"
                :title="t('courseRegistration.student.fieldTermExcessCreditsTip')"
                :aria-label="t('courseRegistration.student.fieldTermExcessCreditsTip')"
                tabindex="0"
              >?</span>
            </label>
            <input
              type="text"
              class="form-control"
              readonly
              :value="dash(sectionTermExcessCredits)"
            />
          </div>
          <div v-if="showAddGradFeeFields" class="form-field">
            <label class="label-with-tip">
              <span>{{ t('courseRegistration.student.fieldGradExcessCredits') }}</span>
              <span
                class="tip-icon"
                :title="t('courseRegistration.student.fieldGradExcessCreditsTip')"
                :aria-label="t('courseRegistration.student.fieldGradExcessCreditsTip')"
                tabindex="0"
              >?</span>
            </label>
            <input
              type="text"
              class="form-control"
              readonly
              :value="dash(sectionGradExcessCredits)"
            />
          </div>
          <div v-if="showAddGradFeeFields" class="form-field">
            <label class="label-with-tip">
              <span>{{ t('courseRegistration.student.feeEstimateAddShort') }}</span>
              <span
                class="tip-icon"
                :title="feeRateTipText"
                :aria-label="feeRateTipText"
                tabindex="0"
              >?</span>
            </label>
            <input
              type="text"
              class="form-control"
              readonly
              :value="dash(sectionAddFeeAmount)"
            />
          </div>
        </div>
        <div class="form-field span-2">
          <label>{{ t('courseRegistration.student.addNotesLabel') }}</label>
          <textarea
            class="form-control"
            rows="2"
            :value="form.addNotes"
            :placeholder="t('courseRegistration.student.addNotesPlaceholder')"
            :disabled="formOpsDisabled"
            @input="onField('addNotes', $event)"
          />
        </div>
      </div>
    </template>

    <!-- Section IV Retake：首行为重修类型 -->
    <template v-if="sections.showIV">
      <div class="section-bar">{{ sectionBars.retake }}</div>
      <div class="form-grid">
        <div class="form-field span-2">
          <label>
            {{ t('courseRegistration.student.retakeTypeLabel') }}
            <span class="required">*</span>
          </label>
          <select
            class="form-control"
            :value="form.retakeType"
            :disabled="formOpsDisabled"
            @change="onField('retakeType', $event)"
          >
            <option v-for="opt in RETAKE_TYPE_OPTIONS" :key="opt.value" :value="opt.value">
              {{ t(opt.labelKey) }}
            </option>
          </select>
        </div>
        <!-- 原课程区：Tab 仅切换本块列表 -->
        <div class="form-field span-2 retake-original-block">
          <label>
            {{ t(retakeOriginalListTitleKey) }}
            <span class="required">*</span>
          </label>
          <p v-if="!canPickRetakeCourse" class="field-hint">
            {{ t('courseRegistration.student.retakeTypeRequired') }}
          </p>
          <template v-else>
            <div class="retake-original-type-tabs" role="tablist">
              <button
                v-for="tab in retakeOriginalCourseTypeTabs"
                :key="tab.key"
                type="button"
                role="tab"
                class="retake-original-type-tab"
                :class="{ active: retakeOriginalCourseTypeTab === tab.key }"
                :aria-selected="retakeOriginalCourseTypeTab === tab.key"
                :disabled="formOpsDisabled"
                @click="selectRetakeOriginalCourseTypeTab(tab.key)"
              >
                <span class="retake-original-type-tab__label">{{ tab.label }}</span>
                <!-- 增量 cb：选修 Tab 第三轮说明（仅 tip，demo 不禁操作） -->
                <span
                  v-if="tab.key === 'ge' || tab.key === 'me'"
                  class="tip-icon"
                  :title="t('courseRegistration.student.pickerElectiveTabRound3Tip')"
                  :aria-label="t('courseRegistration.student.pickerElectiveTabRound3Tip')"
                  tabindex="0"
                  @click.stop
                >?</span>
              </button>
            </div>
            <div class="lines-table-wrap retake-original-table-wrap">
              <table class="lines-table retake-original-table">
                <thead>
                  <tr>
                    <th class="col-code">{{ t('courseRegistration.courses.code') }}</th>
                    <th class="col-name">{{ t('courseRegistration.courses.name') }}</th>
                    <th class="col-session-grade">
                      {{ t('courseRegistration.student.retakeOriginalSessionGrade') }}
                    </th>
                    <th class="col-credits">{{ t('courseRegistration.courses.credits') }}</th>
                    <th class="col-type">{{ t('courseRegistration.courses.type') }}</th>
                    <th class="col-op col-op--retake-original">{{ t('common.actions') }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="(row, ri) in retakeOriginalRows"
                    :key="row.retakeCourseId || row.courseCode || ri"
                  >
                    <td class="col-code">{{ row.courseCode || '—' }}</td>
                    <td class="col-name" :title="row.courseName || row.courseCode || ''">
                      {{ row.courseName || row.courseCode || '—' }}
                    </td>
                    <td class="col-session-grade">
                      <template v-if="row.sessionGradeText">
                        <div
                          v-for="(gl, gi) in String(row.sessionGradeText).split('\n')"
                          :key="gi"
                          class="session-grade-line"
                        >
                          {{ gl }}
                        </div>
                      </template>
                      <template v-else>—</template>
                    </td>
                    <td class="col-credits">
                      {{ row.credits != null && row.credits !== '' ? row.credits : '—' }}
                    </td>
                    <td class="col-type" :title="originalCourseTypeLabel(row)">
                      {{ originalCourseTypeLabel(row) }}
                    </td>
                    <td class="col-op col-op--retake-original op-cell">
                      <button
                        type="button"
                        class="link-btn"
                        :disabled="formOpsDisabled"
                        @click="pickRetakeForOriginal(row)"
                      >
                        {{ t('courseRegistration.student.pickRetakeCourseForOriginal') }}
                      </button>
                    </td>
                  </tr>
                  <tr v-if="!retakeOriginalRows.length">
                    <td colspan="6" class="empty-cell">
                      {{ t('courseRegistration.student.retakeOriginalEmpty') }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </template>
          <!-- 增量 cc：已去掉 retakeOriginalListHint 操作提示句（键保留弃用） -->
        </div>
        <!-- 公共区：本学期重修表 / 学分费用 / 费用明细，不随 Tab 切换 -->
        <div class="form-field span-2 retake-common-block">
          <label>
            {{ t('courseRegistration.student.retakeCourse') }}
            <span class="required">*</span>
          </label>
          <div class="lines-table-wrap">
            <table class="lines-table">
              <thead>
                <tr>
                  <th class="col-index">{{ t('common.serialNo') }}</th>
                  <th class="col-retake-course">{{ t('courseRegistration.student.retakeCourseColumn') }}</th>
                  <th class="col-group">{{ t('courseRegistration.student.fieldGroupNo') }}</th>
                  <th class="col-credits">{{ t('courseRegistration.courses.credits') }}</th>
                  <th class="col-time">{{ t('courseRegistration.student.fieldClassTimeVenue') }}</th>
                  <th class="col-type">{{ t('courseRegistration.courses.type') }}</th>
                  <th class="col-retake-original">{{ t('courseRegistration.student.retakeOriginalCourse') }}</th>
                  <th class="col-retake-same">{{ t('courseRegistration.student.retakeStudyMode') }}</th>
                  <th class="col-op">{{ t('common.actions') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(line, rti) in form.retakeLines || []" :key="lineKey(line)">
                  <td class="col-index">{{ rti + 1 }}</td>
                  <td class="col-retake-course" :title="lineRetakeCourseDisplay(line)">
                    {{ lineRetakeCourseDisplay(line) }}
                  </td>
                  <td
                    class="col-group"
                    :title="formatCourseSectionName(line.sectionCode || line.sectionName, t)"
                  >
                    {{ formatCourseSectionName(line.sectionCode || line.sectionName, t) }}
                  </td>
                  <td class="col-credits">{{ line.credits }}</td>
                  <td class="cr-time-venue col-time" :title="lineTimeVenueTitle(line)">
                    <template v-if="lineTimeVenueLines(line).length">
                      <div
                        v-for="(tv, li) in lineTimeVenueLines(line)"
                        :key="li"
                        class="cr-time-venue-line"
                        :title="tv"
                      >
                        {{ tv }}
                      </div>
                    </template>
                    <template v-else>—</template>
                  </td>
                  <td class="col-type" :title="lineTypeLabel(line)">{{ lineTypeLabel(line) }}</td>
                  <td class="col-retake-original" :title="lineRetakeOriginalCourse(line)">
                    {{ lineRetakeOriginalCourse(line) }}
                  </td>
                  <td class="col-retake-same" :title="lineRetakeStudyModeLabel(line)">
                    {{ lineRetakeStudyModeLabel(line) }}
                  </td>
                  <td class="col-op op-cell">
                    <button type="button" class="link-btn" @click="removeLine('retakeLines', line)">
                      {{ t('common.remove') }}
                    </button>
                  </td>
                </tr>
                <tr v-if="!(form.retakeLines || []).length">
                  <td colspan="9" class="empty-cell">
                    {{ t('courseRegistration.student.retakeCoursePlaceholder') }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <!-- retakeCourseHint 已弃用：不再展示汇总灰字 -->
          <div class="fields-row-2 retake-common-summary">
            <div class="form-field">
              <label>{{ t('courseRegistration.student.fieldRetakeTotalCreditsBillable') }}</label>
              <input
                type="text"
                class="form-control"
                readonly
                :value="dash(retakeCourseCredits)"
              />
            </div>
            <div class="form-field">
              <label class="label-with-tip">
                <span>{{ t('courseRegistration.student.feeEstimateRetakeShort') }}</span>
                <span
                  class="tip-icon"
                  :title="feeRateTipText"
                  :aria-label="feeRateTipText"
                  tabindex="0"
                >?</span>
              </label>
              <input
                type="text"
                class="form-control"
                readonly
                :value="dash(sectionRetakeFeeAmount)"
              />
            </div>
          </div>
          <!-- 费用预估在上，重修补充说明在下 -->
          <div v-if="showUnifiedFeeBox" class="fee-box retake-common-fee-box">
            <div class="fee-title">{{ t('courseRegistration.student.feeEstimateTitle') }}</div>
            <ul class="fee-list">
              <li class="fee-list-block">
                <div class="fee-list-label">
                  {{ t('courseRegistration.student.feeBoxAddFee') }}:
                  <template v-if="!feeBoxAddDetailLines.length">
                    {{ formatAmountRmb(feeBoxAddAmount) }}
                  </template>
                </div>
                <ul v-if="feeBoxAddDetailLines.length" class="fee-process-list">
                  <li v-for="(text, idx) in feeBoxAddDetailLines" :key="`add-fee-${idx}`">
                    {{ text }}
                  </li>
                </ul>
              </li>
              <li class="fee-list-block">
                <div class="fee-list-label">
                  {{ t('courseRegistration.student.feeBoxRetakeFee') }}:
                  <template v-if="!feeBoxRetakeDetailLines.length">
                    {{ formatAmountRmb(feeBoxRetakeAmount) }}
                  </template>
                </div>
                <ul v-if="feeBoxRetakeDetailLines.length" class="fee-process-list">
                  <li v-for="(text, idx) in feeBoxRetakeDetailLines" :key="`retake-fee-${idx}`">
                    {{ text }}
                  </li>
                </ul>
              </li>
              <li class="fee-list-sst fee-list-block">
                <div class="fee-list-label fee-list-sst-row">
                  <span>{{ t('courseRegistration.student.feeBoxSstFee') }}:</span>
                  <span v-if="!feeBoxSstProcessText">{{ formatAmountRmb(feeBoxSstAmount) }}</span>
                  <span
                    class="tip-icon"
                    :title="sstTipText"
                    :aria-label="sstTipText"
                    tabindex="0"
                  >?</span>
                </div>
                <ul v-if="feeBoxSstProcessText" class="fee-process-list">
                  <li>{{ feeBoxSstProcessText }}</li>
                </ul>
              </li>
            </ul>
            <p class="fee-total">
              {{ t('courseRegistration.student.feeEstimateTotal') }}:
              <strong>{{ formatAmountRmb(feeBoxPayableTotal) }}</strong>
            </p>
          </div>
          <div class="form-field span-2 retake-notes-field">
            <label>{{ t('courseRegistration.student.retakeNotesLabel') }}</label>
            <textarea
              class="form-control"
              rows="2"
              :value="form.retakeNotes"
              :placeholder="t('courseRegistration.student.retakeNotesPlaceholder')"
              :disabled="formOpsDisabled"
              @input="onField('retakeNotes', $event)"
            />
          </div>
        </div>
      </div>
    </template>

    <!-- 无重修区时：费用框仍在声明前（纯加课等） -->
    <div v-if="showUnifiedFeeBox && !sections.showIV" class="fee-box">
      <div class="fee-title">{{ t('courseRegistration.student.feeEstimateTitle') }}</div>
      <ul class="fee-list">
        <li class="fee-list-block">
          <div class="fee-list-label">
            {{ t('courseRegistration.student.feeBoxAddFee') }}:
            <template v-if="!feeBoxAddDetailLines.length">
              {{ formatAmountRmb(feeBoxAddAmount) }}
            </template>
          </div>
          <ul v-if="feeBoxAddDetailLines.length" class="fee-process-list">
            <li v-for="(text, idx) in feeBoxAddDetailLines" :key="`add-fee-only-${idx}`">
              {{ text }}
            </li>
          </ul>
        </li>
        <li class="fee-list-block">
          <div class="fee-list-label">
            {{ t('courseRegistration.student.feeBoxRetakeFee') }}:
            <template v-if="!feeBoxRetakeDetailLines.length">
              {{ formatAmountRmb(feeBoxRetakeAmount) }}
            </template>
          </div>
          <ul v-if="feeBoxRetakeDetailLines.length" class="fee-process-list">
            <li v-for="(text, idx) in feeBoxRetakeDetailLines" :key="`retake-fee-only-${idx}`">
              {{ text }}
            </li>
          </ul>
        </li>
        <li class="fee-list-sst fee-list-block">
          <div class="fee-list-label fee-list-sst-row">
            <span>{{ t('courseRegistration.student.feeBoxSstFee') }}:</span>
            <span v-if="!feeBoxSstProcessText">{{ formatAmountRmb(feeBoxSstAmount) }}</span>
            <span
              class="tip-icon"
              :title="sstTipText"
              :aria-label="sstTipText"
              tabindex="0"
            >?</span>
          </div>
          <ul v-if="feeBoxSstProcessText" class="fee-process-list">
            <li>{{ feeBoxSstProcessText }}</li>
          </ul>
        </li>
      </ul>
      <p class="fee-total">
        {{ t('courseRegistration.student.feeEstimateTotal') }}:
        <strong>{{ formatAmountRmb(feeBoxPayableTotal) }}</strong>
      </p>
    </div>

    <!-- 增量 be：整单附件材料（声明前；不挂退课区） -->
    <div class="section-bar">{{ sectionBars.attachments }}</div>
    <div class="form-grid">
      <div class="form-field span-2">
        <label>
          {{ t('courseRegistration.student.dropAttachment') }}
          <span class="optional">（{{ t('courseRegistration.student.dropAttachmentOptional') }}）</span>
        </label>
        <div class="attach-row">
          <label
            class="btn attach-btn attach-btn--soft"
            :class="{ 'is-disabled': formAttachments.length >= MAX_DROP_ATTACHMENTS }"
          >
            {{ t('courseRegistration.student.chooseFile') }}
            <input
              type="file"
              class="attach-input"
              multiple
              :disabled="formAttachments.length >= MAX_DROP_ATTACHMENTS"
              accept=".pdf,.jpg,.jpeg,.png,.docx,application/pdf,image/*"
              @change="onAttachInputChange"
            />
          </label>
          <span v-if="!formAttachments.length" class="attach-name">
            {{ t('courseRegistration.student.noFileChosen') }}
          </span>
          <button
            v-if="formAttachments.length"
            type="button"
            class="link-btn"
            @click="emit('clear-attachments')"
          >
            {{ t('courseRegistration.student.clearFile') }}
          </button>
        </div>
        <ul v-if="formAttachments.length" class="attach-list">
          <li v-for="(file, idx) in formAttachments" :key="`${file.name}-${idx}`" class="attach-list-item">
            <AttachmentPreviewTrigger
              :file-name="file.name"
              :file-meta="{ fileName: file.name, size: file.size || 0 }"
              :download-label="file.name"
            />
            <span v-if="formatAttachSize(file.size)" class="attach-size">
              {{ formatAttachSize(file.size) }}
            </span>
            <button
              type="button"
              class="link-btn attach-remove"
              :aria-label="t('common.delete')"
              @click="emit('remove-attachment', idx)"
            >
              {{ t('common.delete') }}
            </button>
          </li>
        </ul>
        <p class="field-hint">
          {{ t('courseRegistration.student.dropAttachmentHint') }}
          {{ t('courseRegistration.student.dropAttachmentMaxCount', { n: MAX_DROP_ATTACHMENTS }) }}
        </p>
      </div>
    </div>

    <div class="section-bar">{{ sectionBars.declaration }}</div>
    <div class="declaration-box">
      <p class="declaration-extra">{{ t(declarationExtraKey) }}</p>
      <p class="declaration-text">{{ t('courseRegistration.student.declarationText') }}</p>
      <label class="checkbox-row">
        <input
          type="checkbox"
          :checked="form.declarationAgreed"
          @change="onCheckbox('declarationAgreed', $event)"
        />
        <span>
          {{ t('courseRegistration.student.declarationAgree') }}
          <span class="required">*</span>
        </span>
      </label>
    </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.adddrop-sections {
  display: flex;
  flex-direction: column;
  gap: 0;
  flex: 1 1 auto;
  min-height: 0;
  height: 100%;
}

/* 增量 bt：左右分栏 */
.adddrop-sections--split {
  flex-direction: row;
  align-items: stretch;
  gap: 14px;
}

.adddrop-sections__left {
  /* 增量 bz/co：宽度由拖拽百分比控制；默认约 56% */
  flex: 0 0 auto;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding-right: 4px;
  box-sizing: border-box;
  transition: width 0.22s ease;
}

/* 增量 dq：收起后左栏占位为 0，页签改由分缝窄轨承载 */
.adddrop-sections__left.is-collapsed {
  width: 0 !important;
  min-width: 0;
  padding-right: 0;
  overflow: hidden;
  flex: 0 0 0;
  pointer-events: none;
}

/* 增量 bz/dq：左右拖拽分栏滑块；页签居中挂在分缝上 */
.adddrop-sections__splitter {
  flex: 0 0 8px;
  width: 8px;
  margin: 0 2px;
  align-self: stretch;
  position: relative;
  cursor: col-resize;
  touch-action: none;
  background: transparent;
  border: none;
  padding: 0;
  outline: none;
  z-index: 4;
}

/* 增量 dq：收起后分缝变窄轨，专放 ›，不压右栏 */
.adddrop-sections__splitter.is-collapse-rail {
  flex: 0 0 16px;
  width: 16px;
  margin: 0;
  cursor: default;
}

/**
 * 增量 dp/dq：半圆收起/展开页签挂在分缝中央（对齐 CollapsibleTreePanel）
 */
.split-pane-toggle {
  --toggle-w: 14px;
  --toggle-h: 36px;
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  z-index: 5;
  width: var(--toggle-w);
  height: var(--toggle-h);
  padding: 0;
  border: none;
  background: transparent;
  cursor: pointer;
}

.split-pane-toggle-rail {
  position: absolute;
  inset: 0;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  background: linear-gradient(180deg, #ffffff 0%, #f8fafc 100%);
  box-shadow: 0 1px 4px rgba(15, 23, 42, 0.08);
  transition:
    border-color 0.18s ease,
    box-shadow 0.18s ease,
    background 0.18s ease;
}

.split-pane-toggle-icon {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  color: #64748b;
  transition: color 0.18s ease, transform 0.18s ease;
}

.split-pane-toggle-icon svg {
  width: 9px;
  height: 9px;
}

.split-pane-toggle:hover .split-pane-toggle-rail {
  border-color: #93c5fd;
  background: linear-gradient(180deg, #ffffff 0%, #eff6ff 100%);
  box-shadow: 0 1px 6px rgba(37, 99, 235, 0.14);
}

.split-pane-toggle:hover .split-pane-toggle-icon {
  color: #2563eb;
}

.split-pane-toggle:active .split-pane-toggle-icon {
  transform: scale(0.92);
}

.split-pane-toggle:focus-visible {
  outline: none;
}

.split-pane-toggle:focus-visible .split-pane-toggle-rail {
  border-color: #2563eb;
  box-shadow: 0 0 0 2px rgba(37, 99, 235, 0.2);
}

.adddrop-sections__splitter::before {
  content: '';
  position: absolute;
  left: 50%;
  top: 0;
  bottom: 0;
  width: 1px;
  transform: translateX(-50%);
  background: #e5e7eb;
  transition: background 0.12s ease, width 0.12s ease;
}

.adddrop-sections__splitter.is-collapse-rail::before {
  display: none;
}

.adddrop-sections__splitter:hover::before,
.adddrop-sections__splitter:focus-visible::before,
.adddrop-sections--split.is-split-dragging .adddrop-sections__splitter::before {
  width: 2px;
  background: #60a5fa;
}

.adddrop-sections--split.is-split-dragging {
  cursor: col-resize;
  user-select: none;
}

.adddrop-sections--split.is-split-dragging * {
  user-select: none;
}

.adddrop-sections__left-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-bottom: 4px;
}

.adddrop-sections__right {
  /* 增量 bz：右栏占剩余宽度 */
  flex: 1 1 0;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding-left: 4px;
}

.adddrop-sections__right-pin {
  flex: 0 0 auto;
  background: #fff;
  z-index: 2;
  padding-bottom: 4px;
}

/**
 * 增量 bv：课表区最小高度 ≈ compact 行高下限 28px×14 小时 + 图例/日头余量，
 * tip 展开挤占时优先左栏整体竖滚，默认收起时尽量一屏看全 08–22
 */
.adddrop-form-schedule {
  flex: 1 1 auto;
  min-height: 470px;
  display: flex;
  flex-direction: column;
}

.adddrop-form-schedule-hint {
  flex: 0 0 auto;
  margin: 0;
  padding: 8px 10px;
  border-radius: 6px;
  border: 1px solid #bfdbfe;
  background: #eff6ff;
  color: #1e3a8a;
  font-size: 12px;
  line-height: 1.45;
}

/**
 * @deprecated 增量 bt：全宽 pin 已拆为左右栏；保留类名以免旧样式引用报错
 */
.adddrop-sections__pin {
  flex: 0 0 auto;
  background: #fff;
  z-index: 2;
  padding-bottom: 4px;
}

.adddrop-sections__scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  padding-bottom: 4px;
}

/*
 * 有未审单：不整区 pointer-events:none（会禁掉滚动）；
 * 交互控件已用 disabled，此处仅弱化观感
 */
.adddrop-sections__scroll--ops-disabled {
  opacity: 0.92;
}

/* 增量 cd：说明与申请信息之间的二次申请拦截标语 */
.adddrop-second-app-tip {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  flex: 0 0 auto;
  margin: 10px 0 8px;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid #fecaca;
  background: #fef2f2;
  color: #dc2626;
  font-size: 15px;
  font-weight: 600;
  line-height: 1.45;
}

.adddrop-second-app-tip__text {
  flex: 1 1 auto;
  min-width: 0;
}

.adddrop-second-app-bang {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  margin-top: 1px;
  border-radius: 50%;
  background: #fef3c7;
  color: #b45309;
  font-size: 13px;
  font-weight: 700;
  line-height: 1;
}

.form-field-error {
  margin: 6px 0 0;
  font-size: 12px;
  line-height: 1.4;
  color: #b91c1c;
}

/* 增量 bs：说明区收放头 */
.notes-toggle {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
}

.notes-toggle__main {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.notes-toggle__action {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  font-weight: 600;
  color: #2563eb;
  white-space: nowrap;
  line-height: 1.25;
}

.notes-chevron {
  display: inline-block;
  transition: transform 0.15s ease;
}

.notes-chevron.is-expanded {
  transform: rotate(180deg);
}

.notes-collapsed-hint {
  font-size: 12px;
  font-weight: 400;
  color: #64748b;
  line-height: 1.3;
}

/* 增量 x：标题与条文再贴紧（预览按钮已移出说明区） */
.notes-title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.25;
}

.notes-list {
  margin: 0;
  margin-top: 6px;
  padding-left: 18px;
  font-size: 12px;
  line-height: 1.3;
  color: #4b5563;
}

.notes-list li + li {
  margin-top: 1px;
}

.adddrop-form-credit-strip {
  margin: 0;
  flex: 0 0 auto;
}

.adddrop-sections__left :deep(.adddrop-term-credit-strip) {
  width: 100%;
}

.adddrop-sections__left :deep(.schedule-preview-panel.is-embedded) {
  min-height: 260px;
}

/* 仅本表单说明块收紧，不改全局 CourseRegistrationCallout 默认疏密 */
.adddrop-sections :deep(.cr-callout) {
  font-size: 12px;
  gap: 6px;
  padding: 6px 10px;
  margin-bottom: 6px;
  line-height: 1.3;
}

.adddrop-sections :deep(.cr-callout__body ol),
.adddrop-sections :deep(.cr-callout__body ul) {
  margin-top: 0;
  margin-bottom: 0;
}

/* 覆盖 callout 默认 p+p / ul 的 8px，避免标题与条文被撑开 */
.adddrop-sections :deep(.cr-callout__body p + p),
.adddrop-sections :deep(.cr-callout__body p + ol),
.adddrop-sections :deep(.cr-callout__body p + ul) {
  margin-top: 0;
}

.section-bar {
  background: #f3f4f6;
  padding: 8px 12px;
  font-size: 15px;
  font-weight: 700;
  letter-spacing: 0.02em;
  color: #1f2937;
  margin: 16px 0 12px;
  border-radius: 4px;
}

.form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px 16px;
}

/**
 * 申请信息：一行四列，列宽与列间距横向均分
 * 双类写在 .form-grid 之后，避免被两列规则覆盖
 */
.form-grid.form-grid--intent-row {
  display: grid;
  width: 100%;
  box-sizing: border-box;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  column-gap: 24px;
  row-gap: 12px;
  align-items: start;
  justify-content: stretch;
}

.form-grid.form-grid--intent-row > .form-field {
  min-width: 0;
  width: 100%;
}

.form-grid.form-grid--intent-row > .form-grid--intent-row__error {
  grid-column: 1 / -1;
}

.form-grid.form-grid--intent-row .radio-row {
  width: 100%;
}

@media (max-width: 720px) {
  .form-grid.form-grid--intent-row {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    column-gap: 16px;
  }
}

@media (max-width: 480px) {
  .form-grid.form-grid--intent-row {
    grid-template-columns: 1fr;
  }
}

.form-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.form-field.span-2 {
  grid-column: span 2;
}

.fields-row-3 {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px 16px;
}

.fields-row-2 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px 16px;
}

.fields-row-4 {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px 16px;
}

/* 增量 ca：加课摘要随可见列数调整栅格 */
.fields-row-4.fields-row-cols-1 {
  grid-template-columns: minmax(0, 280px);
}
.fields-row-4.fields-row-cols-2 {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.fields-row-4.fields-row-cols-3 {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.fields-row-4.fields-row-cols-4 {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}

.form-field label {
  font-size: 13px;
  color: #374151;
  font-weight: 600;
}

.label-with-tip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.tip-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  border: 1px solid #9ca3af;
  color: #6b7280;
  font-size: 10px;
  font-weight: 700;
  line-height: 1;
  cursor: help;
  flex-shrink: 0;
}

.required {
  color: #ef4444;
}

.optional {
  font-weight: 400;
  color: #6b7280;
}

.form-control {
  border: 1px solid #d1d5db;
  border-radius: 6px;
  padding: 8px 10px;
  font-size: 14px;
  background: #fff;
  color: #111827;
  box-sizing: border-box;
}

select.form-control {
  height: 38px;
  min-height: 38px;
  line-height: 1.25;
}

.form-control[readonly] {
  background: #f3f4f6;
  color: #6b7280;
  border-color: #e5e7eb;
  cursor: default;
}

textarea.form-control {
  resize: vertical;
  min-height: 72px;
}

.cr-time-venue-input {
  white-space: pre-line;
  line-height: 1.4;
  min-height: 64px;
}

.course-trigger {
  display: flex;
  gap: 8px;
  align-items: stretch;
}

.course-trigger .form-control {
  flex: 1;
  min-width: 0;
  cursor: pointer;
}

.lines-toolbar {
  margin-bottom: 8px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}

.lines-toolbar .inline-hint {
  margin: 0;
}

/* 退课「选择」旁摘要：默认灰；有课红字 */
.drop-toolbar-summary {
  font-size: 13px;
  color: #6b7280;
  line-height: 1.4;
}

.drop-toolbar-summary--emphasis {
  color: #dc2626;
  font-weight: 600;
}

.lines-table-wrap {
  overflow-x: hidden;
  border: 1px solid #e5e7eb;
  border-radius: 6px;
}

.lines-table {
  width: 100%;
  table-layout: fixed;
  border-collapse: collapse;
  /* 增量 bu/bv：右栏缩字；bv 表头恢复单行不换行 */
  font-size: 11px;
}

.lines-table th,
.lines-table td {
  padding: 4px 5px;
  border-bottom: 1px solid #f3f4f6;
  text-align: left;
  vertical-align: middle;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.lines-table th {
  background: #f9fafb;
  font-weight: 600;
  color: #374151;
  /* 增量 bv：表头正常展示不换行（靠弹窗加宽读全） */
  white-space: nowrap;
  line-height: 1.25;
}

.lines-table .empty-cell {
  color: #9ca3af;
  text-align: center;
  white-space: normal;
  overflow: visible;
  text-overflow: clip;
}

.lines-table .col-index {
  width: 3.2em;
  text-align: center;
  font-variant-numeric: tabular-nums;
  color: #6b7280;
}

.lines-table .col-code {
  width: 10%;
}

.lines-table .col-name {
  width: 16%;
}

.lines-table .col-group {
  width: 12%;
}

.lines-table .col-type {
  width: 10%;
  min-width: 5.5em;
  white-space: nowrap;
}

.lines-table .col-grade {
  width: 8%;
}

.lines-table .col-prev-grades {
  width: 14%;
  white-space: normal;
  line-height: 1.35;
  font-size: 12px;
  color: #374151;
}

/* 汇总表：重修课程 / 曾修课程（代码/名称，可换行） */
.lines-table .col-retake-course,
.lines-table .col-retake-original {
  width: 16%;
  white-space: normal;
  line-height: 1.35;
  font-size: 12px;
  color: #374151;
  overflow: visible;
  text-overflow: clip;
  word-break: break-word;
}

/* 修读方式：全文展示（同课号重修/同课程组重修），禁 ellipsis */
.lines-table .col-retake-same {
  width: 12%;
  min-width: 7.5em;
  white-space: nowrap;
  text-align: center;
  overflow: visible;
  text-overflow: clip;
}

.lines-table .prev-grade-line + .prev-grade-line {
  margin-top: 2px;
}

.lines-table .col-credits {
  width: 6%;
}

/* 增量 dn：略收时间列，给退费列腾位 */
.lines-table .col-time {
  width: 22%;
}

/**
 * 是否需要退费（增量 dn）
 * 申请已选退课表：操作列之前，固定最小宽防裁切
 */
.lines-table .col-refund-need {
  width: 8%;
  min-width: 7em;
  white-space: nowrap;
  overflow: visible;
  text-overflow: clip;
  font-variant-numeric: tabular-nums;
}

.lines-table .col-op {
  width: 7%;
}

/* 原课程表：整表水平居中；操作列加宽避免裁切 */
.lines-table.retake-original-table th,
.lines-table.retake-original-table td {
  text-align: center;
}

.lines-table .col-op--retake-original {
  width: 9.5em;
  min-width: 9.5em;
  white-space: nowrap;
}

.lines-table .col-session-grade {
  width: 22%;
  min-width: 8em;
  white-space: normal;
  line-height: 1.35;
}

.session-grade-line + .session-grade-line {
  margin-top: 2px;
}

.retake-common-block .retake-common-summary {
  margin-top: 12px;
}

.retake-common-block .retake-common-fee-box {
  margin-top: 12px;
}

.retake-original-type-tabs {
  display: flex;
  gap: 0;
  margin: 0 0 10px;
  padding: 0;
  border-bottom: 1px solid #e5e7eb;
  background: #fff;
}

.retake-original-type-tab {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 8px 16px;
  font-size: 13px;
  color: #6b7280;
  border: none;
  border-bottom: 2px solid transparent;
  margin-bottom: -1px;
  background: transparent;
  cursor: pointer;
}

.retake-original-type-tab__label {
  line-height: 1.2;
}

.retake-original-type-tab:hover:not(:disabled) {
  color: #2563eb;
}

.retake-original-type-tab.active {
  color: #2563eb;
  font-weight: 600;
  border-bottom-color: #2563eb;
}

.retake-original-type-tab:disabled {
  cursor: not-allowed;
  opacity: 0.6;
}

.retake-original-table-wrap {
  /* 增量 bu：勿横滑；靠缩字与表头换行 */
  overflow-x: hidden;
}

.lines-table .op-cell {
  overflow: visible;
  text-overflow: clip;
}

.lines-table .cr-time-venue {
  line-height: 1.3;
  white-space: nowrap;
  overflow: hidden;
}

.lines-table .cr-time-venue-line {
  line-height: 1.3;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.lines-table .cr-time-venue-line + .cr-time-venue-line {
  margin-top: 1px;
}

.btn {
  height: 38px;
  padding: 0 14px;
  border-radius: 6px;
  font-size: 14px;
  cursor: pointer;
  white-space: nowrap;
}

.btn-default {
  border: 1px solid #d1d5db;
  background: #fff;
  color: #374151;
}
.btn-primary {
  border: 1px solid #2563eb;
  background: #2563eb;
  color: #fff;
}
.btn-primary:disabled {
  border-color: #93c5fd;
  background: #93c5fd;
  color: #fff;
  cursor: not-allowed;
}

.radio-row {
  display: flex;
  gap: 16px;
  align-items: center;
  min-height: 38px;
}

.radio-option {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 14px;
  font-weight: 400;
  cursor: pointer;
}

.attach-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.attach-btn {
  position: relative;
  overflow: hidden;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 32px;
  padding: 0 14px;
  line-height: 1;
  box-sizing: border-box;
  cursor: pointer;
  text-align: center;
}

.attach-btn--soft {
  border: 1px solid #93c5fd;
  background: #dbeafe;
  color: #1d4ed8;
}

.attach-btn--soft:hover {
  background: #bfdbfe;
  border-color: #60a5fa;
}

.attach-btn--soft.is-disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.attach-input {
  position: absolute;
  inset: 0;
  opacity: 0;
  cursor: pointer;
}

.attach-list {
  list-style: none;
  margin: 8px 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.attach-list-item {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  font-size: 13px;
  color: #374151;
}

.attach-size {
  color: #6b7280;
  font-variant-numeric: tabular-nums;
}

.attach-remove {
  color: #b91c1c;
}

.attach-name {
  font-size: 13px;
  color: #4b5563;
}

.link-btn {
  border: none;
  background: none;
  color: #2563eb;
  font-size: 13px;
  cursor: pointer;
  padding: 0;
}

.link-btn.is-disabled,
.link-btn:disabled {
  color: #9ca3af;
  cursor: not-allowed;
}

.field-hint {
  margin: 0;
  font-size: 12px;
  color: #6b7280;
}

.declaration-box {
  background: #fffbeb;
  border: 1px solid #fde68a;
  border-radius: 8px;
  padding: 12px 16px;
}

.declaration-text {
  margin: 0 0 12px;
  font-size: 13px;
  color: #111827;
  line-height: 1.5;
}

.declaration-extra {
  margin: 0 0 10px;
  font-size: 12px;
  line-height: 1.55;
  color: #92400e;
}

.checkbox-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: #111827;
  cursor: pointer;
  flex-wrap: nowrap;
}

.checkbox-row input {
  flex-shrink: 0;
  margin: 0;
}

.checkbox-row span {
  font-weight: 600;
  line-height: 1.3;
}

.fee-box-wrap {
  margin: 0;
}

.fee-box-wrap .fee-box {
  margin: 0;
}

.fee-box {
  margin: 16px 0 0;
  padding: 12px 16px;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
}

.retake-notes-field {
  margin: 16px 0 0;
}

.fee-title {
  font-size: 13px;
  font-weight: 700;
  color: #334155;
  margin-bottom: 8px;
}

.fee-list {
  margin: 0;
  padding-left: 18px;
  font-size: 13px;
  color: #475569;
  line-height: 1.5;
}

.fee-list-block {
  list-style: disc;
  margin-bottom: 4px;
}

.fee-list-label {
  color: #475569;
}

.fee-process-list {
  margin: 4px 0 0;
  padding-left: 0;
  list-style: none;
  color: #64748b;
  font-size: 12px;
  line-height: 1.45;
}

.fee-list-sst {
  list-style: disc;
}

.fee-list-sst-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.fee-total {
  margin: 8px 0 0;
  font-size: 14px;
  color: #0f172a;
}

@media (max-width: 720px) {
  .form-grid:not(.form-grid--intent-row) {
    grid-template-columns: 1fr;
  }

  .form-field.span-2 {
    grid-column: span 1;
  }

  .fields-row-2,
  .fields-row-3,
  .fields-row-4 {
    grid-template-columns: 1fr;
  }
}
</style>

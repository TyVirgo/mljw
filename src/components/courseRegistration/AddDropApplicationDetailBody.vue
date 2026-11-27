<script setup>
import { computed, ref } from 'vue'
import { useAppI18n } from '../../composables/useAppI18n.js'
import AttachmentPreviewTrigger from '../common/AttachmentPreviewTrigger.vue'
import {
  getAddDropCourseColumnTexts,
  resolveAddDropCourseParts,
} from '../../utils/addDropCourseDisplay.js'
import {
  getVisibleAddDropSections,
  buildAddDropSectionBars,
  displayPrimaryType,
} from '../../data/courseRegistration/addDropFormSections.js'
import {
  formatAddDropApplicationTypeLabel,
  addDropTypeTagClass,
  resolveAppNeedDrop,
} from '../../data/courseRegistration/addDropTypeDisplay.js'
import { getAddDropDeclarationExtraKey } from '../../data/courseRegistration/addDropListColumns.js'
import {
  resolveAddDropStudentListStatus,
  addDropStudentListStatusBadgeClass,
} from '../../data/courseRegistration/addDropStudentListStatus.js'
import { formatCourseSectionName } from '../../utils/courseSectionDisplay.js'
import { displayClassTimeVenueFromFields } from '../../data/courseRegistration/sectionScheduleFields.js'
import {
  formatAmountRmb,
  resolveAddDropGradExcessCredits,
  resolveAddDropTermExcessCredits,
  buildFeeEstimateFromApplicationItems,
  isAddGraduationExcessFeeLine,
  SST_RATE,
} from '../../data/courseRegistration/addDropFeeRates.js'
import { buildAddDropPlanRemaining } from '../../data/courseRegistration/studentRegistrationContext.js'
import { getWhitelistGradExcessPaidElectiveConfig } from '../../data/courseRegistration/supplementListQueue.js'
import {
  displayPreviousCourseGrades,
  retakeHistoryFromCourse,
} from '../../data/courseRegistration/studentTranscript.js'
import { formatUnifiedCourseCategoryFromLine } from '../../data/courseRegistration/unifiedCourseCategory.js'
import { getCourseById, getCourseByCode } from '../../data/courseRegistration/selectableCourses.js'
import {
  addDropLineKey,
  buildDropCreditBreakdown,
  buildFixedSituationCatchUpFromApplication,
} from '../../data/courseRegistration/addDropMultiItems.js'
import {
  resolveRetakeStudyModeKey,
  studyModeLabel,
} from '../../data/courseRegistration/studyMode.js'
import {
  ensureApplicationDetailCredits,
  filterApprovedAddDropItems,
} from '../../data/courseRegistration/addDropApprovalQueue.js'
import CourseRegistrationCallout from './CourseRegistrationCallout.vue'
import AddDropTermCreditStrip from './AddDropTermCreditStrip.vue'
import { resolveDropRefundNeedText } from '../../data/courseRegistration/addDropPaidRetakeRefund.js'
import '../../styles/movement-status-badge.css'

const props = defineProps({
  application: { type: Object, default: null },
})

const { t, isZh } = useAppI18n()
const timeLocale = computed(() => (isZh.value ? 'zh' : 'en'))

function snapTimeVenue(kind) {
  const snap = snapFor(kind)
  const item =
    kind === 'drop'
      ? itemByAction('Drop')
      : kind === 'add'
        ? itemByAction('Add')
        : itemByAction('Retake')
  const appVal = app.value || {}
  return displayClassTimeVenueFromFields(
    {
      time: snap?.time || item?.time,
      classTime:
        snap?.classTime ||
        (kind === 'drop'
          ? appVal.dropClassTime
          : kind === 'add'
            ? appVal.addClassTime
            : appVal.classTime) ||
        item?.classTime ||
        item?.time,
      venue:
        snap?.venue ||
        (kind === 'drop' ? appVal.dropVenue : kind === 'add' ? appVal.addVenue : appVal.venue) ||
        item?.room,
      weekRange:
        snap?.weekRange ||
        (kind === 'drop'
          ? appVal.dropWeekRange
          : kind === 'add'
            ? appVal.addWeekRange
            : appVal.weekRange) ||
        item?.weekRange,
      meetings: snap?.meetings || item?.meetings,
    },
    timeLocale.value,
  )
}

const app = computed(() => ensureApplicationDetailCredits(props.application))
const termCreditStrip = computed(() => app.value?.termCreditStrip || null)
const showCreditOverview = computed(() => Boolean(termCreditStrip.value))
/** 蓝底 tip：申请基线固定落下（增量 ah：矩阵未修行跟 live strip） */
const situationCatchUpDisplay = computed(() =>
  app.value ? buildFixedSituationCatchUpFromApplication(app.value) : null,
)
const courseCols = computed(() => getAddDropCourseColumnTexts(app.value))
const detailIntentFlags = computed(() => ({
  needDrop: app.value?.needDrop,
  needAdd: app.value?.needAdd,
  needRetake: app.value?.needRetake,
}))

const sections = computed(() =>
  getVisibleAddDropSections(app.value?.type || 'Add', detailIntentFlags.value),
)
const sectionBars = computed(() =>
  buildAddDropSectionBars(app.value?.type || 'Add', t, detailIntentFlags.value),
)
const declarationExtraKey = computed(() => getAddDropDeclarationExtraKey(app.value?.type || 'Add'))

/**
 * 重修补充说明：优先 retakeNotes；旧单仅重修且只有 addNotes 时回退
 */
const retakeNotesDisplay = computed(() => {
  const a = app.value
  if (!a) return ''
  const dedicated = String(a.retakeNotes || '').trim()
  if (dedicated) return dedicated
  if (sections.value.showIV && !sections.value.showII) {
    return String(a.addNotes || '').trim()
  }
  return ''
})

const attachmentFiles = computed(() => {
  const list = Array.isArray(app.value?.attachments) ? app.value.attachments : []
  return list
    .filter((f) => f?.name)
    .map((f) => ({ fileName: f.name, size: Number(f.size) || 0 }))
})

const attachmentFile = computed(() => attachmentFiles.value[0] || null)

function formatAttachSize(bytes) {
  const n = Number(bytes) || 0
  if (n <= 0) return ''
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(2)} MB`
}

/**
 * @deprecated 增量 be：附件已改整单「附件材料」节；保留计算属性以免旧模板引用报错
 */
const showDropAttachmentBlock = computed(() => false)

/**
 * @deprecated 增量 be：声明后独立附件块已并入声明前「附件材料」；恒 false
 */
const showStandaloneAttachments = computed(() => false)

/** 详情始终展示附件材料节（空则显示无） */
const showAttachmentsSection = computed(() => Boolean(app.value))

const termExcessCreditsDisplay = computed(() => {
  const a = app.value
  if (!a || a.type === 'Drop') return ''
  return String(resolveAddDropTermExcessCredits(a))
})

/**
 * 详情费用：审结后仅通过行；待审优先存盘，缺明细时按规则重建
 */
const resolvedFeeEstimate = computed(() => {
  const a = app.value
  if (!a) return null
  const status = String(a.status || '')
  const settled =
    status === 'Approved' || status === 'PartiallyApproved' || status === 'Rejected'
  // ensureApplicationDetailCredits 已按通过行写好 feeEstimate
  if (settled && a.feeEstimate) return a.feeEstimate

  const feeSource = settled ? { ...a, items: filterApprovedAddDropItems(a) } : a
  const sourceItems = feeSource.items || []
  const hasRetake = sourceItems.some((i) => i?.action === 'Retake')
  const items = a.feeEstimate?.items || []
  const feeHasRetake = items.some(
    (i) => i.action === 'Retake' || i.reason === 'retake_full_credits',
  )
  const paidConfig = getWhitelistGradExcessPaidElectiveConfig(a.studentId)
  if (hasRetake && !feeHasRetake) {
    return buildFeeEstimateFromApplicationItems(
      feeSource,
      buildAddDropPlanRemaining(a.studentId),
      a.studentCategory || 'Local',
      paidConfig,
    )
  }
  if (!items.length && sourceItems.some((i) => i?.action === 'Add' || i?.action === 'Retake')) {
    return buildFeeEstimateFromApplicationItems(
      feeSource,
      buildAddDropPlanRemaining(a.studentId),
      a.studentCategory || 'Local',
      paidConfig,
    )
  }
  return a.feeEstimate || null
})

const gradExcessCreditsDisplay = computed(() => {
  const a = app.value
  if (!a || a.type === 'Drop') return ''
  return String(
    resolveAddDropGradExcessCredits({
      ...a,
      feeEstimate: resolvedFeeEstimate.value,
    }),
  )
})

/**
 * 增量 cb：demo 详情常显学期/毕业超出（撤回 ca 按值隐藏）
 * @deprecated ca 条件显隐已撤回
 */
const showDetailTermExcessField = computed(() => true)

/**
 * @deprecated ca 条件显隐已撤回；demo 常显
 */
const showDetailGradExcessField = computed(() => true)

/** 与表单 hasFeeBoxContent 同源：有应付才展示费用预估节 */
const hasFeeBoxContent = computed(() => {
  const est = resolvedFeeEstimate.value
  if (!est) return false
  return (
    Number(est.total) > 0 ||
    Number(app.value?.sstAmount ?? est.sstAmount) > 0 ||
    (est.items || []).length > 0
  )
})

/** 主类型 Add/Drop/Retake（含关联）时回显「是否需要退课」；纯退课默认为是 */
const needDropValue = computed(() => {
  const a = app.value
  if (!a) return ''
  return resolveAppNeedDrop(a)
})

const showNeedDropField = computed(() => {
  const primary = displayPrimaryType(app.value?.type)
  return primary === 'Add' || primary === 'Drop' || primary === 'Retake'
})

/** 退课学分汇总（与表单 buildDropCreditBreakdown 同源） */
const dropCreditBreakdown = computed(() => {
  const items = dropItems.value
  let lines = items
  if (!lines.length && sections.value.showIII) {
    const snap = snapFor('drop')
    const item = itemByAction('Drop')
    const credits = Number(item?.credits ?? snap?.credits) || 0
    const type = item?.type || snap?.type || ''
    if (credits > 0) {
      lines = [
        {
          credits,
          type,
          sourceType: item?.sourceType || snap?.sourceType || '',
        },
      ]
    }
  }
  const raw = buildDropCreditBreakdown(lines)
  return {
    total: String(raw.total),
    mandatory: String(raw.mandatory),
    me: String(raw.me),
    ge: String(raw.ge),
  }
})

const showDropCreditSummary = computed(() => {
  if (!sections.value.showIII) return false
  if (dropItems.value.length > 0) return true
  return Number(dropCreditBreakdown.value.total) > 0
})

function resolveI18nLabel(key, fallback) {
  const label = t(key)
  return typeof label === 'string' && label !== key ? label : fallback
}

function typeLabel(appOrType) {
  if (appOrType && typeof appOrType === 'object') {
    return formatAddDropApplicationTypeLabel(appOrType, t)
  }
  return formatAddDropApplicationTypeLabel({ type: appOrType }, t)
}

function typeClass(appOrType) {
  if (appOrType && typeof appOrType === 'object') {
    return addDropTypeTagClass(appOrType.type, appOrType)
  }
  return addDropTypeTagClass(appOrType)
}

/**
 * 详情状态与列表四态同步（增量 z/aa：按行决策判定已驳回/已结束）
 * @param {string|object} statusOrApp 内部 status 或申请对象
 */
function statusLabel(statusOrApp) {
  const key = resolveAddDropStudentListStatus(statusOrApp)
  return resolveI18nLabel(`courseRegistration.student.listStatus.${key}`, key)
}

function dash(v) {
  return v && String(v).trim() ? v : '—'
}

function retakeTypeLabel(value) {
  if (!value) return '—'
  const mapped = {
    improve_grade: 'improveGrade',
    failed: 'failed',
    other: 'other',
  }
  const k = mapped[value] || value
  return resolveI18nLabel(`courseRegistration.student.retakeType.${k}`, value)
}

function snapFor(kind) {
  return app.value?.courseSnapshots?.[kind] || null
}

function itemByAction(action) {
  return (app.value?.items || []).find((i) => i.action === action) || null
}

function courseParts(kind) {
  const action = kind === 'drop' ? 'Drop' : kind === 'retake' ? 'Retake' : 'Add'
  const item = itemByAction(action)
  const snap = snapFor(kind)
  const parts = resolveAddDropCourseParts(item, snap)
  if (!parts.name && !parts.code) {
    const cols = courseCols.value
    const combined = kind === 'drop' ? cols.drop : kind === 'retake' ? cols.retake : cols.add
    if (combined && combined !== '—') {
      const [code, ...rest] = String(combined).split(' ')
      return { code: code || '', name: rest.join(' ') || combined }
    }
  }
  return parts
}

function academicSessionText() {
  const v = String(app.value?.academicSession || '').trim()
  return v && v !== '—' ? v : '2026/04'
}

function contactPhoneText() {
  const v = String(app.value?.contactPhone || '').trim()
  return v && v !== '—' ? v : '0123456789'
}

const feeEstimateItems = computed(() => resolvedFeeEstimate.value?.items || [])

/** 详情费用预估：加课 / 重修 / SST 三项汇总 */
const feeBoxAddAmount = computed(() =>
  (feeEstimateItems.value || []).reduce((sum, line) => {
    if (!isAddGraduationExcessFeeLine(line)) return sum
    if (line.action === 'Retake' || line.reason === 'retake_full_credits') return sum
    return sum + (Number(line.amount) || 0)
  }, 0),
)

const feeBoxRetakeAmount = computed(() =>
  (feeEstimateItems.value || []).reduce((sum, line) => {
    const isRetake =
      line.action === 'Retake' || line.reason === 'retake_full_credits'
    return isRetake ? sum + (Number(line.amount) || 0) : sum
  }, 0),
)

/** 课程费合计（不含 SST） */
const feeBoxCourseFeeTotal = computed(() => feeBoxAddAmount.value + feeBoxRetakeAmount.value)

const sstTipText = computed(() =>
  t('courseRegistration.student.sstTip', { rate: Math.round(SST_RATE * 100) }),
)

function feeStreamLabel(stream) {
  if (!stream) return ''
  return t(`courseRegistration.student.feeStream.${stream}`)
}

/**
 * 单条计费过程文案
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

/** 加课费用逐课过程 */
const feeBoxAddDetailLines = computed(() =>
  (feeEstimateItems.value || [])
    .filter((line) => {
      if (!isAddGraduationExcessFeeLine(line)) return false
      if (line.action === 'Retake' || line.reason === 'retake_full_credits') return false
      return true
    })
    .map((line) => formatFeeDetailProcessLine(line)),
)

/** 重修费用逐课过程 */
const feeBoxRetakeDetailLines = computed(() =>
  (feeEstimateItems.value || [])
    .filter(
      (line) => line.action === 'Retake' || line.reason === 'retake_full_credits',
    )
    .map((line) => formatFeeDetailProcessLine(line)),
)

/** SST 过程文案（有税时） */
const feeBoxSstProcessText = computed(() => {
  const est = resolvedFeeEstimate.value
  const sst = Number(app.value?.sstAmount ?? est?.sstAmount) || 0
  if (!(sst > 0)) return ''
  const ratePct = Math.round((Number(est?.sstRate) || SST_RATE) * 100)
  return t('courseRegistration.student.feeSstProcessLine', {
    fee: formatAmountRmb(feeBoxCourseFeeTotal.value),
    rate: ratePct,
    sst: formatAmountRmb(sst),
  })
})

function feeBaseAmountText() {
  const est = resolvedFeeEstimate.value
  const base = est?.total
  if (base != null && base !== '') return formatAmountRmb(base)
  const items = est?.items || []
  if (items.length) {
    return formatAmountRmb(items.reduce((s, i) => s + (Number(i.amount) || 0), 0))
  }
  return formatAmountRmb(0)
}

function sstAmountText() {
  const est = resolvedFeeEstimate.value
  const sst = app.value?.sstAmount ?? est?.sstAmount
  return formatAmountRmb(sst != null && sst !== '' ? sst : 0)
}

function feeAmountText() {
  const est = resolvedFeeEstimate.value
  if (est?.payableTotal != null && est.payableTotal !== '') {
    return formatAmountRmb(est.payableTotal)
  }
  if (est?.total != null && est.total !== '') {
    const sst = Number(app.value?.sstAmount ?? est.sstAmount) || 0
    return formatAmountRmb(Number(est.total) + sst)
  }
  return formatAmountRmb(0)
}

const showWhitelistCreditOverHint = computed(
  () => Boolean(app.value?.creditMaxBypass && app.value?.termCreditOver),
)

const allItems = computed(() => app.value?.items || [])
const dropItems = computed(() => allItems.value.filter((i) => i.action === 'Drop'))
const addItems = computed(() => allItems.value.filter((i) => i.action === 'Add'))
const retakeItems = computed(() => allItems.value.filter((i) => i.action === 'Retake'))

/** 有行决策或已审结时在课程表展示通过/不通过/驳回/已取消 */
const showLineDecisionColumn = computed(() => {
  const st = app.value?.status
  if (['Approved', 'Rejected', 'PartiallyApproved', 'Cancelled'].includes(st)) return true
  return (app.value?.items || []).some(
    (i) =>
      i.lineDecision === 'approved' ||
      i.lineDecision === 'rejected' ||
      i.lineDecision === 'update_required' ||
      i.lineDecision === 'cancelled',
  )
})

const isTerminalApprovalStatus = computed(() =>
  ['Approved', 'Rejected', 'PartiallyApproved', 'Cancelled'].includes(app.value?.status),
)

/**
 * 历史/终态缺决策时按申请状态默认，禁止「待定」
 * @param {object|null|undefined} item 课程行
 */
function resolveLineDecision(item) {
  const d = item?.lineDecision
  // 增量 ce：学生重提取消行永久保留，详情必须认 cancelled
  if (d === 'approved' || d === 'rejected' || d === 'update_required' || d === 'cancelled') return d
  if (!isTerminalApprovalStatus.value) return null
  const st = app.value?.status
  if (st === 'Rejected') return 'rejected'
  // Approved / PartiallyApproved / Cancelled（曾通过后中止）：缺省视为通过
  return 'approved'
}

/**
 * 行决策展示文案（含已取消）
 * @param {object|null|undefined} item
 */
function lineDecisionLabel(item) {
  const d = resolveLineDecision(item)
  if (d === 'approved') return t('courseRegistration.approval.lineApproved')
  if (d === 'rejected') return t('courseRegistration.approval.lineRejected')
  if (d === 'update_required') return t('courseRegistration.approval.lineUpdateRequired')
  // 增量 ce：与列表四态「已取消」同源
  if (d === 'cancelled') return t('courseRegistration.student.listStatus.Cancelled')
  // 仅待审批过程中可显示待定；历史终态永不「待定」
  if (!isTerminalApprovalStatus.value && showLineDecisionColumn.value) {
    return t('courseRegistration.approval.linePending')
  }
  return '—'
}

/**
 * 行决策彩色胶囊 class（通过绿 / 不通过红 / 驳回橙 / 已取消灰）
 * @param {object|null|undefined} item
 */
function lineDecisionCapsuleClass(item) {
  const d = resolveLineDecision(item)
  if (d === 'approved') return 'decision-capsule--approved'
  if (d === 'rejected') return 'decision-capsule--rejected'
  if (d === 'update_required') return 'decision-capsule--update-required'
  if (d === 'cancelled') return 'decision-capsule--cancelled'
  if (!isTerminalApprovalStatus.value && showLineDecisionColumn.value) {
    return 'decision-capsule--pending'
  }
  return ''
}

/** @type {import('vue').Ref<string>} */
const lineCommentViewerText = ref('')
const lineCommentViewerVisible = ref(false)

/**
 * @param {object|null|undefined} item
 */
function lineCommentText(item) {
  return String(item?.lineComment || '').trim()
}

/**
 * @param {object|null|undefined} item
 */
function openLineCommentViewer(item) {
  const text = lineCommentText(item)
  if (!text) return
  lineCommentViewerText.value = text
  lineCommentViewerVisible.value = true
}

function closeLineCommentViewer() {
  lineCommentViewerVisible.value = false
  lineCommentViewerText.value = ''
}

/** 无 items 时回落单课快照，与旧详情一致 */
const dropRows = computed(() => {
  if (dropItems.value.length) return dropItems.value
  if (!allItems.value.length && sections.value.showIII) return [null]
  return []
})

const addRows = computed(() => {
  if (addItems.value.length) return addItems.value
  if (!allItems.value.length && sections.value.showII) return [null]
  return []
})

const retakeRows = computed(() => {
  if (retakeItems.value.length) return retakeItems.value
  if (!allItems.value.length && sections.value.showIV) return [null]
  return []
})

/** 加课总学分（与表单 addCourseCredits 同源） */
const addTotalCreditsDisplay = computed(() => {
  const rows = addRows.value
  if (!rows.length) return ''
  let sum = 0
  for (const item of rows) {
    const raw =
      item?.credits ??
      snapFor('add')?.credits ??
      app.value?.addCredits ??
      app.value?.credits ??
      itemByAction('Add')?.credits
    sum += Number(raw) || 0
  }
  return String(sum)
})

/** 重修总学分 */
const retakeTotalCreditsDisplay = computed(() => {
  const rows = retakeRows.value
  if (!rows.length) return ''
  let sum = 0
  for (const item of rows) {
    const raw =
      item?.credits ??
      snapFor('retake')?.credits ??
      app.value?.credits ??
      itemByAction('Retake')?.credits
    sum += Number(raw) || 0
  }
  return String(sum)
})

function itemTimeVenue(item) {
  return displayClassTimeVenueFromFields(
    {
      time: item?.time,
      classTime: item?.classTime || item?.time,
      venue: item?.venue || item?.room,
      room: item?.room || item?.venue,
      weekRange: item?.weekRange,
      meetings: item?.meetings,
    },
    timeLocale.value,
  )
}

function timeVenueLines(text) {
  if (!text || text === '—') return []
  return String(text)
    .split(/\n/)
    .map((s) => s.trim())
    .filter(Boolean)
}

function timeVenueTitle(text) {
  const lines = timeVenueLines(text)
  return lines.length ? lines.join('\n') : String(text || '')
}

function itemSectionLabel(item) {
  return formatCourseSectionName(item?.section || item?.sectionCode || item?.sectionName, t)
}

function dropRowCode(item) {
  return dash(item?.courseCode || courseParts('drop').code)
}

function dropRowName(item) {
  return dash(item?.courseName || courseParts('drop').name)
}

function dropRowSection(item) {
  return dash(
    item
      ? itemSectionLabel(item)
      : snapFor('drop')?.groupName ||
        app.value?.dropSectionName ||
        formatCourseSectionName(
          snapFor('drop')?.groupNo || app.value?.dropSectionCode || itemByAction('Drop')?.section,
          t,
        ),
  )
}

function dropRowWeek(item) {
  return dash(
    item?.weekRange ||
      snapFor('drop')?.weekRange ||
      app.value?.dropWeekRange ||
      app.value?.weekRange ||
      itemByAction('Drop')?.weekRange,
  )
}

function dropRowTime(item) {
  return dash(item ? itemTimeVenue(item) : snapTimeVenue('drop'))
}

function dropRowLecturer(item) {
  return dash(
    item?.lecturer ||
      item?.lecturers ||
      snapFor('drop')?.lecturers ||
      app.value?.dropLecturers ||
      itemByAction('Drop')?.lecturer,
  )
}

/**
 * 退课行「是否需要退费」文案（增量 dl）
 * @param {object} item 退课行
 */
function dropRowRefundNeed(item) {
  return resolveDropRefundNeedText(
    {
      studentId: app.value?.studentId,
      courseCode: item?.courseCode || dropRowCode(item),
      academicSession: app.value?.academicSession || '',
    },
    t,
  )
}

function dropRowCredits(item) {
  return dash(item?.credits ?? itemByAction('Drop')?.credits)
}

function addRowCode(item) {
  return dash(item?.courseCode || courseParts('add').code)
}

function addRowName(item) {
  return dash(item?.courseName || courseParts('add').name)
}

function addRowSection(item) {
  return dash(
    item
      ? itemSectionLabel(item)
      : snapFor('add')?.groupName ||
        app.value?.addSectionName ||
        app.value?.sectionName ||
        formatCourseSectionName(
          snapFor('add')?.groupNo ||
            app.value?.addSectionCode ||
            app.value?.sectionCode ||
            itemByAction('Add')?.section,
          t,
        ),
  )
}

function addRowWeek(item) {
  return dash(
    item?.weekRange ||
      snapFor('add')?.weekRange ||
      app.value?.addWeekRange ||
      app.value?.weekRange ||
      itemByAction('Add')?.weekRange,
  )
}

function addRowTime(item) {
  return dash(item ? itemTimeVenue(item) : snapTimeVenue('add'))
}

function addRowLecturer(item) {
  return dash(
    item?.lecturer ||
      item?.lecturers ||
      snapFor('add')?.lecturers ||
      app.value?.addLecturers ||
      app.value?.lecturers ||
      itemByAction('Add')?.lecturer,
  )
}

function addRowCredits(item) {
  return dash(
    item?.credits ??
      snapFor('add')?.credits ??
      app.value?.addCredits ??
      app.value?.credits ??
      itemByAction('Add')?.credits,
  )
}

function retakeRowCode(item) {
  return dash(item?.courseCode || courseParts('retake').code)
}

function retakeRowName(item) {
  return dash(item?.courseName || courseParts('retake').name)
}

function retakeRowWeek(item) {
  return dash(
    item?.weekRange ||
      snapFor('retake')?.weekRange ||
      app.value?.weekRange ||
      itemByAction('Retake')?.weekRange,
  )
}

function retakeRowTime(item) {
  return dash(item ? itemTimeVenue(item) : snapTimeVenue('retake'))
}

function retakeRowLecturer(item) {
  return dash(
    item?.lecturer ||
      item?.lecturers ||
      snapFor('retake')?.lecturers ||
      app.value?.lecturers ||
      itemByAction('Retake')?.lecturer,
  )
}

function retakeRowCredits(item) {
  return dash(
    item?.credits ??
      snapFor('retake')?.credits ??
      app.value?.credits ??
      itemByAction('Retake')?.credits,
  )
}

/**
 * 明细「课程类型」：统一类别（必修课 / GE01–04 / ME01–04）
 * @param {object|null|undefined} item
 * @param {string} [snapKind] drop|add|retake
 */
function resolveItemCourseType(item, snapKind = '') {
  const snap = snapKind ? snapFor(snapKind) : null
  const fallback =
    snapKind === 'retake' && !(item?.type || snap?.type)
      ? { type: app.value?.courseType || '' }
      : snap
  const label = formatUnifiedCourseCategoryFromLine(item, t, {
    getCourseById,
    getCourseByCode,
    fallback,
  })
  return label === '—' ? '' : label
}

function dropRowType(item) {
  return dash(resolveItemCourseType(item, 'drop'))
}

function addRowType(item) {
  return dash(resolveItemCourseType(item, 'add'))
}

function retakeRowType(item) {
  return dash(resolveItemCourseType(item, 'retake'))
}

/**
 * 重修原课程展示：不及格原课「代码/名称」（对齐申请汇总）
 * @param {object|null|undefined} item
 */
function retakeRowOriginalCourse(item) {
  const code = String(item?.replacesCourseCode || '').trim()
  let name = String(item?.replacesCourseName || '').trim()
  // 同课重修未写 replaces 名称时回退本行课名
  if (!name && code && code === String(item?.courseCode || '').trim()) {
    name = String(item?.courseName || '').trim()
  }
  if (!code && !name) {
    const fallbackCode = String(item?.courseCode || '').trim()
    const fallbackName = String(item?.courseName || '').trim()
    if (!fallbackCode && !fallbackName) return '—'
    return fallbackName ? `${fallbackCode}/${fallbackName}` : fallbackCode
  }
  if (code && name) return `${code}/${name}`
  return code || name || '—'
}

/**
 * 重修表「同课号重修 / 同课程组重修」
 * @param {object|null|undefined} item
 */
function retakeRowStudyModeLabel(item) {
  const retakeCode = String(item?.courseCode || '').trim()
  const originalCode = String(item?.replacesCourseCode || retakeCode).trim()
  const key = resolveRetakeStudyModeKey(retakeCode, originalCode)
  return studyModeLabel(key, t)
}

/**
 * 行内曾修课程成绩（学年学期，多行）
 * @param {object|null|undefined} item
 */
function retakeRowPreviousGrades(item) {
  const raw = String(item?.previousCourseGradesText || '').trim()
  if (raw) return raw
  // 优先按原课代码查历史成绩
  const histCode = item?.replacesCourseCode || item?.courseCode
  const histName = item?.replacesCourseName || item?.courseName
  if (item?.courseId || histCode) {
    const hist = retakeHistoryFromCourse(
      { id: item.courseId, code: histCode, name: histName },
      app.value?.academicSession,
      app.value?.studentId,
    )
    if (hist.previousCourseGradesText) return hist.previousCourseGradesText
  }
  // 单课旧数据回落申请级摘要
  if ((app.value?.items || []).filter((i) => i.action === 'Retake').length <= 1) {
    return displayPreviousCourseGrades(app.value) || ''
  }
  return ''
}
</script>

<template>
  <div v-if="app" class="adddrop-detail-body">
    <CourseRegistrationCallout
      v-if="showWhitelistCreditOverHint"
      variant="warning"
      class="whitelist-credit-hint"
    >
      <p>{{ t('courseRegistration.approval.approvalWhitelistCreditOverHint') }}</p>
    </CourseRegistrationCallout>

    <section class="detail-section">
      <div class="section-bar">{{ t('courseRegistration.student.detailBasic') }}</div>
      <div class="field-grid">
        <div class="field-item">
          <div class="field-label">{{ t('courseRegistration.approval.applicationNo') }}</div>
          <div class="field-value">{{ app.applicationNo }}</div>
        </div>
        <div class="field-item">
          <div class="field-label">{{ t('courseRegistration.batch.academicSession') }}</div>
          <div class="field-value">{{ academicSessionText() }}</div>
        </div>
        <div class="field-item">
          <div class="field-label">{{ t('courseRegistration.approval.typeLabel') }}</div>
          <div class="field-value">
            <span class="type-tag" :class="typeClass(app)">{{ typeLabel(app) }}</span>
          </div>
        </div>
        <div v-if="showNeedDropField" class="field-item">
          <div class="field-label">{{ t('courseRegistration.student.needDropLabel') }}</div>
          <div class="field-value">
            {{ needDropValue === 'yes' ? t('common.yes') : t('common.no') }}
          </div>
        </div>
        <div class="field-item">
          <div class="field-label">{{ t('courseRegistration.approval.status') }}</div>
          <div class="field-value">
            <span
              class="status-badge"
              :class="addDropStudentListStatusBadgeClass(app)"
            >
              {{ statusLabel(app) }}
            </span>
          </div>
        </div>
        <div class="field-item">
          <div class="field-label">{{ t('courseRegistration.approval.submittedAt') }}</div>
          <div class="field-value">{{ app.submittedAt || '—' }}</div>
        </div>
        <!-- 退课通道字段已下线：dropChannel 仍可保留供特殊退附件等业务逻辑 -->
      </div>
    </section>

    <section class="detail-section">
      <div class="section-bar">{{ sectionBars.student }}</div>
      <div class="field-grid">
        <div class="field-item">
          <div class="field-label">{{ t('courseRegistration.student.fieldStudentId') }}</div>
          <div class="field-value">{{ dash(app.studentId) }}</div>
        </div>
        <div class="field-item">
          <div class="field-label">{{ t('courseRegistration.student.fieldStudentName') }}</div>
          <div class="field-value">{{ dash(app.studentName) }}</div>
        </div>
        <div class="field-item">
          <div class="field-label">{{ t('courseRegistration.student.fieldProgramme') }}</div>
          <div class="field-value">{{ dash(app.programme) }}</div>
        </div>
        <div class="field-item">
          <div class="field-label">{{ t('courseRegistration.student.contactPhone') }}</div>
          <div class="field-value">{{ contactPhoneText() }}</div>
        </div>
      </div>
    </section>

    <section v-if="showCreditOverview" class="detail-section detail-credit-overview">
      <div class="detail-credit-strip detail-credit-strip--compact">
        <AddDropTermCreditStrip
          :strip="termCreditStrip"
          :term-catch-up-credits="situationCatchUpDisplay"
          :application-type="app.type"
        />
      </div>
    </section>

    <section v-if="sections.showIII && dropRows.length" class="detail-section">
      <div class="section-bar">{{ sectionBars.drop }}</div>
      <!-- 增量 do：有行级操作列时加 --with-decision，避免退费/操作叠字 -->
      <div class="lines-table-wrap" :class="{ 'lines-table-wrap--with-decision': showLineDecisionColumn }">
        <table class="lines-table" :class="{ 'lines-table--with-decision': showLineDecisionColumn }">
          <thead>
            <tr>
              <th class="col-index">{{ t('common.serialNo') }}</th>
              <th class="col-code">{{ t('courseRegistration.courses.code') }}</th>
              <th class="col-name">{{ t('courseRegistration.courses.name') }}</th>
              <th class="col-group">{{ t('courseRegistration.student.fieldGroupNo') }}</th>
              <th class="col-credits">{{ t('courseRegistration.courses.credits') }}</th>
              <th class="col-type">{{ t('courseRegistration.courses.type') }}</th>
              <th class="col-week">{{ t('courseRegistration.student.fieldWeekRange') }}</th>
              <th class="col-time">{{ t('courseRegistration.student.fieldClassTimeVenue') }}</th>
              <th class="col-lecturer">{{ t('courseRegistration.student.fieldLecturers') }}</th>
              <!-- 增量 dl：是否需要退费 -->
              <th class="col-refund-need">{{ t('courseRegistration.student.fieldDropRefundNeed') }}</th>
              <th v-if="showLineDecisionColumn" class="col-decision">
                {{ t('courseRegistration.approval.lineDecision') }}
              </th>
              <th v-if="showLineDecisionColumn" class="col-line-comment">
                {{ t('courseRegistration.approval.lineCommentColumn') }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(item, di) in dropRows" :key="addDropLineKey(item) || 'drop-' + di">
              <td class="col-index">{{ di + 1 }}</td>
              <td class="col-code" :title="dropRowCode(item)">{{ dropRowCode(item) }}</td>
              <td class="col-name" :title="dropRowName(item)">{{ dropRowName(item) }}</td>
              <td class="col-group" :title="dropRowSection(item)">{{ dropRowSection(item) }}</td>
              <td class="col-credits">{{ dropRowCredits(item) }}</td>
              <td class="col-type" :title="dropRowType(item)">{{ dropRowType(item) }}</td>
              <td class="col-week" :title="dropRowWeek(item)">{{ dropRowWeek(item) }}</td>
              <td class="cr-time-venue col-time" :title="timeVenueTitle(dropRowTime(item))">
                <template v-if="timeVenueLines(dropRowTime(item)).length">
                  <div
                    v-for="(tv, li) in timeVenueLines(dropRowTime(item))"
                    :key="li"
                    class="cr-time-venue-line"
                    :title="tv"
                  >
                    {{ tv }}
                  </div>
                </template>
                <template v-else>{{ dropRowTime(item) }}</template>
              </td>
              <td class="col-lecturer" :title="dropRowLecturer(item)">{{ dropRowLecturer(item) }}</td>
              <td class="col-refund-need">{{ dropRowRefundNeed(item) }}</td>
              <td v-if="showLineDecisionColumn" class="col-decision">
                <span class="decision-capsule" :class="lineDecisionCapsuleClass(item)">{{
                  lineDecisionLabel(item)
                }}</span>
              </td>
              <td v-if="showLineDecisionColumn" class="col-line-comment">
                <button
                  v-if="lineCommentText(item)"
                  type="button"
                  class="link-btn"
                  @click="openLineCommentViewer(item)"
                >
                  {{ t('courseRegistration.approval.lineCommentDetail') }}
                </button>
                <span v-else class="decision-comment-empty">{{
                  t('courseRegistration.approval.lineCommentEmpty')
                }}</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="field-grid field-grid--after-table">
        <template v-if="showDropCreditSummary">
          <div class="field-item">
            <div class="field-label">{{ t('courseRegistration.student.fieldDropTotalCredits') }}</div>
            <div class="field-value">{{ dropCreditBreakdown.total }}</div>
          </div>
          <div class="field-item">
            <div class="field-label">{{ t('courseRegistration.student.fieldDropMandatoryCredits') }}</div>
            <div class="field-value">{{ dropCreditBreakdown.mandatory }}</div>
          </div>
          <div class="field-item">
            <div class="field-label">{{ t('courseRegistration.student.fieldDropMeCredits') }}</div>
            <div class="field-value">{{ dropCreditBreakdown.me }}</div>
          </div>
          <div class="field-item">
            <div class="field-label">{{ t('courseRegistration.student.fieldDropGeCredits') }}</div>
            <div class="field-value">{{ dropCreditBreakdown.ge }}</div>
          </div>
        </template>
        <div class="field-item">
          <div class="field-label">{{ t('courseRegistration.student.dropReason') }}</div>
          <div class="field-value">{{ dash(app.dropReason || app.reason) }}</div>
        </div>
      </div>
    </section>

    <section v-if="sections.showII && addRows.length" class="detail-section">
      <div class="section-bar">{{ sectionBars.add }}</div>
      <div class="lines-table-wrap" :class="{ 'lines-table-wrap--with-decision': showLineDecisionColumn }">
        <table class="lines-table" :class="{ 'lines-table--with-decision': showLineDecisionColumn }">
          <thead>
            <tr>
              <th class="col-index">{{ t('common.serialNo') }}</th>
              <th class="col-code">{{ t('courseRegistration.courses.code') }}</th>
              <th class="col-name">{{ t('courseRegistration.courses.name') }}</th>
              <th class="col-group">{{ t('courseRegistration.student.fieldGroupNo') }}</th>
              <th class="col-credits">{{ t('courseRegistration.courses.credits') }}</th>
              <th class="col-type">{{ t('courseRegistration.courses.type') }}</th>
              <th class="col-week">{{ t('courseRegistration.student.fieldWeekRange') }}</th>
              <th class="col-time">{{ t('courseRegistration.student.fieldClassTimeVenue') }}</th>
              <th class="col-lecturer">{{ t('courseRegistration.student.fieldLecturers') }}</th>
              <th v-if="showLineDecisionColumn" class="col-decision">
                {{ t('courseRegistration.approval.lineDecision') }}
              </th>
              <th v-if="showLineDecisionColumn" class="col-line-comment">
                {{ t('courseRegistration.approval.lineCommentColumn') }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(item, ai) in addRows" :key="addDropLineKey(item) || 'add-' + ai">
              <td class="col-index">{{ ai + 1 }}</td>
              <td class="col-code" :title="addRowCode(item)">{{ addRowCode(item) }}</td>
              <td class="col-name" :title="addRowName(item)">{{ addRowName(item) }}</td>
              <td class="col-group" :title="addRowSection(item)">{{ addRowSection(item) }}</td>
              <td class="col-credits">{{ addRowCredits(item) }}</td>
              <td class="col-type" :title="addRowType(item)">{{ addRowType(item) }}</td>
              <td class="col-week" :title="addRowWeek(item)">{{ addRowWeek(item) }}</td>
              <td class="cr-time-venue col-time" :title="timeVenueTitle(addRowTime(item))">
                <template v-if="timeVenueLines(addRowTime(item)).length">
                  <div
                    v-for="(tv, li) in timeVenueLines(addRowTime(item))"
                    :key="li"
                    class="cr-time-venue-line"
                    :title="tv"
                  >
                    {{ tv }}
                  </div>
                </template>
                <template v-else>{{ addRowTime(item) }}</template>
              </td>
              <td class="col-lecturer" :title="addRowLecturer(item)">{{ addRowLecturer(item) }}</td>
              <td v-if="showLineDecisionColumn" class="col-decision">
                <span class="decision-capsule" :class="lineDecisionCapsuleClass(item)">{{
                  lineDecisionLabel(item)
                }}</span>
              </td>
              <td v-if="showLineDecisionColumn" class="col-line-comment">
                <button
                  v-if="lineCommentText(item)"
                  type="button"
                  class="link-btn"
                  @click="openLineCommentViewer(item)"
                >
                  {{ t('courseRegistration.approval.lineCommentDetail') }}
                </button>
                <span v-else class="decision-comment-empty">{{
                  t('courseRegistration.approval.lineCommentEmpty')
                }}</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="field-grid field-grid--after-table">
        <div class="field-item">
          <div class="field-label">{{ t('courseRegistration.student.fieldAddTotalCredits') }}</div>
          <div class="field-value">{{ dash(addTotalCreditsDisplay) }}</div>
        </div>
        <!-- 增量 ca：无超出时不展示学期/毕业超出 -->
        <div v-if="showDetailTermExcessField" class="field-item">
          <div class="field-label">{{ t('courseRegistration.student.fieldTermExcessCredits') }}</div>
          <div class="field-value">{{ dash(termExcessCreditsDisplay) }}</div>
        </div>
        <div v-if="showDetailGradExcessField" class="field-item">
          <div class="field-label">{{ t('courseRegistration.student.fieldGradExcessCredits') }}</div>
          <div class="field-value">{{ dash(gradExcessCreditsDisplay) }}</div>
        </div>
        <div class="field-item field-item--full">
          <div class="field-label">{{ t('courseRegistration.student.addNotesLabel') }}</div>
          <div class="field-value">{{ dash(app.addNotes) }}</div>
        </div>
      </div>
    </section>

    <section v-if="sections.showIV && retakeRows.length" class="detail-section">
      <div class="section-bar">{{ sectionBars.retake }}</div>
      <div class="lines-table-wrap" :class="{ 'lines-table-wrap--with-decision': showLineDecisionColumn }">
        <table class="lines-table" :class="{ 'lines-table--with-decision': showLineDecisionColumn }">
          <thead>
            <tr>
              <th class="col-index">{{ t('common.serialNo') }}</th>
              <th class="col-code">{{ t('courseRegistration.courses.code') }}</th>
              <th class="col-name">{{ t('courseRegistration.courses.name') }}</th>
              <th class="col-credits">{{ t('courseRegistration.courses.credits') }}</th>
              <th class="col-week">{{ t('courseRegistration.student.fieldWeekRange') }}</th>
              <th class="col-time">{{ t('courseRegistration.student.fieldClassTimeVenue') }}</th>
              <th class="col-type">{{ t('courseRegistration.courses.type') }}</th>
              <th class="col-lecturer">{{ t('courseRegistration.student.fieldLecturers') }}</th>
              <th class="col-retake-original">{{ t('courseRegistration.student.retakeOriginalCourse') }}</th>
              <th class="col-retake-same">{{ t('courseRegistration.student.retakeStudyMode') }}</th>
              <th class="col-prev-grades">{{ t('courseRegistration.student.previousCourseGrades') }}</th>
              <th v-if="showLineDecisionColumn" class="col-decision">
                {{ t('courseRegistration.approval.lineDecision') }}
              </th>
              <th v-if="showLineDecisionColumn" class="col-line-comment">
                {{ t('courseRegistration.approval.lineCommentColumn') }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(item, ri) in retakeRows" :key="addDropLineKey(item) || 'retake-' + ri">
              <td class="col-index">{{ ri + 1 }}</td>
              <td class="col-code" :title="retakeRowCode(item)">{{ retakeRowCode(item) }}</td>
              <td class="col-name" :title="retakeRowName(item)">{{ retakeRowName(item) }}</td>
              <td class="col-credits">{{ retakeRowCredits(item) }}</td>
              <td class="col-week" :title="retakeRowWeek(item)">{{ retakeRowWeek(item) }}</td>
              <td class="cr-time-venue col-time" :title="timeVenueTitle(retakeRowTime(item))">
                <template v-if="timeVenueLines(retakeRowTime(item)).length">
                  <div
                    v-for="(tv, li) in timeVenueLines(retakeRowTime(item))"
                    :key="li"
                    class="cr-time-venue-line"
                    :title="tv"
                  >
                    {{ tv }}
                  </div>
                </template>
                <template v-else>{{ retakeRowTime(item) }}</template>
              </td>
              <td class="col-type" :title="retakeRowType(item)">{{ retakeRowType(item) }}</td>
              <td class="col-lecturer" :title="retakeRowLecturer(item)">{{ retakeRowLecturer(item) }}</td>
              <td
                class="col-retake-original"
                :title="retakeRowOriginalCourse(item)"
              >
                {{ retakeRowOriginalCourse(item) }}
              </td>
              <td class="col-retake-same" :title="retakeRowStudyModeLabel(item)">
                {{ retakeRowStudyModeLabel(item) }}
              </td>
              <td
                class="col-prev-grades"
                :title="retakeRowPreviousGrades(item) || ''"
              >
                <span v-if="retakeRowPreviousGrades(item)" class="prev-grades-ellipsis">
                  {{ retakeRowPreviousGrades(item).replace(/\n/g, ' · ') }}
                </span>
                <template v-else>—</template>
              </td>
              <td v-if="showLineDecisionColumn" class="col-decision">
                <span class="decision-capsule" :class="lineDecisionCapsuleClass(item)">{{
                  lineDecisionLabel(item)
                }}</span>
              </td>
              <td v-if="showLineDecisionColumn" class="col-line-comment">
                <button
                  v-if="lineCommentText(item)"
                  type="button"
                  class="link-btn"
                  @click="openLineCommentViewer(item)"
                >
                  {{ t('courseRegistration.approval.lineCommentDetail') }}
                </button>
                <span v-else class="decision-comment-empty">{{
                  t('courseRegistration.approval.lineCommentEmpty')
                }}</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="field-grid field-grid--after-table">
        <div class="field-item">
          <div class="field-label">{{ t('courseRegistration.student.retakeTypeLabel') }}</div>
          <div class="field-value">{{ retakeTypeLabel(app.retakeType) }}</div>
        </div>
        <div class="field-item">
          <div class="field-label">
            {{ t('courseRegistration.student.fieldRetakeTotalCreditsBillable') }}
          </div>
          <div class="field-value">{{ dash(retakeTotalCreditsDisplay) }}</div>
        </div>
        <div class="field-item field-item--full">
          <div class="field-label">{{ t('courseRegistration.student.retakeNotesLabel') }}</div>
          <div class="field-value">{{ dash(retakeNotesDisplay) }}</div>
        </div>
      </div>
    </section>

    <section v-if="hasFeeBoxContent" class="detail-section">
      <div class="section-bar">{{ t('courseRegistration.student.feeEstimateTitle') }}</div>
      <div class="fee-box detail-fee-box">
        <ul class="fee-list">
          <li class="fee-list-block">
            <div class="fee-list-label">
              {{ t('courseRegistration.student.feeBoxAddFee') }}:
              <template v-if="!feeBoxAddDetailLines.length">
                {{ formatAmountRmb(feeBoxAddAmount) }}
              </template>
            </div>
            <ul v-if="feeBoxAddDetailLines.length" class="fee-process-list">
              <li v-for="(text, idx) in feeBoxAddDetailLines" :key="`detail-add-${idx}`">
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
              <li v-for="(text, idx) in feeBoxRetakeDetailLines" :key="`detail-retake-${idx}`">
                {{ text }}
              </li>
            </ul>
          </li>
          <li class="fee-list-sst fee-list-block">
            <div class="fee-list-label fee-list-sst-row">
              <span>{{ t('courseRegistration.student.feeBoxSstFee') }}:</span>
              <span v-if="!feeBoxSstProcessText">{{ sstAmountText() }}</span>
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
          <strong>{{ feeAmountText() }}</strong>
        </p>
      </div>
      <div v-if="app.paymentDueAt" class="field-grid field-grid--after-fee">
        <div class="field-item">
          <div class="field-label">{{ t('courseRegistration.student.paymentDueAt') }}</div>
          <div class="field-value">{{ app.paymentDueAt }}</div>
        </div>
      </div>
    </section>

    <!-- 重修说明已并入 SECTION IV；此处不再单独挂「加课说明」到重修单 -->

    <!-- 增量 be/bg：整单附件材料（声明前；空也展示；标题无 SECTION 前缀） -->
    <section v-if="showAttachmentsSection" class="detail-section">
      <div class="section-bar">{{ t('courseRegistration.student.sectionLabelAttachments') }}</div>
      <div class="attachment-panel">
        <div class="attachment-header">
          <label class="attachment-label">
            {{ t('courseRegistration.student.dropAttachment') }}
            <span class="optional">（{{ t('courseRegistration.student.dropAttachmentOptional') }}）</span>
            <span v-if="app.dropChannel === 'special'" class="required">*</span>
          </label>
        </div>
        <ul v-if="attachmentFiles.length" class="detail-attach-list">
          <li
            v-for="(file, idx) in attachmentFiles"
            :key="`attachments-${file.fileName}-${idx}`"
            class="detail-attach-item"
          >
            <AttachmentPreviewTrigger
              :file-name="file.fileName"
              :file-meta="file"
              :download-label="file.fileName"
              :show-download="true"
            />
            <span v-if="formatAttachSize(file.size)" class="detail-attach-size">
              {{ formatAttachSize(file.size) }}
            </span>
          </li>
        </ul>
        <div v-else class="attachment-file-row">
          <span>{{ t('courseRegistration.approval.attachmentNone') }}</span>
        </div>
      </div>
    </section>

    <section class="detail-section">
      <div class="section-bar">{{ sectionBars.declaration }}</div>
      <div class="declaration-box">
        <p class="declaration-extra">{{ t(declarationExtraKey) }}</p>
        <p class="declaration-text">{{ t('courseRegistration.student.declarationText') }}</p>
        <label class="checkbox-row">
          <input type="checkbox" :checked="app.declarationAgreed !== false" disabled />
          <span>{{ t('courseRegistration.student.declarationAgree') }}</span>
        </label>
      </div>
    </section>
  </div>

  <Teleport to="body">
    <div
      v-if="lineCommentViewerVisible"
      class="line-comment-viewer-overlay"
      @click="closeLineCommentViewer"
    >
      <div
        class="line-comment-viewer-panel"
        role="dialog"
        aria-modal="true"
        @click.stop
      >
        <div class="line-comment-viewer-header">
          <h3 class="line-comment-viewer-title">
            {{ t('courseRegistration.approval.lineCommentModalTitle') }}
          </h3>
          <button
            type="button"
            class="line-comment-viewer-close"
            :aria-label="t('common.close')"
            @click="closeLineCommentViewer"
          >
            ×
          </button>
        </div>
        <div class="line-comment-viewer-body">
          <p class="line-comment-viewer-text">{{ lineCommentViewerText }}</p>
        </div>
        <div class="line-comment-viewer-footer">
          <button type="button" class="btn btn-primary" @click="closeLineCommentViewer">
            {{ t('common.close') }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.adddrop-detail-body {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.detail-section {
  margin: 0;
}

.section-bar {
  margin: 0 0 12px;
  padding: 8px 12px;
  background: #f3f4f6;
  border-radius: 4px;
  font-size: 15px;
  font-weight: 700;
  color: #1f2937;
}

.field-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px 20px;
  margin-bottom: 12px;
}

.field-grid--after-table {
  margin-top: 14px;
  margin-bottom: 0;
}

.field-grid--single {
  grid-template-columns: 1fr;
}

.field-item--full {
  grid-column: 1 / -1;
}

.field-label {
  margin-bottom: 4px;
  font-size: 12px;
  color: #6b7280;
}

.field-value {
  font-size: 14px;
  color: #111827;
  word-break: break-word;
  line-height: 1.45;
}

.field-value--pre {
  white-space: pre-line;
}

.type-tag {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 4px;
  font-size: 12px;
  font-weight: 500;
}
.type-add { background: #dbeafe; color: #1d4ed8; }
.type-drop { background: #fee2e2; color: #b91c1c; }
.type-retake { background: #fef3c7; color: #b45309; }
.type-replace { background: #e0e7ff; color: #4338ca; }
.type-adddrop { background: #e0e7ff; color: #3730a3; }
.type-retakedrop { background: #ffedd5; color: #c2410c; }

.detail-attach-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.detail-attach-item {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}

.detail-attach-size {
  font-size: 12px;
  color: #6b7280;
  font-variant-numeric: tabular-nums;
}

.lines-table-wrap {
  overflow-x: hidden;
  border: 1px solid #e5e7eb;
  border-radius: 6px;
}

/* 增量 do：含操作/意见列时允许轻微横滑，避免末列互压 */
.lines-table-wrap--with-decision {
  overflow-x: auto;
}

/* 有决策列时给表硬底宽，min-width 列才生效，否则 fixed+100% 仍挤叠 */
.lines-table--with-decision {
  min-width: 1180px;
}

.lines-table {
  width: 100%;
  table-layout: fixed;
  border-collapse: collapse;
  font-size: 12px;
}

.lines-table th,
.lines-table td {
  padding: 5px 6px;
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
}

.lines-table th.col-type {
  overflow: visible;
  text-overflow: clip;
  min-width: 5.5em;
}

.lines-table tbody tr:last-child td {
  border-bottom: none;
}

.lines-table .col-index {
  width: 3em;
  text-align: center;
  font-variant-numeric: tabular-nums;
  color: #6b7280;
}

.lines-table .col-code {
  width: 9%;
}

/* 修读方式：全文展示，禁 ellipsis */
.lines-table .col-retake-same {
  width: 12%;
  min-width: 7.5em;
  white-space: nowrap;
  text-align: center;
  overflow: visible;
  text-overflow: clip;
}

.lines-table .col-name {
  width: 14%;
}

.lines-table .col-group {
  width: 11%;
}

.lines-table .col-credits {
  width: 6%;
}

.lines-table .col-type {
  width: 9%;
  min-width: 5.5em;
}

.lines-table .col-week {
  width: 8%;
}

/* 增量 dn：略收时间列，给「是否需要退费」腾位，避免 fixed+overflow 裁末列 */
.lines-table .col-time {
  width: 26%;
}

.lines-table .col-retake-original {
  width: 16%;
  min-width: 9em;
  white-space: normal;
  line-height: 1.35;
  overflow: visible;
  text-overflow: clip;
  word-break: break-word;
}

.lines-table .col-prev-grades {
  width: 9em;
  min-width: 8em;
  max-width: 11em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  line-height: 1.35;
  font-size: 12px;
  color: #374151;
  padding-left: 8px;
  padding-right: 8px;
}

.lines-table .prev-grades-ellipsis {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 任课教师：加宽左移，尽量全文少缩写；增量 dn：略收以腾退费列 */
.lines-table .col-lecturer {
  width: 11%;
  min-width: 7em;
  max-width: none;
  white-space: normal;
  overflow: visible;
  text-overflow: clip;
  text-align: left;
  word-break: break-word;
}

/**
 * 是否需要退费（增量 dn / do）
 * dn：固定最小宽防裁没；do：禁 overflow:visible 外溢叠「操作」；min-width 够六字表头
 */
.lines-table .col-refund-need {
  width: 9%;
  min-width: 8.5em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-variant-numeric: tabular-nums;
}

/* 表头六字尽量完整，不缩成省略号叠邻列 */
.lines-table th.col-refund-need {
  overflow: hidden;
  text-overflow: clip;
  white-space: nowrap;
}

.lines-table .col-decision {
  width: 7.5em;
  min-width: 7em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: clip;
  padding-right: 10px;
}

.lines-table .col-line-comment {
  width: 7em;
  min-width: 6em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: clip;
  /* 与决策列拉开间距 */
  padding-left: 12px;
}

/**
 * 增量 do：有行级操作列时再收时间/教师，给退费+操作+意见腾位
 */
.lines-table--with-decision .col-time {
  width: 20%;
}

.lines-table--with-decision .col-lecturer {
  width: 8%;
  min-width: 5.5em;
}

.lines-table--with-decision .col-refund-need {
  width: 8.5em;
  min-width: 8.5em;
}

/* 详情操作列：通过/不通过/驳回彩色胶囊 */
.decision-capsule {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}

.decision-capsule--approved {
  background: #dcfce7;
  color: #15803d;
}

.decision-capsule--rejected {
  background: #fee2e2;
  color: #b91c1c;
}

.decision-capsule--update-required {
  background: #ffedd5;
  color: #c2410c;
}

.decision-capsule--pending {
  background: #fef3c7;
  color: #b45309;
}

/* 增量 ce：学生重提取消行 */
.decision-capsule--cancelled {
  background: #f3f4f6;
  color: #6b7280;
}

.decision-comment-empty {
  color: #9ca3af;
}

.link-btn {
  padding: 0;
  border: none;
  background: none;
  color: #2563eb;
  font-size: inherit;
  cursor: pointer;
}

.link-btn:hover {
  text-decoration: underline;
}

.line-comment-viewer-overlay {
  position: fixed;
  inset: 0;
  z-index: 1600;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgba(0, 0, 0, 0.45);
}

.line-comment-viewer-panel {
  width: 100%;
  max-width: 480px;
  background: #fff;
  border-radius: 8px;
  box-shadow: 0 20px 40px rgba(0, 0, 0, 0.15);
  overflow: hidden;
}

.line-comment-viewer-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  border-bottom: 1px solid #f0f0f0;
  background: #fafafa;
}

.line-comment-viewer-title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  color: #111827;
}

.line-comment-viewer-close {
  width: 28px;
  height: 28px;
  border: none;
  background: none;
  font-size: 20px;
  color: #6b7280;
  cursor: pointer;
}

.line-comment-viewer-body {
  padding: 16px;
}

.line-comment-viewer-text {
  margin: 0;
  font-size: 14px;
  line-height: 1.5;
  color: #111827;
  white-space: pre-wrap;
  word-break: break-word;
}

.line-comment-viewer-footer {
  display: flex;
  justify-content: flex-end;
  padding: 12px 16px;
  border-top: 1px solid #f0f0f0;
}

.btn {
  height: 32px;
  padding: 0 16px;
  border-radius: 6px;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
}

.btn-primary {
  background: #2563eb;
  color: #fff;
  border: 1px solid #2563eb;
}

.cr-time-venue {
  line-height: 1.3;
  white-space: nowrap;
  overflow: hidden;
}

.cr-time-venue-line {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.cr-time-venue-line + .cr-time-venue-line {
  margin-top: 1px;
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
  gap: 10px;
  font-size: 13px;
  color: #111827;
  flex-wrap: nowrap;
  /* 增量 cw：勾选与文案垂直居中、间距略松 */
  min-height: 22px;
}

.checkbox-row input {
  flex-shrink: 0;
  margin: 0;
  width: 16px;
  height: 16px;
  appearance: none;
  -webkit-appearance: none;
  border: 1px solid #d1d5db;
  border-radius: 3px;
  background: #fff;
  cursor: default;
  opacity: 1;
  position: relative;
}

.checkbox-row input:checked {
  background: #2563eb;
  border-color: #2563eb;
}

.checkbox-row input:checked::after {
  content: '';
  position: absolute;
  left: 4.5px;
  top: 1.5px;
  width: 4px;
  height: 8px;
  border: solid #fff;
  border-width: 0 2px 2px 0;
  transform: rotate(45deg);
}

.checkbox-row span {
  font-weight: 600;
  line-height: 1.4;
}

.attachment-panel {
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  padding: 12px 16px;
  background: #fff;
}

.attachment-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
  margin-bottom: 10px;
}

.attachment-label {
  font-size: 14px;
  font-weight: 600;
  color: #111827;
}

.required {
  color: #dc2626;
  margin-left: 2px;
}

.attachment-file-row {
  min-height: 28px;
}

.btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 12px;
  border-radius: 6px;
  font-size: 13px;
  cursor: pointer;
  border: 1px solid transparent;
  background: #fff;
}

.btn-outline {
  border-color: #d1d5db;
  color: #374151;
}

.whitelist-credit-hint {
  margin-bottom: 12px;
}

.detail-fee-box {
  margin: 0;
  padding: 12px 16px;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
}

.detail-fee-box .fee-list {
  margin: 0;
  padding-left: 18px;
  font-size: 13px;
  color: #475569;
  line-height: 1.5;
}

.detail-fee-box .fee-list-block {
  list-style: disc;
  margin-bottom: 4px;
}

.detail-fee-box .fee-process-list {
  margin: 4px 0 0;
  padding-left: 0;
  list-style: none;
  color: #64748b;
  font-size: 12px;
  line-height: 1.45;
}

.detail-fee-box .fee-list-sst {
  list-style: disc;
}

.detail-fee-box .fee-list-sst-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.detail-fee-box .tip-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  border: 1px solid #94a3b8;
  color: #64748b;
  font-size: 10px;
  line-height: 1;
  cursor: help;
}

.detail-fee-box .fee-total {
  margin: 8px 0 0;
  font-size: 14px;
  color: #0f172a;
}

.field-grid--after-fee {
  margin-top: 12px;
}

.detail-credit-overview {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.detail-credit-strip {
  width: 100%;
}

/* 详情：表头尽量单行、略缩小字号 */
.detail-credit-strip--compact :deep(.cr-r1-credit-card-label) {
  font-size: 11px;
  white-space: nowrap;
  line-height: 1.25;
  padding: 4px 2px;
}

.detail-credit-strip--compact :deep(.cr-r1-credit-card-value) {
  font-size: 16px;
  padding: 8px 4px;
}

@media (max-width: 720px) {
  .field-grid {
    grid-template-columns: 1fr;
  }

  .detail-credit-strip--compact :deep(.cr-r1-credit-card-label) {
    white-space: normal;
    font-size: 10px;
  }
}
</style>

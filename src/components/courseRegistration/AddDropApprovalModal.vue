<script setup>
import { ref, watch, computed, nextTick, onBeforeUnmount } from 'vue'
import { useAppI18n } from '../../composables/useAppI18n.js'
import ConfirmDialog from '../common/ConfirmDialog.vue'
import {
  approvalActionOptions,
  commonApprovalComments,
  validateApprovalForm,
} from '../../data/movementApprovalEngine.js'
import { getApprovalActionLabel } from '../../utils/approvalActionLabels.js'
import {
  addDropApprovalLineKey,
  approvalDecisionCountsTowardCreditStrip,
  buildApprovalDecisionTermCreditStrip,
  buildFixedSituationCatchUpFromApplication,
  hasRejectedOrReturnedDropDecision,
  normalizeAddDropLineAction,
  summarizeApprovalCatchUpSoftExcess,
  summarizeApprovalDropRejectScheduleConflicts,
  summarizeApprovalStripCreditViolations,
  validateApprovalLineDecisionsMap,
} from '../../data/courseRegistration/addDropMultiItems.js'
import { saveAddDropApprovalDraft } from '../../data/courseRegistration/addDropApprovalQueue.js'
import {
  addDropTypeLabelKey,
  addDropLineActionTagClass,
} from '../../data/courseRegistration/addDropTypeDisplay.js'
import { formatCourseSectionName } from '../../utils/courseSectionDisplay.js'
import { displayClassTimeVenueFromFields } from '../../data/courseRegistration/sectionScheduleFields.js'
import {
  resolveCourseDisplayName,
  getCourseById,
  getCourseByCode,
} from '../../data/courseRegistration/selectableCourses.js'
import { formatUnifiedCourseCategoryFromLine } from '../../data/courseRegistration/unifiedCourseCategory.js'
import {
  buildAddDropApplicationSchedulePreview,
  listMyResultCourses,
  buildSchedulePreviewFooterCombinedTip,
  listSchedulePreviewFooterTipItems,
} from '../../data/courseRegistration/studentMyResultCourses.js'
import { getCurrentStudent } from '../../data/mockCurrentStudent.js'
import { formatSchedulePersonLine } from '../../utils/formatSchedulePersonLine.js'
import AddDropTermCreditStrip from './AddDropTermCreditStrip.vue'
import AttachmentPreviewTrigger from '../common/AttachmentPreviewTrigger.vue'
/** @deprecated 增量 cd：底栏课程预览抽屉下线，保留 import 避免旧引用断裂 */
import ApplicationDetailDrawer from '../common/ApplicationDetailDrawer.vue'
import StudentSchedulePreviewPanel from './StudentSchedulePreviewPanel.vue'
import {
  resolveRetakeStudyModeKey,
  studyModeLabel,
} from '../../data/courseRegistration/studyMode.js'
import { resolveDropRefundNeedText } from '../../data/courseRegistration/addDropPaidRetakeRefund.js'

const props = defineProps({
  visible: Boolean,
  approvalStage: { type: String, default: 'Academic Coordinator' },
  targetCount: { type: Number, default: 1 },
  /** 是否展示「生成账单」（有费用场景） */
  showGenerateBill: { type: Boolean, default: true },
  /** 单条审批时传入申请，用于课程汇总与操作列；批量不传 */
  application: { type: Object, default: null },
})

const emit = defineEmits(['close', 'confirm'])

const { t, tr, isZh } = useAppI18n()
const timeLocale = computed(() => (isZh.value ? 'zh' : 'en'))

const selectedAction = ref('')
const comments = ref('')
const showPresets = ref(false)
const presetBtnRef = ref(null)
const presetListStyle = ref({})
const formError = ref('')
const submitConfirmVisible = ref(false)
const pendingPayload = ref(null)
/** @type {import('vue').Ref<Record<string, 'approved' | 'rejected' | 'update_required' | 'pending' | 'cancelled'>>} */
const lineDecisionsMap = ref({})
/** 每行评价意见（与 lineDecisionsMap 同 key） */
/** @type {import('vue').Ref<Record<string, string>>} */
const lineCommentsMap = ref({})
/** @type {import('vue').Ref<Record<string, boolean>>} */
const selectedKeysMap = ref({})
/** 行级意见二级弹层 */
const commentEditorVisible = ref(false)
const commentEditorKey = ref('')
const draftLineComment = ref('')
/** 增量 ay：锁定行打开意见时只读 */
const commentEditorReadonly = ref(false)
/** 打开时行决策/意见快照；取消有改动才问存草稿 */
const approvalBaselineSnapshot = ref('')
const draftSavePromptVisible = ref(false)
/** 门控拦截后强制重绑 radio，避免原生选中与 map 不一致 */
const decisionRadioSyncKey = ref(0)
/**
 * 增量 ay：打开时已是通过/不通过的行锁定（key → true）
 * @type {import('vue').Ref<Record<string, boolean>>}
 */
const lockedDecisionKeys = ref({})

const LINE_ACTION_OPTIONS = [
  { value: 'approved', labelKey: 'approvalModal.action.approved' },
  { value: 'rejected', labelKey: 'approvalModal.action.rejected' },
  { value: 'update_required', labelKey: 'approvalModal.action.updateRequired' },
]

const summaryItems = computed(() => {
  if (props.targetCount > 1) return []
  return props.application?.items || []
})

const showLineOps = computed(() => summaryItems.value.length > 0)

/**
 * 顶部学分要求：通过+待定计入；不通过/驳回不计
 * 增量 ap：显式读出每个决策值 + 同步键，保证点选后矩阵必刷新
 */
const liveTermCreditStrip = computed(() => {
  if (!showLineOps.value || !props.application) return null
  const decisions = lineDecisionsMap.value
  void decisionRadioSyncKey.value
  // 逐键读取，避免仅依赖对象引用时漏触发
  const snapshot = {}
  for (const key of Object.keys(decisions || {})) {
    snapshot[key] = decisions[key]
  }
  return buildApprovalDecisionTermCreditStrip(props.application, snapshot)
})

/** 蓝底 tip：申请基线固定落下，不随行决策变（增量 ah：矩阵未修行跟 live strip） */
const situationCatchUpDisplay = computed(() =>
  props.application ? buildFixedSituationCatchUpFromApplication(props.application) : null,
)

/** 增量 bf：单条审批展示学生附件材料（空也展示） */
const showAttachmentsSection = computed(
  () => Boolean(props.application) && props.targetCount <= 1,
)

/** 增量 bg：附件节标题仅「附件材料」，无 SECTION 前缀 */
const attachmentSectionTitle = computed(() =>
  t('courseRegistration.student.sectionLabelAttachments'),
)

/** 规范化附件列表（{ fileName, size }） */
const attachmentFiles = computed(() => {
  const list = Array.isArray(props.application?.attachments) ? props.application.attachments : []
  return list
    .filter((f) => f?.name)
    .map((f) => ({ fileName: f.name, size: Number(f.size) || 0 }))
})

/**
 * 格式化附件大小
 * @param {number} bytes
 */
function formatAttachSize(bytes) {
  const n = Number(bytes) || 0
  if (n <= 0) return ''
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(2)} MB`
}

/**
 * @deprecated 增量 cd：底栏课程预览抽屉已下线，课表改左栏内嵌；保留变量避免旧逻辑报错
 */
const schedulePreviewVisible = ref(false)

/** 增量 cn：默认左约 41%，右栏更宽以摊开图示2全列 */
const SPLIT_LEFT_DEFAULT_PERCENT = 41
const SPLIT_LEFT_MIN_PERCENT = 34
const SPLIT_LEFT_MAX_PERCENT = 52
const splitRootRef = ref(null)
const leftWidthPercent = ref(SPLIT_LEFT_DEFAULT_PERCENT)
const isSplitDragging = ref(false)
/** 增量 dp：左栏课表信息区是否收起 */
const leftPaneCollapsed = ref(false)
/** 收起前记住的左栏宽度，展开时还原 */
const leftWidthBeforeCollapse = ref(SPLIT_LEFT_DEFAULT_PERCENT)
/** 拖拽过程中挂在 window 上的监听 */
let splitPointerMoveHandler = null
let splitPointerUpHandler = null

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

/** 仅移除 window 上的分栏拖拽监听 */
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
 * 键盘微调左栏宽度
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
  }
}

/**
 * 按当前行决策取预览有效行（通过/待定计入；不通过/驳回不计）
 * @param {'Drop'|'Add'|'Retake'} action
 */
function approvalPreviewLinesByAction(action) {
  const items = summaryItems.value || []
  const decisions = lineDecisionsMap.value || {}
  void decisionRadioSyncKey.value
  return items.filter((item, idx) => {
    if (normalizeAddDropLineAction(item?.action) !== action) return false
    const key = itemKey(item, idx)
    const decision = decisions[key] || item?.lineDecision || 'pending'
    return approvalDecisionCountsTowardCreditStrip(decision)
  })
}

/** 审批课表投影：跟当前 radio（左栏内嵌；原抽屉同源） */
const approvalSchedulePreviewSlots = computed(() => {
  if (!props.application) {
    return buildAddDropApplicationSchedulePreview({
      baseCourses: listMyResultCourses(),
      locale: isZh.value ? 'zh' : 'en',
    })
  }
  const dropCourses = approvalPreviewLinesByAction('Drop')
  const addCourses = approvalPreviewLinesByAction('Add')
  const retakeCourses = approvalPreviewLinesByAction('Retake')
  return buildAddDropApplicationSchedulePreview({
    baseCourses: listMyResultCourses(props.application.studentId),
    dropCourses,
    addCourses,
    retakeCourses,
    locale: isZh.value ? 'zh' : 'en',
  })
})

/**
 * @deprecated 增量 cd：抽屉已下线；保留学号姓名行计算供旧引用
 */
const approvalSchedulePersonLine = computed(() => {
  const app = props.application
  if (app?.studentId || app?.studentName) {
    return formatSchedulePersonLine(app.studentId || '', app.studentName || '')
  }
  const student = getCurrentStudent()
  const basic = student?.basicInfo || {}
  return formatSchedulePersonLine(
    basic.studentId,
    basic.fullName || basic.chineseName || '',
  )
})

/**
 * @deprecated 增量 cs：改为 approvalScheduleFooterTipItems 框内序号分条；保留以免旧引用
 * 增量 cr：左栏/抽屉课表底合并 tip（无排课若有 + 免责），对齐学生申请
 * @returns {string}
 */
const approvalScheduleFooterCombinedTipText = computed(() =>
  buildSchedulePreviewFooterCombinedTip(props.application?.studentId, t, isZh.value),
)

/**
 * 增量 cs：课表底栏 tip 条目（有无排课则两条，否则仅免责）
 * @returns {string[]}
 */
const approvalScheduleFooterTipItems = computed(() =>
  listSchedulePreviewFooterTipItems(props.application?.studentId, t, isZh.value),
)

/**
 * @deprecated 增量 cd：底栏「课程预览」已取消，课表改左栏内嵌
 */
function openSchedulePreview() {
  // 不再打开抽屉
  schedulePreviewVisible.value = false
}

/**
 * 审批行「修读方式」：加/退=正常；重修=同课号/同课程组
 * @param {object} item 申请行
 * @returns {string}
 */
function itemStudyModeLabel(item) {
  const action = normalizeAddDropLineAction(item?.action)
  if (action === 'Retake') {
    const original = String(item?.replacesCourseCode || item?.originalCourseCode || '').trim()
    const key = resolveRetakeStudyModeKey(item?.courseCode, original || item?.courseCode)
    return studyModeLabel(key, t)
  }
  return studyModeLabel('normal', t)
}

/**
 * GE/ME 超「学期要求+因修未修」→ 确认置灰 + 左侧提示
 * 与学生申请硬拦同源；条上相对学期要求发红不单独阻断
 */
const creditGate = computed(() =>
  summarizeApprovalStripCreditViolations(
    liveTermCreditStrip.value,
    situationCatchUpDisplay.value,
  ),
)

const creditGateBlocked = computed(() => Boolean(showLineOps.value && creditGate.value.blocked))

const creditGateHint = computed(() => {
  if (!creditGateBlocked.value) return ''
  const labelMap = {
    geTerm: t('courseRegistration.approval.creditLabelGeTerm'),
    meTerm: t('courseRegistration.approval.creditLabelMeTerm'),
  }
  const labels = creditGate.value.keys.map((k) => labelMap[k] || k).join('、')
  return t('courseRegistration.approval.creditOverRequirementHint', { labels })
})

/**
 * 增量 ar/bh：否/驳退课后已选 > 学期+因修（含必修）→ 左下角软提示（不禁选）
 * 与冲突提示同源：按 itemKey 快照 live 决策
 */
const dropRejectCatchUpSoftHint = computed(() => {
  if (!showLineOps.value || !props.application) return ''
  void decisionRadioSyncKey.value
  const live = lineDecisionsMap.value || {}
  /** @type {Record<string, string>} */
  const decisions = {}
  for (const [idx, item] of summaryItems.value.entries()) {
    const key = itemKey(item, idx)
    decisions[key] = live[key] || 'pending'
  }
  if (!hasRejectedOrReturnedDropDecision(props.application, decisions)) return ''
  const soft = summarizeApprovalCatchUpSoftExcess(
    liveTermCreditStrip.value,
    situationCatchUpDisplay.value,
  )
  if (!soft.over) return ''
  return t('courseRegistration.approval.dropRejectAffectsAddRetakeHint')
})

/**
 * 增量 bd/bh：不同意退课（仅 rejected）恢复后与加/重修时段冲突 → 左下提示
 * 按当前弹窗 itemKey 快照 live 决策，避免回落申请 items 陈旧 lineDecision
 */
const dropRejectScheduleConflictHint = computed(() => {
  if (!showLineOps.value || !props.application) return ''
  void decisionRadioSyncKey.value
  const live = lineDecisionsMap.value || {}
  /** @type {Record<string, string>} */
  const decisions = {}
  for (const [idx, item] of summaryItems.value.entries()) {
    const key = itemKey(item, idx)
    // 逐键读取，保证跟手
    decisions[key] = live[key] || 'pending'
  }
  // 增量 bj：传入锁定行，退课已锁时话术以加课/重修为问题点
  const result = summarizeApprovalDropRejectScheduleConflicts(props.application, decisions, {
    lockedDecisionKeys: lockedDecisionKeys.value || {},
  })
  if (!result.conflict) return ''
  return t(
    result.errorKey || 'courseRegistration.approval.dropRejectScheduleConflictHint',
    result.errorParams || {},
  )
})

/**
 * 增量 as/bd：软提示、课表冲突或 GE/ME 硬门控任一成立 → 确定置灰（radio 仍可选）
 */
const confirmBlocked = computed(
  () =>
    creditGateBlocked.value ||
    Boolean(dropRejectCatchUpSoftHint.value) ||
    Boolean(dropRejectScheduleConflictHint.value),
)

const selectedKeyList = computed(() =>
  Object.keys(selectedKeysMap.value).filter((k) => selectedKeysMap.value[k]),
)

const hasSelectedLines = computed(() => selectedKeyList.value.length > 0)

const allSelected = computed(() => {
  const items = summaryItems.value
  if (!items.length) return false
  return items.every((item, idx) => selectedKeysMap.value[itemKey(item, idx)])
})

function resolveI18nLabel(key, fallback) {
  const label = t(key)
  return typeof label === 'string' && label !== key ? label : fallback
}

function actionTypeLabel(action) {
  return resolveI18nLabel(addDropTypeLabelKey(action), action || '—')
}

/** 行申请类型胶囊 class（增量 bi） */
function actionTypeTagClass(action) {
  return addDropLineActionTagClass(action)
}

function itemCourseName(item) {
  return resolveCourseDisplayName(item, isZh.value) || '—'
}

/**
 * 审批明细统一课程类别文案（右表「课程类型」/ 左表「课程类别」同源）
 * @param {object|null|undefined} item 申请行
 */
function itemCourseTypeLabel(item) {
  return formatUnifiedCourseCategoryFromLine(item, t, {
    getCourseById,
    getCourseByCode,
  })
}

/**
 * 审批行唯一键：须含 action，避免退/加同课同组共用 radio 与决策 map
 * @param {object|null|undefined} item
 * @param {number} idx
 */
function itemKey(item, idx) {
  return addDropApprovalLineKey(item, idx)
}

function dash(v) {
  return v != null && String(v).trim() ? String(v).trim() : '—'
}

function itemWeekRange(item) {
  return dash(item?.weekRange)
}

/**
 * 审批行「是否需要退费」：仅退课行有金额/否，其它 —
 * @param {object} item 申请行
 */
function itemDropRefundNeedLabel(item) {
  const action = String(item?.action || '').trim()
  if (action !== 'Drop') return '—'
  return resolveDropRefundNeedText(
    {
      studentId: props.application?.studentId,
      courseCode: item?.courseCode,
      academicSession: props.application?.academicSession || '',
    },
    t,
  )
}

function itemLecturer(item) {
  return dash(item?.lecturer || item?.lecturers)
}

function itemTimeVenueText(item) {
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

function itemTimeVenueLines(item) {
  const text = itemTimeVenueText(item)
  if (!text || text === '—') return []
  return String(text)
    .split(/\n/)
    .map((s) => s.trim())
    .filter(Boolean)
}

/**
 * 是否学生驳回后重新提交再审（增量 az：仅此时锁定通过/不通过）
 * @param {object|null|undefined} app
 */
function isPostStudentResubmit(app) {
  return (app?.approvalLog || []).some(
    (entry) => String(entry?.action || '').trim() === 'Resubmitted',
  )
}

/**
 * 行是否锁定（打开时已是通过/不通过/已驳回，且仅学生重提后再审；已取消始终锁）
 * @param {string} key
 */
function isLineDecisionLocked(key) {
  return Boolean(lockedDecisionKeys.value[key])
}

/**
 * 行是否为学生重提取消（增量 bq：只读展示已取消）
 * @param {string} key
 */
function isCancelledLineDecision(key) {
  return String(lineDecisionsMap.value[key] || '').trim() === 'cancelled'
}

/**
 * 打开弹窗时初始化行决策与行意见（含已存审批草稿回显）
 */
function initLineDecisions() {
  const map = {}
  const commentsMap = {}
  const sel = {}
  const locked = {}
  // 增量 az：草稿再开不锁；仅 Resubmitted 后再审才锁
  const lockSettledLines = isPostStudentResubmit(props.application)
  for (const [idx, item] of summaryItems.value.entries()) {
    const key = itemKey(item, idx)
    const d = String(item.lineDecision || '').trim()
    // 增量 bq/ce：已取消永久写回，审批只读
    if (d === 'cancelled') {
      map[key] = 'cancelled'
      locked[key] = true
      sel[key] = false
      commentsMap[key] = String(item.lineComment || '').trim()
      continue
    }
    // 回显通过/不通过/驳回
    if (d === 'approved' || d === 'rejected' || d === 'update_required') {
      map[key] = d
    } else if (d === 'pending' && lockSettledLines) {
      // 增量 bb：学生重提后的 pending（原驳回换课）默认上次老师操作「驳回」
      map[key] = 'update_required'
    } else {
      // 全新待审或缺省：默认通过
      map[key] = 'approved'
    }
    // 增量 br：学生未改的已驳回行也锁定，老师仍见「已驳回」
    if (lockSettledLines && (d === 'approved' || d === 'rejected' || d === 'update_required')) {
      locked[key] = true
      sel[key] = false
    } else {
      sel[key] = true
    }
    // 回填已有行意见（含原驳回意见）
    commentsMap[key] = String(item.lineComment || '').trim()
  }
  lineDecisionsMap.value = map
  lineCommentsMap.value = commentsMap
  selectedKeysMap.value = sel
  lockedDecisionKeys.value = locked
  commentEditorVisible.value = false
  commentEditorKey.value = ''
  draftLineComment.value = ''
  captureApprovalBaseline()
}

/**
 * 行决策/意见快照（用于取消脏检查）
 */
function snapshotApprovalDraftState() {
  return JSON.stringify({
    decisions: lineDecisionsMap.value,
    lineComments: lineCommentsMap.value,
  })
}

/** 记录打开时 baseline */
function captureApprovalBaseline() {
  approvalBaselineSnapshot.value = snapshotApprovalDraftState()
}

/** 相对打开快照是否有改动 */
function isApprovalDraftDirty() {
  if (!showLineOps.value || !props.application?.id) return false
  return snapshotApprovalDraftState() !== approvalBaselineSnapshot.value
}

/** 关窗（不存草稿） */
function discardAndClose() {
  draftSavePromptVisible.value = false
  approvalBaselineSnapshot.value = ''
  schedulePreviewVisible.value = false
  emit('close')
}

/**
 * 确认存入审批草稿并关窗
 */
function confirmSaveApprovalDraft() {
  const id = props.application?.id
  if (id) {
    saveAddDropApprovalDraft(id, {
      lineDecisions: { ...lineDecisionsMap.value },
      lineComments: { ...lineCommentsMap.value },
    })
  }
  discardAndClose()
}

watch(
  () => props.visible,
  (visible) => {
    if (!visible) {
      showPresets.value = false
      draftSavePromptVisible.value = false
      return
    }
    selectedAction.value = ''
    comments.value = ''
    showPresets.value = false
    formError.value = ''
    submitConfirmVisible.value = false
    pendingPayload.value = null
    commentEditorVisible.value = false
    commentEditorKey.value = ''
    draftLineComment.value = ''
    draftSavePromptVisible.value = false
    initLineDecisions()
  },
)

watch(
  () => props.application?.id,
  () => {
    if (props.visible) initLineDecisions()
  },
)

const batchHint = computed(() => {
  if (props.targetCount <= 1) return ''
  const template = tr('Applying the same decision to {count} selected application(s).')
  return template.replace('{count}', String(props.targetCount))
})

const submitConfirmMessage = computed(() => {
  if (props.targetCount <= 1) {
    return tr('Are you sure you want to submit this approval decision?')
  }
  const template = tr(
    'Are you sure you want to submit this approval decision for {count} selected application(s)?',
  )
  return template.replace('{count}', String(props.targetCount))
})

/** 批量无行表：整单 Action + Comments；有行表时意见改到行级，不再显示表下公共 Comments */
const showWholeForm = computed(() => !showLineOps.value)
const showSharedComments = computed(() => showWholeForm.value)

/**
 * 行是否已有评价意见
 * @param {string} key
 */
function hasLineComment(key) {
  return Boolean(String(lineCommentsMap.value[key] || '').trim())
}

/**
 * 行末意见按钮文案
 * @param {string} key
 */
function lineCommentButtonLabel(key) {
  return hasLineComment(key)
    ? t('courseRegistration.approval.editLineComment')
    : t('courseRegistration.approval.addLineComment')
}

/**
 * 打开某行评价意见二级弹层
 * @param {string} key
 */
function openLineCommentEditor(key) {
  commentEditorKey.value = key
  draftLineComment.value = String(lineCommentsMap.value[key] || '')
  // 增量 ay：锁定行可查看意见，不可改
  commentEditorReadonly.value = isLineDecisionLocked(key)
  showPresets.value = false
  formError.value = ''
  commentEditorVisible.value = true
}

/** 关闭行意见弹层（不保存） */
function closeLineCommentEditor() {
  commentEditorVisible.value = false
  commentEditorKey.value = ''
  draftLineComment.value = ''
  commentEditorReadonly.value = false
  showPresets.value = false
}

/** 确认写入当前行意见 */
function saveLineCommentEditor() {
  if (commentEditorReadonly.value) {
    closeLineCommentEditor()
    return
  }
  const key = commentEditorKey.value
  if (!key) {
    closeLineCommentEditor()
    return
  }
  lineCommentsMap.value = {
    ...lineCommentsMap.value,
    [key]: String(draftLineComment.value || '').trim().slice(0, 200),
  }
  closeLineCommentEditor()
}

/**
 * 学分超限门控提示文案（GE/ME 学期学分标签）
 * @param {('geTerm'|'meTerm')[]} keys
 */
function formatCreditViolationLabels(keys) {
  const labelMap = {
    geTerm: t('courseRegistration.approval.creditLabelGeTerm'),
    meTerm: t('courseRegistration.approval.creditLabelMeTerm'),
  }
  return (keys || []).map((k) => labelMap[k] || k).join('、')
}

/**
 * 依赖门控 B：拟议决策若相对当前决策新引入/加重 GE/ME 超限则禁止
 * @param {Record<string, string>} nextMap
 * @returns {boolean} true=已应用；false=被拦
 */
function tryApplyLineDecisionsMap(nextMap) {
  const previousMap = { ...lineDecisionsMap.value }
  const check = validateApprovalLineDecisionsMap(props.application, nextMap, previousMap)
  if (!check.ok) {
    const labels = formatCreditViolationLabels(check.keys)
    formError.value = t('courseRegistration.approval.dropRejectBlockedByAddCredit', { labels })
    // 强制重渲染 radio，回滚到 map 中的选中态
    decisionRadioSyncKey.value += 1
    return false
  }
  formError.value = ''
  lineDecisionsMap.value = { ...nextMap }
  // 成功也递增：驱动学分条 computed 与受控 radio 同步
  decisionRadioSyncKey.value += 1
  return true
}

/**
 * 单行决策变更（含门控 B）
 * 增量 ap：由受控 radio click 调用；退课否/驳→已选回升，加/重修否/驳→已选不加
 * @param {string} key
 * @param {string} decision approved|rejected|update_required
 */
function setLineDecision(key, decision) {
  if (!key || !decision) return
  // 增量 ay：锁定行不可改
  if (isLineDecisionLocked(key)) return
  if (lineDecisionsMap.value[key] === decision) return
  const next = { ...lineDecisionsMap.value, [key]: decision }
  tryApplyLineDecisionsMap(next)
}

function toggleRowSelected(key, checked) {
  if (isLineDecisionLocked(key)) return
  selectedKeysMap.value = { ...selectedKeysMap.value, [key]: checked }
}

function toggleSelectAll(checked) {
  if (!summaryItems.value.length) return
  const sel = { ...selectedKeysMap.value }
  for (const [idx, item] of summaryItems.value.entries()) {
    const key = itemKey(item, idx)
    // 锁定行不参与批量勾选
    if (isLineDecisionLocked(key)) {
      sel[key] = false
      continue
    }
    sel[key] = checked
  }
  selectedKeysMap.value = sel
}

/**
 * 批量写入勾选行决策（含门控 B）
 * @param {string} decision approved|rejected|update_required
 */
function applyDecisionToSelected(decision) {
  if (!hasSelectedLines.value) {
    formError.value = t('courseRegistration.approval.lineSelectRequired')
    return
  }
  const map = { ...lineDecisionsMap.value }
  for (const key of selectedKeyList.value) {
    if (isLineDecisionLocked(key)) continue
    map[key] = decision
  }
  tryApplyLineDecisionsMap(map)
}

/**
 * 按整单 action 组装行决策 payload（增量 bq：保留 cancelled）
 * @param {string} action
 */
function buildLineDecisionsPayload(action) {
  if (!showLineOps.value) return undefined
  const out = {}
  for (const [idx, item] of summaryItems.value.entries()) {
    const key = itemKey(item, idx)
    const current = String(lineDecisionsMap.value[key] || '').trim()
    let resolved
    // 学生重提取消行始终原样写回
    if (current === 'cancelled') {
      resolved = 'cancelled'
    } else if (action === 'Rejected' || action === 'Update Required') {
      resolved = 'rejected'
    } else {
      resolved = current === 'rejected' ? 'rejected' : 'approved'
    }
    out[idx] = resolved
    out[key] = resolved
  }
  return out
}

/**
 * 组装行意见 payload（按 idx / key 双写）
 * @param {Array<{ key: string, idx: number }>} entries
 */
function buildLineCommentsPayload(entries) {
  const out = {}
  for (const e of entries) {
    const text = String(lineCommentsMap.value[e.key] || '').trim()
    out[e.idx] = text
    out[e.key] = text
  }
  return out
}

/**
 * 整单审批日志摘要：课号 + 行意见
 * @param {Array<{ key: string, item: object }>} entries
 */
function buildAggregatedComment(entries) {
  const parts = []
  for (const e of entries) {
    const text = String(lineCommentsMap.value[e.key] || '').trim()
    if (!text) continue
    const code = e.item?.courseCode || e.key
    parts.push(`${code}: ${text}`)
  }
  return parts.join('；')
}

/**
 * 由行决策推导整单 action / lineDecisions / comment / generateBill / lineComments
 * @returns {{ ok: true, payload: object } | { ok: false, errorKey: string }}
 */
function resolvePayloadFromLines() {
  const entries = summaryItems.value.map((item, idx) => {
    const key = itemKey(item, idx)
    return {
      key,
      idx,
      item,
      decision: lineDecisionsMap.value[key] || 'pending',
    }
  })
  if (!entries.length) {
    return { ok: false, errorKey: 'courseRegistration.approval.lineDecisionRequired' }
  }
  // 增量 bq：已取消不参与待定校验与终态统计
  const activeEntries = entries.filter((e) => e.decision !== 'cancelled')
  if (activeEntries.some((e) => e.decision === 'pending')) {
    return { ok: false, errorKey: 'courseRegistration.approval.lineDecisionRequired' }
  }
  if (!activeEntries.length) {
    return { ok: false, errorKey: 'courseRegistration.approval.lineDecisionRequired' }
  }
  // 增量 aa：允许驳回与通过/不通过混选；有驳回行则整单走 Update Required → 已驳回
  const anyUpdate = activeEntries.some((e) => e.decision === 'update_required')
  // 增量：评价意见选填；不通过/驳回意见为空不拦提交（有填仍写回 lineComment）
  const comment = buildAggregatedComment(activeEntries)
  const lineComments = buildLineCommentsPayload(entries)
  if (anyUpdate) {
    // 写回各行真实决策（通过 / 不通过 / 驳回 / 已取消）
    const out = {}
    for (const e of entries) {
      out[e.idx] = e.decision
      out[e.key] = e.decision
    }
    return {
      ok: true,
      payload: {
        action: 'Update Required',
        comment,
        generateBill: false,
        lineDecisions: out,
        lineComments,
      },
    }
  }
  const allRejected = activeEntries.every((e) => e.decision === 'rejected')
  if (allRejected) {
    const out = {}
    for (const e of entries) {
      // 保留已取消，其余写不通过
      const resolved = e.decision === 'cancelled' ? 'cancelled' : 'rejected'
      out[e.idx] = resolved
      out[e.key] = resolved
    }
    return {
      ok: true,
      payload: {
        action: 'Rejected',
        comment,
        generateBill: false,
        lineDecisions: out,
        lineComments,
      },
    }
  }
  // 仅通过 / 不通过（+ 已取消）→ 已结束（Approved 或部分通过）
  const out = {}
  for (const e of entries) {
    let resolved = 'approved'
    if (e.decision === 'cancelled') resolved = 'cancelled'
    else if (e.decision === 'rejected') resolved = 'rejected'
    out[e.idx] = resolved
    out[e.key] = resolved
  }
  const hasApproved = activeEntries.some((e) => e.decision === 'approved')
  return {
    ok: true,
    payload: {
      action: 'Approved',
      comment,
      generateBill: Boolean(props.showGenerateBill && hasApproved),
      lineDecisions: out,
      lineComments,
    },
  }
}

/**
 * 取消/关闭：有行决策改动才问存草稿；无改动直接关
 */
function handleClose() {
  if (isApprovalDraftDirty()) {
    draftSavePromptVisible.value = true
    return
  }
  discardAndClose()
}

function handleOverlayClick(event) {
  if (event.target === event.currentTarget) handleClose()
}

function updatePresetListPosition() {
  const el = presetBtnRef.value
  if (!el) return
  const r = el.getBoundingClientRect()
  presetListStyle.value = {
    position: 'fixed',
    left: `${Math.max(8, r.left)}px`,
    bottom: `${Math.max(8, window.innerHeight - r.top + 4)}px`,
    zIndex: 3200,
  }
}

function togglePresets() {
  showPresets.value = !showPresets.value
  if (showPresets.value) {
    nextTick(() => updatePresetListPosition())
  }
}

function onPresetReposition() {
  if (showPresets.value) updatePresetListPosition()
}

/**
 * 插入常用意见：行级弹层写 draft，批量整单写 comments
 * @param {string} text
 */
function insertPreset(text) {
  const clipped = text.slice(0, 200)
  if (commentEditorVisible.value) {
    draftLineComment.value = clipped
  } else {
    comments.value = clipped
  }
  showPresets.value = false
}

watch(showPresets, (open) => {
  if (open) {
    window.addEventListener('resize', onPresetReposition)
    window.addEventListener('scroll', onPresetReposition, true)
  } else {
    window.removeEventListener('resize', onPresetReposition)
    window.removeEventListener('scroll', onPresetReposition, true)
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', onPresetReposition)
  window.removeEventListener('scroll', onPresetReposition, true)
  teardownSplitDragListeners()
})

function handleConfirm() {
  if (showLineOps.value) {
    // 硬门控优先；否则软提示阻断（必修等超学期+因修）
    if (creditGateBlocked.value) {
      formError.value = creditGateHint.value
      return
    }
    if (dropRejectCatchUpSoftHint.value) {
      formError.value = dropRejectCatchUpSoftHint.value
      return
    }
    if (dropRejectScheduleConflictHint.value) {
      formError.value = dropRejectScheduleConflictHint.value
      return
    }
    const resolved = resolvePayloadFromLines()
    if (!resolved.ok) {
      formError.value = t(resolved.errorKey)
      return
    }
    formError.value = ''
    pendingPayload.value = resolved.payload
    submitConfirmVisible.value = true
    return
  }
  const errors = validateApprovalForm(selectedAction.value, comments.value)
  if (errors.action) {
    formError.value = tr(errors.action)
    return
  }
  if (errors.comment) {
    formError.value = tr(errors.comment)
    return
  }
  formError.value = ''
  pendingPayload.value = {
    action: selectedAction.value,
    comment: comments.value.trim(),
    generateBill:
      selectedAction.value === 'Approved' ? Boolean(props.showGenerateBill) : false,
    lineDecisions: undefined,
  }
  submitConfirmVisible.value = true
}

function confirmSubmit() {
  if (!pendingPayload.value) return
  submitConfirmVisible.value = false
  emit('confirm', pendingPayload.value)
  pendingPayload.value = null
}

function cancelSubmit() {
  submitConfirmVisible.value = false
  pendingPayload.value = null
}

/**
 * 课程分组展示：优先 sectionName，避免只传 section 码一律变成「分组名称01」
 * @param {object|null|undefined} item
 */
function sectionLabel(item) {
  if (!item) return '—'
  return (
    formatCourseSectionName(
      {
        sectionCode: item.sectionCode || item.section || '',
        sectionName: item.sectionName || '',
        code: item.sectionCode || item.section || '',
        name: item.sectionName || '',
      },
      t,
    ) || '—'
  )
}

/** @returns {{ label: string, tone: '' | 'open' | 'full' }} */
function seatCapacityDisplay(item) {
  const remRaw = Number(item?.remainingCapacity)
  const capRaw = Number(item?.capacity ?? item?.sectionCapacity)
  if (!Number.isFinite(capRaw) || capRaw <= 0) return { label: '—', tone: '' }
  const remaining = Number.isFinite(remRaw) && remRaw >= 0 ? Math.min(remRaw, capRaw) : null
  if (remaining == null) return { label: `—/${capRaw}`, tone: '' }
  return {
    label: `${remaining}/${capRaw}`,
    tone: remaining > 0 ? 'open' : 'full',
  }
}

function seatCapacityLabel(item) {
  return seatCapacityDisplay(item).label
}

function seatCapacityTone(item) {
  return seatCapacityDisplay(item).tone
}
</script>

<template>
  <Teleport to="body">
    <div v-if="visible" class="modal-overlay" @click="handleOverlayClick">
      <div class="modal-panel" :class="{ 'modal-panel--wide': showLineOps }" role="dialog" aria-modal="true" @click.stop>
        <div class="modal-header">
          <h2 class="modal-title">{{ t('courseRegistration.approval.modalTitle') }}</h2>
          <button type="button" class="modal-close" :aria-label="t('common.close')" @click="handleClose">×</button>
        </div>

        <div class="modal-body">
          <p v-if="batchHint" class="batch-hint">{{ batchHint }}</p>

          <!-- 增量 cl/cx：左=只读七列课程信息+课表+tip；右=学分条+批量+图示2全列审批表 -->
          <div
            v-if="showLineOps"
            ref="splitRootRef"
            class="approval-split"
            :class="{
              'is-split-dragging': isSplitDragging,
              'is-left-collapsed': leftPaneCollapsed,
            }"
          >
            <aside
              class="approval-split__left"
              aria-label="schedule preview and course info"
              :class="{ 'is-collapsed': leftPaneCollapsed }"
              :style="leftPaneCollapsed ? undefined : { width: `${leftWidthPercent}%` }"
            >
              <div v-show="!leftPaneCollapsed" class="approval-split__left-scroll">
                <!-- 增量 cx：课程信息置顶；课表+tip 在下（tip 仍贴课表） -->
                <div class="approval-split__course-info">
                  <div class="lines-table-wrap lines-table-wrap--left-info">
                    <table class="lines-table lines-table--left-info">
                      <thead>
                        <tr>
                          <th class="col-index">{{ t('common.serialNo') }}</th>
                          <th class="col-code">{{ t('courseRegistration.courses.code') }}</th>
                          <th class="col-name">{{ t('courseRegistration.courses.name') }}</th>
                          <th class="col-credits">{{ t('courseRegistration.courses.credits') }}</th>
                          <th class="col-group">{{ t('courseRegistration.student.fieldGroupNo') }}</th>
                          <th class="col-study-mode">{{ t('courseRegistration.student.retakeStudyMode') }}</th>
                          <!-- 增量 cx：末列课程类别（与统一类别格式化同源） -->
                          <th class="col-course-category">{{ t('courseRegistration.courses.category') }}</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr v-for="(item, idx) in summaryItems" :key="'left-' + itemKey(item, idx)">
                          <td class="col-index">{{ idx + 1 }}</td>
                          <td class="col-code" :title="item.courseCode || ''">{{ item.courseCode || '—' }}</td>
                          <td class="col-name" :title="itemCourseName(item)">{{ itemCourseName(item) }}</td>
                          <td class="col-credits">{{ item.credits ?? '—' }}</td>
                          <td class="col-group" :title="sectionLabel(item)">{{ sectionLabel(item) }}</td>
                          <td class="col-study-mode" :title="itemStudyModeLabel(item)">
                            {{ itemStudyModeLabel(item) }}
                          </td>
                          <td class="col-course-category" :title="itemCourseTypeLabel(item)">
                            {{ itemCourseTypeLabel(item) }}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
                <!-- 增量 ch/cl/cx：课表在课程信息之下（标题 + compact；stretch=false） -->
                <div class="approval-split__schedule">
                  <StudentSchedulePreviewPanel
                    embedded
                    compact
                    :stretch="false"
                    legend-mode="addDropPreview"
                    :title="t('courseRegistration.student.applicationSchedulePreviewTitle')"
                    :schedule="approvalSchedulePreviewSlots"
                  />
                </div>
                <!-- 增量 cs：同一「提示」框；有两条则 1./2.；贴课表下方 -->
                <div class="approval-split__schedule-hint-stack" role="note">
                  <p class="approval-split__schedule-hint">
                    <span class="approval-split__schedule-badge">{{
                      t('courseRegistration.student.scheduleUntimedTipBadge')
                    }}</span>
                    <span class="approval-split__schedule-hint-text">
                      <template v-if="approvalScheduleFooterTipItems.length > 1">
                        <span
                          v-for="(line, index) in approvalScheduleFooterTipItems"
                          :key="'appr-tip-' + index"
                          class="approval-split__schedule-hint-line"
                        >
                          {{ index + 1 }}. {{ line }}
                        </span>
                      </template>
                      <template v-else>{{ approvalScheduleFooterTipItems[0] || '' }}</template>
                    </span>
                  </p>
                </div>
              </div>
            </aside>

            <!--
              增量 dq：页签挂分缝；收起变窄轨放 ›，不挡右表勾选
            -->
            <div
              class="approval-split__splitter"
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

            <div class="approval-split__right">
              <!-- 增量 ct：图示1（学分要求+蓝 tip）上钉，不进 right-scroll -->
              <div
                v-if="liveTermCreditStrip"
                class="approval-credit-strip approval-credit-strip--right approval-credit-strip--pin"
              >
                <AddDropTermCreditStrip
                  :key="'approval-strip-' + decisionRadioSyncKey"
                  :strip="liveTermCreditStrip"
                  :term-catch-up-credits="situationCatchUpDisplay"
                  :application-type="application?.type || ''"
                  :collapsible-situation-tip="true"
                />
              </div>
              <div class="approval-split__right-scroll">
                <div class="lines-summary">
                  <div class="lines-summary-actions">
                    <button
                      type="button"
                      class="btn btn-outline btn-sm"
                      :disabled="!hasSelectedLines"
                      @click="applyDecisionToSelected('approved')"
                    >
                      {{ t('courseRegistration.approval.linePassAll') }}
                    </button>
                    <button
                      type="button"
                      class="btn btn-outline btn-sm"
                      :disabled="!hasSelectedLines"
                      @click="applyDecisionToSelected('rejected')"
                    >
                      {{ t('courseRegistration.approval.lineFailAll') }}
                    </button>
                    <button
                      type="button"
                      class="btn btn-outline btn-sm"
                      :disabled="!hasSelectedLines"
                      @click="applyDecisionToSelected('update_required')"
                    >
                      {{ t('courseRegistration.approval.lineReturnAll') }}
                    </button>
                  </div>
                  <div class="lines-table-wrap">
                    <!-- 增量 cl：右表恢复图示2完整列 -->
                    <table class="lines-table lines-table--split lines-table--full">
                      <thead>
                        <tr>
                          <th class="col-check">
                            <input
                              type="checkbox"
                              :checked="allSelected"
                              :disabled="!summaryItems.length"
                              :aria-label="t('courseRegistration.approval.lineSelectAll')"
                              @change="toggleSelectAll($event.target.checked)"
                            />
                          </th>
                          <th class="col-index">{{ t('common.serialNo') }}</th>
                          <th class="col-app-type">{{ t('courseRegistration.approval.typeLabel') }}</th>
                          <th class="col-code">{{ t('courseRegistration.courses.code') }}</th>
                          <th class="col-name">{{ t('courseRegistration.courses.name') }}</th>
                          <th class="col-course-type">{{ t('courseRegistration.courses.type') }}</th>
                          <th class="col-credits">{{ t('courseRegistration.courses.credits') }}</th>
                          <th class="col-group">{{ t('courseRegistration.student.fieldGroupNo') }}</th>
                          <th class="col-week">{{ t('courseRegistration.student.fieldWeekRange') }}</th>
                          <th class="col-time">{{ t('courseRegistration.student.fieldClassTimeVenue') }}</th>
                          <th class="col-lecturer">{{ t('courseRegistration.student.fieldLecturers') }}</th>
                          <!-- 增量 dl：是否需要退费（退课行金额/否；其它 —） -->
                          <th class="col-refund-need">{{ t('courseRegistration.student.fieldDropRefundNeed') }}</th>
                          <th class="col-seats">{{ t('courseRegistration.student.pickerSeatCapacityHeader') }}</th>
                          <th class="col-op">{{ t('courseRegistration.approval.lineDecision') }}</th>
                          <th class="col-line-comment">{{ t('courseRegistration.approval.lineCommentColumn') }}</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr
                          v-for="(item, idx) in summaryItems"
                          :key="itemKey(item, idx)"
                          :class="{ 'is-decision-locked': isLineDecisionLocked(itemKey(item, idx)) }"
                        >
                          <td class="col-check">
                            <input
                              type="checkbox"
                              :checked="!!selectedKeysMap[itemKey(item, idx)]"
                              :disabled="isLineDecisionLocked(itemKey(item, idx))"
                              @change="toggleRowSelected(itemKey(item, idx), $event.target.checked)"
                            />
                          </td>
                          <td class="col-index">{{ idx + 1 }}</td>
                          <td class="col-app-type" :title="actionTypeLabel(item.action)">
                            <span class="type-tag" :class="actionTypeTagClass(item.action)">
                              {{ actionTypeLabel(item.action) }}
                            </span>
                          </td>
                          <td class="col-code" :title="item.courseCode || ''">{{ item.courseCode || '—' }}</td>
                          <td class="col-name" :title="itemCourseName(item)">{{ itemCourseName(item) }}</td>
                          <td class="col-course-type" :title="itemCourseTypeLabel(item)">
                            {{ itemCourseTypeLabel(item) }}
                          </td>
                          <td class="col-credits">{{ item.credits ?? '—' }}</td>
                          <td class="col-group" :title="sectionLabel(item)">{{ sectionLabel(item) }}</td>
                          <td class="col-week" :title="itemWeekRange(item)">{{ itemWeekRange(item) }}</td>
                          <td class="col-time" :title="itemTimeVenueText(item)">
                            <template v-if="itemTimeVenueLines(item).length">
                              <div
                                v-for="(line, lineIdx) in itemTimeVenueLines(item)"
                                :key="`tv-${itemKey(item, idx)}-${lineIdx}`"
                                class="time-venue-line"
                              >
                                {{ line }}
                              </div>
                            </template>
                            <template v-else>—</template>
                          </td>
                          <td class="col-lecturer" :title="itemLecturer(item)">{{ itemLecturer(item) }}</td>
                          <td class="col-refund-need">
                            {{ itemDropRefundNeedLabel(item) }}
                          </td>
                          <td class="col-seats" :title="seatCapacityLabel(item)">
                            <span class="seat-status" :class="seatCapacityTone(item)">
                              {{ seatCapacityLabel(item) }}
                            </span>
                          </td>
                          <td class="col-op op-cell">
                            <span
                              v-if="isCancelledLineDecision(itemKey(item, idx))"
                              class="decision-capsule decision-capsule--cancelled"
                            >{{ t('courseRegistration.student.listStatus.Cancelled') }}</span>
                            <div
                              v-else
                              class="radio-group line-op-radios"
                              :key="'ops-' + decisionRadioSyncKey + '-' + itemKey(item, idx)"
                            >
                              <label
                                v-for="opt in LINE_ACTION_OPTIONS"
                                :key="opt.value"
                                class="radio-item"
                                :class="{ 'is-locked': isLineDecisionLocked(itemKey(item, idx)) }"
                              >
                                <input
                                  type="radio"
                                  :name="'line-op-' + decisionRadioSyncKey + '-' + itemKey(item, idx)"
                                  :value="opt.value"
                                  :checked="lineDecisionsMap[itemKey(item, idx)] === opt.value"
                                  :disabled="isLineDecisionLocked(itemKey(item, idx))"
                                  @click.stop.prevent="setLineDecision(itemKey(item, idx), opt.value)"
                                />
                                <span>{{ t(opt.labelKey) }}</span>
                              </label>
                            </div>
                          </td>
                          <td class="col-line-comment">
                            <button
                              type="button"
                              class="line-comment-btn"
                              :class="{ 'has-comment': hasLineComment(itemKey(item, idx)) }"
                              @click="openLineCommentEditor(itemKey(item, idx))"
                            >
                              {{
                                isLineDecisionLocked(itemKey(item, idx))
                                  ? hasLineComment(itemKey(item, idx))
                                    ? t('courseRegistration.approval.lineCommentDetail')
                                    : '—'
                                  : lineCommentButtonLabel(itemKey(item, idx))
                              }}
                            </button>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>

                <!-- 增量 bf：课程表下学生附件材料（只读） -->
                <section v-if="showAttachmentsSection" class="approval-attachments">
                  <div class="section-bar">{{ attachmentSectionTitle }}</div>
                  <div class="attachment-panel">
                    <div class="attachment-header">
                      <label class="attachment-label">
                        {{ t('courseRegistration.student.dropAttachment') }}
                        <span class="optional">（{{ t('courseRegistration.student.dropAttachmentOptional') }}）</span>
                      </label>
                    </div>
                    <ul v-if="attachmentFiles.length" class="detail-attach-list">
                      <li
                        v-for="(file, idx) in attachmentFiles"
                        :key="`approval-att-${file.fileName}-${idx}`"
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

                <div v-if="showSharedComments" class="form-table form-table--after-lines">
                  <div v-if="showWholeForm" class="form-row">
                    <div class="form-label">{{ tr('Action') }}</div>
                    <div class="form-value">
                      <div class="radio-group">
                        <label v-for="opt in approvalActionOptions" :key="opt" class="radio-item">
                          <input v-model="selectedAction" type="radio" :value="opt" />
                          <span>{{ getApprovalActionLabel(opt, t) }}</span>
                        </label>
                      </div>
                    </div>
                  </div>
                  <div class="form-row">
                    <div class="form-label">{{ tr('Comments') }}</div>
                    <div class="form-value">
                      <div class="comments-box">
                        <textarea
                          v-model="comments"
                          class="comments-input"
                          maxlength="200"
                          rows="5"
                          :placeholder="t('common.pleaseInput')"
                        />
                        <div class="comments-footer">
                          <div class="presets-wrap">
                            <button
                              ref="presetBtnRef"
                              type="button"
                              class="preset-btn"
                              @click="togglePresets"
                            >
                              {{ tr('Common Comments') }}
                            </button>
                            <Teleport to="body">
                              <div
                                v-if="showPresets"
                                class="add-drop-approval-preset-list"
                                :style="presetListStyle"
                              >
                                <button
                                  v-for="(preset, index) in commonApprovalComments"
                                  :key="index"
                                  type="button"
                                  class="add-drop-approval-preset-item"
                                  @click="insertPreset(preset)"
                                >
                                  {{ tr(preset) }}
                                </button>
                              </div>
                            </Teleport>
                          </div>
                          <span class="char-count">{{ comments.length }}/200</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <p v-if="formError" class="form-error">{{ formError }}</p>
              </div>
            </div>
          </div>

          <!-- 批量审批（无行表）：保持纵向 -->
          <div v-else class="modal-body__scroll">
            <div v-if="showSharedComments" class="form-table">
              <div v-if="showWholeForm" class="form-row">
                <div class="form-label">{{ tr('Action') }}</div>
                <div class="form-value">
                  <div class="radio-group">
                    <label v-for="opt in approvalActionOptions" :key="opt" class="radio-item">
                      <input v-model="selectedAction" type="radio" :value="opt" />
                      <span>{{ getApprovalActionLabel(opt, t) }}</span>
                    </label>
                  </div>
                </div>
              </div>
              <div class="form-row">
                <div class="form-label">{{ tr('Comments') }}</div>
                <div class="form-value">
                  <div class="comments-box">
                    <textarea
                      v-model="comments"
                      class="comments-input"
                      maxlength="200"
                      rows="5"
                      :placeholder="t('common.pleaseInput')"
                    />
                    <div class="comments-footer">
                      <div class="presets-wrap">
                        <button
                          ref="presetBtnRef"
                          type="button"
                          class="preset-btn"
                          @click="togglePresets"
                        >
                          {{ tr('Common Comments') }}
                        </button>
                        <Teleport to="body">
                          <div
                            v-if="showPresets"
                            class="add-drop-approval-preset-list"
                            :style="presetListStyle"
                          >
                            <button
                              v-for="(preset, index) in commonApprovalComments"
                              :key="index"
                              type="button"
                              class="add-drop-approval-preset-item"
                              @click="insertPreset(preset)"
                            >
                              {{ tr(preset) }}
                            </button>
                          </div>
                        </Teleport>
                      </div>
                      <span class="char-count">{{ comments.length }}/200</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            <p v-if="formError" class="form-error">{{ formError }}</p>
          </div>
        </div>

        <div class="modal-footer">
          <!-- 增量 cd：底栏「课程预览」已取消（课表改左栏内嵌）；原按钮保留注释备查
          <button v-if="showLineOps" type="button" class="btn btn-default approval-preview-btn" @click="openSchedulePreview">
            {{ t('courseRegistration.student.applicationSchedulePreviewButton') }}
          </button>
          -->
          <div class="modal-footer-hints">
            <p v-if="dropRejectScheduleConflictHint" class="credit-soft-hint">
              {{ dropRejectScheduleConflictHint }}
            </p>
            <p v-if="dropRejectCatchUpSoftHint" class="credit-soft-hint">{{ dropRejectCatchUpSoftHint }}</p>
            <p v-if="creditGateBlocked" class="credit-gate-hint">{{ creditGateHint }}</p>
          </div>
          <div class="modal-footer-actions">
            <button type="button" class="btn btn-default" @click="handleClose">{{ t('common.cancel') }}</button>
            <button
              type="button"
              class="btn btn-primary"
              :disabled="confirmBlocked"
              @click="handleConfirm"
            >
              {{ t('common.confirm') }}
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- 增量 cd：底栏课程预览抽屉下线；v-if=false 保留原结构避免删代码 -->
    <ApplicationDetailDrawer
      v-if="false"
      :visible="schedulePreviewVisible"
      :title="t('courseRegistration.student.applicationSchedulePreviewTitle')"
      :person-line="approvalSchedulePersonLine"
      elevate
      :overlay-z-index="1500"
      @close="schedulePreviewVisible = false"
    >
      <StudentSchedulePreviewPanel
        embedded
        :stretch="false"
        legend-mode="addDropPreview"
        :schedule="approvalSchedulePreviewSlots"
      />
      <template #footer>
        <!-- 增量 cs：抽屉底栏同源序号分条（抽屉已弃用但仍对齐） -->
        <div class="application-schedule-preview-footer">
          <p class="application-schedule-preview-footer__tip" role="note">
            <span class="application-schedule-preview-footer__badge">{{
              t('courseRegistration.student.scheduleUntimedTipBadge')
            }}</span>
            <span class="application-schedule-preview-footer__text">
              <template v-if="approvalScheduleFooterTipItems.length > 1">
                <span
                  v-for="(line, index) in approvalScheduleFooterTipItems"
                  :key="'appr-drawer-tip-' + index"
                  class="application-schedule-preview-footer__line"
                >
                  {{ index + 1 }}. {{ line }}
                </span>
              </template>
              <template v-else>{{ approvalScheduleFooterTipItems[0] || '' }}</template>
            </span>
          </p>
          <button type="button" class="btn btn-primary" @click="schedulePreviewVisible = false">
            {{ t('common.close') }}
          </button>
        </div>
      </template>
    </ApplicationDetailDrawer>
  </Teleport>

  <!-- 行级评价意见二级弹层（复用 Comments 壳） -->
  <Teleport to="body">
    <div
      v-if="commentEditorVisible"
      class="line-comment-overlay"
      @click.self="closeLineCommentEditor"
    >
      <div class="line-comment-panel" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">{{ t('courseRegistration.approval.lineCommentModalTitle') }}</h3>
          <button type="button" class="modal-close" @click="closeLineCommentEditor">×</button>
        </div>
        <div class="modal-body">
          <div class="form-table">
            <div class="form-row">
              <div class="form-label">{{ tr('Comments') }}</div>
              <div class="form-value">
                <div class="comments-box">
                  <textarea
                    v-model="draftLineComment"
                    class="comments-input"
                    maxlength="200"
                    rows="5"
                    :readonly="commentEditorReadonly"
                    :placeholder="t('courseRegistration.approval.lineCommentPlaceholder')"
                  />
                  <div v-if="!commentEditorReadonly" class="comments-footer">
                    <div class="presets-wrap">
                      <button
                        ref="presetBtnRef"
                        type="button"
                        class="preset-btn"
                        @click="togglePresets"
                      >
                        {{ tr('Common Comments') }}
                      </button>
                      <Teleport to="body">
                        <div
                          v-if="showPresets && commentEditorVisible"
                          class="add-drop-approval-preset-list"
                          :style="presetListStyle"
                        >
                          <button
                            v-for="(preset, index) in commonApprovalComments"
                            :key="index"
                            type="button"
                            class="add-drop-approval-preset-item"
                            @click="insertPreset(preset)"
                          >
                            {{ tr(preset) }}
                          </button>
                        </div>
                      </Teleport>
                    </div>
                    <span class="char-count">{{ draftLineComment.length }}/200</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-default" @click="closeLineCommentEditor">
            {{ commentEditorReadonly ? t('common.close') : t('common.cancel') }}
          </button>
          <button
            v-if="!commentEditorReadonly"
            type="button"
            class="btn btn-primary"
            @click="saveLineCommentEditor"
          >
            {{ t('common.confirm') }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>

  <ConfirmDialog
    :visible="submitConfirmVisible"
    :title="tr('Submit Confirmation')"
    :message="submitConfirmMessage"
    :confirm-text="t('common.confirm')"
    confirm-variant="primary"
    :z-index="1600"
    @confirm="confirmSubmit"
    @cancel="cancelSubmit"
  />

  <!-- 审批取消：有改动才问是否存草稿 -->
  <ConfirmDialog
    :visible="draftSavePromptVisible"
    :title="t('courseRegistration.approval.draftSaveConfirmTitle')"
    :message="t('courseRegistration.approval.draftSaveConfirmMessage')"
    :confirm-text="t('courseRegistration.approval.draftSaveConfirmYes')"
    :cancel-text="t('courseRegistration.approval.draftSaveConfirmNo')"
    confirm-variant="primary"
    :z-index="1650"
    @confirm="confirmSaveApprovalDraft"
    @cancel="discardAndClose"
  />
</template>

<style scoped>
.modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1400;
  padding: 24px;
}

.line-comment-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1550;
  padding: 24px;
}

.line-comment-panel {
  width: 100%;
  max-width: 560px;
  max-height: 90vh;
  display: flex;
  flex-direction: column;
  background: #fff;
  border-radius: 8px;
  box-shadow: 0 20px 40px rgba(0, 0, 0, 0.15);
  overflow: hidden;
}

.modal-panel {
  width: 100%;
  max-width: 720px;
  max-height: 90vh;
  display: flex;
  flex-direction: column;
  background: #fff;
  border-radius: 8px;
  box-shadow: 0 20px 40px rgba(0, 0, 0, 0.15);
  overflow: hidden;
}

.modal-panel--wide {
  /* 增量 cf：对齐学生申请弹窗宽度 */
  width: min(1920px, calc(100vw - 16px));
  max-width: min(1920px, calc(100vw - 16px));
}

/* 增量 cd：审批左右分栏（对齐学生申请） */
.approval-split {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: row;
  align-items: stretch;
  gap: 8px;
}

.approval-split.is-split-dragging {
  cursor: col-resize;
  user-select: none;
}

.approval-split.is-split-dragging * {
  user-select: none;
}

.approval-split__left {
  flex: 0 0 auto;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  transition: width 0.22s ease;
}

/* 增量 dq：收起后左栏占位为 0，页签由分缝窄轨承载 */
.approval-split__left.is-collapsed {
  width: 0 !important;
  min-width: 0;
  padding-right: 0;
  overflow: hidden;
  flex: 0 0 0;
  pointer-events: none;
}

.approval-split__left-scroll {
  flex: 1 1 auto;
  min-height: 0;
  /* 增量 ce：仅竖滚，禁止左右横滑 */
  overflow-x: hidden;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-right: 4px;
  padding-bottom: 4px;
}

/* 增量 cl：学分条在右栏，矩阵跟栏宽防横滑 */
.approval-split__right :deep(.adddrop-credit-matrix) {
  min-width: 0;
  width: 100%;
}

.approval-split__right :deep(.adddrop-term-credit-strip__panel) {
  overflow-x: hidden;
}

/* @deprecated 增量 cl：学分条已移右；保留选择器以免旧布局引用报错 */
.approval-split__left :deep(.adddrop-credit-matrix) {
  min-width: 0;
  width: 100%;
}

.approval-split__left :deep(.adddrop-term-credit-strip__panel) {
  overflow-x: hidden;
}

/*
 * 增量 cr（修订 ch/cl/cx）：课表自然高度，不占满剩余空间、无体内竖滑；
 * 增量 cx 后课表在课程信息之下，竖滚仅 left-scroll。
 */
.approval-split__schedule {
  flex: 0 0 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

/* 增量 cl/cx：左栏置顶只读课程信息（七列含课程类别） */
.approval-split__course-info {
  flex: 0 0 auto;
  min-width: 0;
}

/*
 * @deprecated 增量 cn：左表样式改写在通用 .lines-table / .lines-table-wrap 之后，
 * 避免被 min-width:1100px 与 overflow-x:auto 盖掉；此处仅保留 course-info 容器。
 * 增量 cr：内嵌 panel 改为自然高度（配合 stretch=false）。
 */
.approval-split__schedule :deep(.schedule-preview-panel.is-embedded) {
  flex: 0 0 auto;
  min-height: 0;
  height: auto;
}

.approval-split__schedule-hint-stack {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
}

.approval-split__schedule-hint {
  margin: 0;
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 6px 8px;
  padding: 8px 10px;
  border-radius: 6px;
  border: 1px solid #bfdbfe;
  background: #eff6ff;
  color: #1e3a8a;
  font-size: 12px;
  line-height: 1.45;
}

.approval-split__schedule-badge {
  flex: 0 0 auto;
  padding: 1px 6px;
  border-radius: 4px;
  background: #dbeafe;
  color: #1d4ed8;
  font-size: 11px;
  font-weight: 600;
}

.approval-split__schedule-hint-text {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

/* 增量 cs：同一 tip 框内序号分条 */
.approval-split__schedule-hint-line {
  display: block;
}

.approval-split__splitter {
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

/* 增量 dq：收起后分缝变窄轨，专放 › */
.approval-split__splitter.is-collapse-rail {
  flex: 0 0 16px;
  width: 16px;
  margin: 0;
  cursor: default;
}

.approval-split__splitter::before {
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

.approval-split__splitter.is-collapse-rail::before {
  display: none;
}

.approval-split__splitter:hover::before,
.approval-split__splitter:focus-visible::before,
.approval-split.is-split-dragging .approval-split__splitter::before {
  width: 2px;
  background: #60a5fa;
}

/**
 * 增量 dq：半圆页签居中挂在分缝上（与申请同源）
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

.approval-split__right {
  flex: 1 1 0;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.approval-split__right-scroll {
  flex: 1 1 auto;
  min-height: 0;
  /* 增量 cl：右表列多，表体横滚由 .lines-table-wrap；外层仍竖滚 */
  overflow-x: hidden;
  overflow-y: auto;
  padding-right: 2px;
  display: flex;
  flex-direction: column;
  gap: 0;
}

.modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 24px;
  background: #fafafa;
  border-bottom: 1px solid #f0f0f0;
}

.modal-title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  color: #111827;
}

.modal-close {
  width: 32px;
  height: 32px;
  border: none;
  background: none;
  font-size: 22px;
  color: #6b7280;
  cursor: pointer;
}

.modal-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: 20px 24px;
}

.batch-hint {
  flex-shrink: 0;
  margin: 0 0 12px;
  font-size: 13px;
  color: #2563eb;
}

.approval-credit-strip {
  margin: 0 0 12px;
}

/* 增量 cl：右顶学分条与批量区间距 */
.approval-credit-strip--right {
  flex-shrink: 0;
  margin: 0 0 10px;
}

/*
 * 增量 ct：右栏图示1上钉（对齐重提 resubmit-credit-strip--pin）
 * 不滚，避免 sticky 透出操作钮
 */
.approval-credit-strip--pin {
  flex-shrink: 0;
  margin: 0 0 10px;
  padding: 0 0 8px;
  background: #fff;
  border-bottom: 1px solid #e5e7eb;
  z-index: 2;
}

.modal-body__scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding-right: 2px;
}

.lines-summary {
  margin-bottom: 16px;
}

.lines-summary-actions {
  display: flex;
  justify-content: flex-start;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
}

.lines-table-wrap {
  /* 增量 ac：短列表头完整优先，不足时横滚，勿裁表头 */
  overflow-x: auto;
  border: 1px solid #e5e7eb;
  border-radius: 6px;
}

/* 增量 ce/cm：分栏右表禁止横滑，列宽自适应 */
.approval-split__right .lines-table-wrap {
  overflow-x: hidden;
}

.lines-table {
  width: 100%;
  /* @deprecated 增量 cm/cn：硬底会撑出横滑；分栏/左表用更高权重覆盖为 0 */
  min-width: 1100px;
  table-layout: fixed;
  border-collapse: collapse;
  font-size: 11px;
}

/* 增量 cd/ce/cm：精简列 + 取消硬底，跟右栏宽度 */
.lines-table--split {
  min-width: 0;
  width: 100%;
}

/* 增量 ci：课程信息五列（课号/课名/学分/分组/修读方式）间距更匀；红框列不动 */
.lines-table--split .col-code {
  width: 6.5em;
  min-width: 6em;
  padding-left: 8px;
  padding-right: 8px;
}

.lines-table--split .col-name {
  width: 10%;
  min-width: 0;
  padding-left: 8px;
  padding-right: 8px;
}

.lines-table--split .col-credits {
  width: 3.5em;
  min-width: 3.2em;
  padding-left: 8px;
  padding-right: 8px;
}

.lines-table--split .col-group {
  width: 11%;
  min-width: 0;
  padding-left: 8px;
  padding-right: 8px;
}

.lines-table--split .col-study-mode {
  width: 7em;
  min-width: 6.5em;
  padding-left: 8px;
  padding-right: 10px;
}

.lines-table th,
.lines-table td {
  padding: 5px 6px;
  border-bottom: 1px solid #f3f4f6;
  text-align: left;
  vertical-align: middle;
}

/* 单元格内容可省略；表头禁止 ellipsis 缩写 */
.lines-table td {
  overflow: hidden;
  text-overflow: ellipsis;
}

.lines-table th.col-seats,
.lines-table th.col-course-type,
.lines-table th.col-app-type,
.lines-table th.col-op,
.lines-table td.col-op,
.lines-table td.op-cell,
.lines-table th.col-line-comment,
.lines-table td.col-line-comment {
  overflow: visible;
  text-overflow: clip;
  white-space: nowrap;
  /* 低于 sticky 学分条，避免滚动时操作钮透出 */
  position: relative;
  z-index: 0;
}

.lines-table th {
  background: #f9fafb;
  font-weight: 600;
  color: #374151;
  white-space: nowrap;
  overflow: visible;
  text-overflow: clip;
}

.lines-table tbody tr:last-child td {
  border-bottom: none;
}

.col-check {
  width: 28px;
  text-align: center;
  padding-left: 4px;
  padding-right: 2px;
}

.col-index {
  width: 3.2em;
  min-width: 3.2em;
  text-align: center;
  font-variant-numeric: tabular-nums;
  color: #6b7280;
}

.col-app-type {
  width: 5.5em;
  min-width: 5em;
  white-space: nowrap;
}

/* 增量 bi：申请类型三色胶囊（与详情同源） */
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

.col-course-type {
  /* 增量 cd：中间课程信息列已去掉课程类型；保留样式供旧引用 */
  width: 5em;
  min-width: 4.5em;
  white-space: nowrap;
}

.col-study-mode {
  width: 7.5em;
  min-width: 6.5em;
  white-space: nowrap;
}

.col-code {
  width: 7em;
  min-width: 6.5em;
  white-space: nowrap;
}

.col-name {
  width: 10%;
  max-width: none;
  white-space: nowrap;
}

.col-credits {
  width: 3.5em;
  min-width: 3.5em;
  white-space: nowrap;
  text-align: center;
}

.col-group {
  width: 7em;
  max-width: none;
  white-space: nowrap;
}

.col-week {
  width: 4.5em;
  min-width: 4em;
  white-space: nowrap;
}

.col-time {
  width: 22%;
  max-width: none;
}

/* 任课教师：加宽左移，尽量全文少缩写（与详情对齐） */
.col-lecturer {
  width: 12em;
  min-width: 10em;
  max-width: none;
  white-space: normal;
  overflow: visible;
  text-overflow: clip;
  text-align: left;
  word-break: break-word;
}

/** 是否需要退费（增量 dn）：通用列宽，供非 --full 表继承 */
.col-refund-need {
  width: 7.5em;
  min-width: 7em;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.col-seats {
  width: 9.5em;
  min-width: 9em;
  white-space: nowrap;
  text-align: center;
  overflow: visible;
  text-overflow: clip;
}

.seat-status {
  display: inline-block;
  white-space: nowrap;
  line-height: 1.3;
}

.seat-status.open {
  color: #15803d;
}

.seat-status.full {
  color: #b91c1c;
}

.col-op,
.op-cell {
  /* 增量 as：加宽操作列，容纳三 radio 单行 */
  width: 18em;
  min-width: 16em;
  white-space: nowrap;
  vertical-align: middle;
  overflow: visible;
  text-overflow: clip;
  padding-right: 16px;
}

/* 增量 ce/cg：分栏右表操作列跟三行竖排收窄 */
.lines-table--split th.col-op,
.lines-table--split td.col-op,
.lines-table--split td.op-cell {
  width: 6.5em;
  min-width: 0;
  white-space: normal;
  padding-right: 8px;
  vertical-align: top;
}

.lines-table--split .radio-group.line-op-radios {
  flex-direction: column;
  flex-wrap: nowrap;
  align-items: flex-start;
  gap: 4px;
}

.lines-table--split .col-seats {
  width: 7em;
  min-width: 0;
}

.lines-table--split .col-line-comment {
  width: 6.5em;
  min-width: 0;
  padding-left: 8px;
}

.col-line-comment {
  width: 8em;
  min-width: 7em;
  white-space: nowrap;
  vertical-align: middle;
  overflow: visible;
  text-overflow: clip;
  /* 与操作列拉开间距 */
  padding-left: 12px;
}

.line-comment-btn {
  flex-shrink: 0;
  padding: 0;
  border: none;
  background: none;
  font-size: 12px;
  color: #2563eb;
  cursor: pointer;
  white-space: nowrap;
}

.line-comment-btn:hover {
  color: #1d4ed8;
  text-decoration: underline;
}

.line-comment-btn.has-comment {
  color: #0f766e;
}

.cr-time-venue {
  line-height: 1.3;
  max-width: none;
}

.cr-time-venue-line {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.cr-time-venue-line + .cr-time-venue-line {
  margin-top: 1px;
}

/* 增量 cl：右表上课时间地点多行 */
.time-venue-line {
  white-space: nowrap;
  line-height: 1.3;
}

.time-venue-line + .time-venue-line {
  margin-top: 1px;
}

/*
 * 增量 cm/co：全列右表跟栏宽无横滑；
 * co：各列显式 % 约满 100%，弹性给课名/时间/教师，避免剩余宽堆中间把评价意见顶贴右缘
 */
.lines-table--full {
  min-width: 0;
  width: 100%;
  table-layout: fixed;
}

.lines-table--full .col-check {
  width: 2.5%;
  min-width: 0;
  padding-left: 2px;
  padding-right: 2px;
}

.lines-table--full .col-index {
  width: 3%;
  min-width: 0;
}

.lines-table--full .col-app-type {
  width: 5.5%;
  min-width: 0;
}

.lines-table--full .col-code {
  width: 6.5%;
  min-width: 0;
  padding-left: 3px;
  padding-right: 3px;
}

.lines-table--full .col-name,
.lines-table--full .col-group,
.lines-table--full .col-time,
.lines-table--full .col-lecturer,
.lines-table--full .col-course-type {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.lines-table--full .col-name {
  width: 12%;
}

.lines-table--full .col-course-type {
  width: 5.5%;
}

.lines-table--full .col-credits {
  width: 3%;
  min-width: 0;
  padding-left: 2px;
  padding-right: 2px;
}

.lines-table--full .col-group {
  width: 7%;
}

.lines-table--full .col-week {
  width: 3.5%;
  min-width: 0;
}

/* 增量 dn：略收时间/教师，给「是否需要退费」腾位 */
.lines-table--full .col-time {
  width: 12%;
  max-width: none;
}

.lines-table--full .col-lecturer {
  width: 8%;
  white-space: nowrap;
}

/**
 * 是否需要退费（增量 dn / do）
 * 右表在任课教师与操作之间；do：略加宽并禁外溢叠操作列
 */
.lines-table--full .col-refund-need {
  width: 8%;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-variant-numeric: tabular-nums;
}

.lines-table--full th.col-refund-need {
  overflow: hidden;
  text-overflow: clip;
}

/* 增量 cp：名额列加宽，表头「可选名额/总名额」尽量完整 */
.lines-table--full .col-seats {
  width: 9.5%;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.lines-table--full th.col-seats {
  white-space: normal;
  line-height: 1.25;
  word-break: keep-all;
}

.lines-table--full .time-venue-line {
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 操作 / 评价意见：紧凑跟随；增量 cp：禁止 radio 溢出遮挡名额 */
.lines-table--full th.col-op,
.lines-table--full td.col-op,
.lines-table--full td.op-cell {
  width: 8%;
  min-width: 0;
  padding-left: 6px;
  padding-right: 4px;
  overflow: hidden;
  text-overflow: clip;
}

.lines-table--full .col-line-comment {
  width: 8.5%;
  min-width: 0;
  padding-left: 4px;
  padding-right: 6px;
}

/*
 * 增量 cn/cx：左栏课程信息表（七列含课程类别）样式须在通用规则之后，
 * 双 class 盖过 min-width:1100 与各列 min-width，禁止横滑
 */
.lines-table-wrap.lines-table-wrap--left-info {
  /* 增量 cx：信息表在课表之上，去掉原「在 tip 下」的上边距依赖 */
  margin-top: 0;
  margin-bottom: 8px;
  overflow-x: hidden;
}

.lines-table.lines-table--left-info {
  min-width: 0;
  width: 100%;
  table-layout: fixed;
}

.lines-table.lines-table--left-info th,
.lines-table.lines-table--left-info td {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding-left: 4px;
  padding-right: 4px;
}

.lines-table.lines-table--left-info .col-index {
  width: 2.4em;
  min-width: 0;
}

.lines-table.lines-table--left-info .col-code {
  width: 12%;
  min-width: 0;
}

.lines-table.lines-table--left-info .col-name {
  width: 22%;
  min-width: 0;
  max-width: none;
}

.lines-table.lines-table--left-info .col-credits {
  width: 2.6em;
  min-width: 0;
  text-align: center;
}

.lines-table.lines-table--left-info .col-group {
  width: 16%;
  min-width: 0;
  max-width: none;
}

.lines-table.lines-table--left-info .col-study-mode {
  width: 16%;
  min-width: 0;
}

/* 增量 cx：左表末列「课程类别」 */
.lines-table.lines-table--left-info .col-course-category {
  width: 14%;
  min-width: 0;
  text-align: center;
}

.radio-group.line-op-radios {
  /* 增量 cg：通过 / 不通过 / 已驳回 三小行竖排 */
  display: inline-flex;
  flex-direction: column;
  flex-wrap: nowrap;
  align-items: flex-start;
  gap: 4px;
  white-space: nowrap;
}

.radio-group.line-op-radios .radio-item {
  flex-shrink: 0;
  font-size: 12px;
  gap: 4px;
  white-space: nowrap;
}

.radio-group.line-op-radios .radio-item.is-locked {
  opacity: 0.55;
  cursor: not-allowed;
}

/* 增量 bq：已取消只读胶囊（对齐详情/重提灰样式） */
.decision-capsule {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}

.decision-capsule--cancelled {
  background: #f3f4f6;
  color: #6b7280;
}

.lines-table tbody tr.is-decision-locked td {
  background: #f3f4f6;
  color: #6b7280;
}

.lines-table tbody tr.is-decision-locked .line-comment-btn:disabled,
.lines-table tbody tr.is-decision-locked input:disabled {
  cursor: not-allowed;
}


.form-table {
  border: 1px solid #e5e7eb;
  border-radius: 4px;
  overflow: hidden;
}

.form-table--after-lines {
  margin-top: 16px;
}

.form-row {
  display: grid;
  grid-template-columns: 140px 1fr;
  border-bottom: 1px solid #e5e7eb;
}

.form-row:last-child {
  border-bottom: none;
}

.form-label {
  padding: 14px 16px;
  background: #f9fafb;
  font-size: 13px;
  color: #374151;
  font-weight: 500;
  display: flex;
  align-items: flex-start;
}

.form-value {
  padding: 14px 16px;
  background: #fff;
}

.radio-group {
  display: flex;
  flex-wrap: wrap;
  gap: 16px 24px;
}

.radio-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: #374151;
  cursor: pointer;
}

.checkbox-row {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: #374151;
  cursor: pointer;
}

.bill-option-value {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
}

.bill-option-hint {
  margin: 0;
  max-width: 420px;
  font-size: 12px;
  line-height: 1.5;
  color: #6b7280;
}

.comments-box {
  position: relative;
  border: 1px solid #d1d5db;
  border-radius: 4px;
  background: #fff;
}

.comments-input {
  width: 100%;
  min-height: 120px;
  padding: 10px 12px 36px;
  border: none;
  resize: vertical;
  font-size: 13px;
  font-family: inherit;
  box-sizing: border-box;
  outline: none;
}

.comments-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 10px 8px;
}

.presets-wrap {
  position: relative;
}

.preset-btn {
  padding: 2px 8px;
  border: 1px solid #d1d5db;
  border-radius: 4px;
  background: #f9fafb;
  font-size: 12px;
  color: #374151;
  cursor: pointer;
}

.char-count {
  font-size: 12px;
  color: #9ca3af;
}

.approval-attachments {
  margin: 16px 0 8px;
}

.approval-attachments .section-bar {
  margin: 0 0 12px;
  padding: 8px 12px;
  background: #f3f4f6;
  border-radius: 4px;
  font-size: 15px;
  font-weight: 700;
  color: #1f2937;
}

.approval-attachments .attachment-panel {
  padding: 0 4px;
}

.approval-attachments .attachment-label {
  font-size: 13px;
  color: #374151;
}

.approval-attachments .optional {
  color: #9ca3af;
  font-weight: 400;
}

.approval-attachments .detail-attach-list {
  list-style: none;
  margin: 8px 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.approval-attachments .detail-attach-item {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}

.approval-attachments .detail-attach-size {
  font-size: 12px;
  color: #6b7280;
}

.approval-attachments .attachment-file-row {
  margin-top: 8px;
  font-size: 13px;
  color: #6b7280;
}

.form-error {
  margin: 12px 0 0;
  font-size: 13px;
  color: #dc2626;
}

.modal-footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 12px;
  padding: 16px 24px;
  border-top: 1px solid #f0f0f0;
}

/** @deprecated 增量 cd：底栏预览按钮已取消，样式保留 */
.approval-preview-btn {
  flex-shrink: 0;
}

.modal-footer-hints {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.application-schedule-preview-footer {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
}

.application-schedule-preview-footer__tip {
  flex: 1;
  min-width: 0;
  margin: 0;
  padding: 8px 10px;
  display: flex;
  align-items: flex-start;
  gap: 8px;
  border-radius: 8px;
  background: #eff6ff;
  border: 1px solid #bfdbfe;
  font-size: 12px;
  line-height: 1.5;
  color: #1e40af;
  text-align: left;
}

.application-schedule-preview-footer__badge {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 6px;
  border-radius: 4px;
  background: #2563eb;
  color: #fff;
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
}

.application-schedule-preview-footer__text {
  flex: 1;
  min-width: 0;
  font-weight: 600;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.application-schedule-preview-footer__line {
  display: block;
}

.credit-soft-hint {
  margin: 0;
  font-size: 13px;
  color: #b45309;
  line-height: 1.35;
}

.credit-gate-hint {
  margin: 0;
  font-size: 13px;
  color: #dc2626;
  line-height: 1.35;
}

.modal-footer-actions {
  display: flex;
  gap: 8px;
  flex-shrink: 0;
}

.btn-primary:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.btn {
  height: 32px;
  padding: 0 16px;
  border-radius: 6px;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
}

.btn-sm {
  height: 26px;
  padding: 0 8px;
  font-size: 12px;
  border: 1px solid #d1d5db;
  border-radius: 6px;
  background: #fff;
  color: #374151;
  cursor: pointer;
}

.btn-sm:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.btn-sm.active {
  border-color: #2563eb;
  color: #2563eb;
  background: #eff6ff;
}

.btn-outline {
  border-color: #d1d5db;
  background: #fff;
  color: #374151;
}

.btn-primary {
  background: #2563eb;
  color: #fff;
  border: 1px solid #2563eb;
}

.btn-default {
  background: #fff;
  color: #374151;
  border: 1px solid #d1d5db;
}
</style>

<style>
/* Teleport 到 body，不受 modal-body / form-table overflow 裁切 */
.add-drop-approval-preset-list {
  min-width: 280px;
  max-width: 420px;
  max-height: min(320px, calc(100vh - 24px));
  overflow-y: auto;
  background: #fff;
  border: 1px solid #e5e7eb;
  border-radius: 6px;
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.12);
  padding: 6px 0;
  box-sizing: border-box;
}

.add-drop-approval-preset-item {
  display: block;
  width: 100%;
  padding: 10px 14px;
  border: none;
  background: none;
  text-align: left;
  font-size: 12px;
  line-height: 1.45;
  color: #374151;
  cursor: pointer;
  box-sizing: border-box;
  white-space: normal;
  word-break: break-word;
}

.add-drop-approval-preset-item:hover {
  background: #f3f4f6;
}
</style>

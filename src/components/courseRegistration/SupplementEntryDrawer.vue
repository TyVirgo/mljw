<script setup>
import { ref, watch, computed } from 'vue'
import ApplicationDetailDrawer from '../common/ApplicationDetailDrawer.vue'
import CourseRegistrationCallout from './CourseRegistrationCallout.vue'
import WhitelistStudentPickModal from './WhitelistStudentPickModal.vue'
import WhitelistCoursePickModal from './WhitelistCoursePickModal.vue'
import AcademicSessionMonthPicker from './AcademicSessionMonthPicker.vue'
import { useAppI18n } from '../../composables/useAppI18n.js'
import {
  updateSupplementEntry,
  addStudentToSupplementList,
  sendSupplementInvite,
  SUPPLEMENT_INVITE_HOURS,
  normalizeWhitelistEntry,
  FUTURE_ELECTIVE_ME_CATEGORY_KEYS,
  PREREQ_WAIVER_MODE_CONCURRENT,
  PREREQ_WAIVER_MODE_DEFERRED,
  normalizePrereqWaiverMode,
} from '../../data/courseRegistration/supplementListQueue.js'
import { formatIntakeBatch } from '../../data/intakeSets.js'
import { getCourseByCode } from '../../data/courseRegistration/selectableCourses.js'
import {
  formatWhitelistSectionTag,
  formatWhitelistSectionTagTitle,
  normalizeWhitelistSectionRefs,
} from '../../data/courseRegistration/whitelistSectionRefs.js'
import { getActiveBatch, formatRoundRange } from '../../data/courseRegistration/registrationBatches.js'
import { resolveEffectiveAddDropWindow } from '../../data/courseRegistration/sessionRegistrationSchedules.js'

const props = defineProps({
  visible: Boolean,
  /** null = 新增模式 */
  entry: { type: Object, default: null },
})

const emit = defineEmits(['close', 'saved'])

const { t, isZh } = useAppI18n()

/**
 * 增量 bq：已选分组标签正文（课程名 + 分组全程）
 * @param {{ courseCode?: string, sectionCode?: string }} ref
 */
function sectionTagLabel(ref) {
  return formatWhitelistSectionTag(ref, t, { isZh: isZh.value })
}

/**
 * 增量 bq：悬停仍显示课号 · 分组号
 * @param {{ courseCode?: string, sectionCode?: string }} ref
 */
function sectionTagTitle(ref) {
  return formatWhitelistSectionTagTitle(ref)
}

const isCreate = computed(() => !props.entry?.id)
const form = ref(createEmptyForm())
const formError = ref('')
const pickerOpen = ref(false)
const coursePickerOpen = ref(false)
/** @type {import('vue').Ref<'prereq'|'futureMandatory'|'coreSwitchAdd'|'coreSwitchRetake'|'internshipConcurrent'>} */
const coursePickerMode = ref('prereq')
/** 新增：多选学生；编辑：单人展示 */
const selectedStudents = ref([])

function createEmptyForm() {
  return {
    // 增量 bn：延期开门默认不勾选
    supplement: false,
    canAdd: false,
    canDrop: false,
    canRetake: false,
    bypassPrerequisite: false,
    /** 增量 br：先修豁免模式；新增默认同修 */
    prereqWaiverMode: PREREQ_WAIVER_MODE_CONCURRENT,
    /** @deprecated 增量 bo：表单改为超毕业付费；保留字段兼容旧行加载 */
    bypassCreditMax: false,
    creditBypassExtra: 3,
    allowFutureMandatory: false,
    futureMandatorySections: [],
    /** 增量 bp：实习期间可修其他课 */
    allowInternshipConcurrentCourses: false,
    internshipConcurrentSections: [],
    allowCoreSectionSwitchAdd: false,
    coreSectionSwitchAddSections: [],
    /** @deprecated 重修换组已下线；保留字段避免旧逻辑报错，恒为 false */
    allowCoreSectionSwitchRetake: false,
    coreSectionSwitchRetakeSections: [],
    allowFutureElective: false,
    /** 增量 bo：超出毕业学分的选修课付费申请 */
    allowGradExcessPaidElective: false,
    allowDropBelowCreditMin: false,
    /** 退课破最低：学分地板 0–11 */
    dropBelowCreditMinFloor: 0,
    futureElectiveGeCredits: 3,
    futureElectiveMeCredits: 3,
    futureElectiveMeCategoryKeys: [],
    gradExcessPaidGeCredits: 1,
    gradExcessPaidMeCredits: 1,
    gradExcessPaidMeCategoryKeys: [],
    prereqCourseCodes: [],
    prereqValidUntil: '',
    permissionHours: {
      supplement: SUPPLEMENT_INVITE_HOURS,
      canAdd: SUPPLEMENT_INVITE_HOURS,
      canDrop: SUPPLEMENT_INVITE_HOURS,
      canRetake: SUPPLEMENT_INVITE_HOURS,
      bypassPrerequisite: SUPPLEMENT_INVITE_HOURS,
    },
    remark: '',
    sendInviteOnSave: true,
  }
}

const meCategoryOptions = FUTURE_ELECTIVE_ME_CATEGORY_KEYS.map((key) => ({
  key,
  labelKey: `courseRegistration.whitelist.futureElectiveMeCat.${key}`,
}))

function isMeCategoryChecked(key) {
  return (form.value.futureElectiveMeCategoryKeys || []).includes(key)
}

function toggleMeCategory(key, checked) {
  const set = new Set(form.value.futureElectiveMeCategoryKeys || [])
  if (checked) set.add(key)
  else set.delete(key)
  form.value.futureElectiveMeCategoryKeys = [...set]
}

/** 超毕业付费：ME 类别是否勾选 */
function isPaidMeCategoryChecked(key) {
  return (form.value.gradExcessPaidMeCategoryKeys || []).includes(key)
}

/** 超毕业付费：切换 ME 类别 */
function togglePaidMeCategory(key, checked) {
  const set = new Set(form.value.gradExcessPaidMeCategoryKeys || [])
  if (checked) set.add(key)
  else set.delete(key)
  form.value.gradExcessPaidMeCategoryKeys = [...set]
}

function toSessionValue(raw) {
  const s = String(raw || '').trim()
  if (/^\d{4}\/\d{2}$/.test(s)) return s
  const m = s.match(/^(\d{4})-(\d{2})/)
  if (m) return `${m[1]}/${m[2]}`
  return ''
}

/** 保存前：父项小时数同步到已开的邀请门子权限 */
function syncGatedHoursFromParent(hours) {
  const parent = Number(hours.supplement) > 0 ? Number(hours.supplement) : SUPPLEMENT_INVITE_HOURS
  return {
    ...hours,
    supplement: parent,
    canAdd: parent,
    canDrop: parent,
    canRetake: parent,
  }
}

watch(
  () => [props.visible, props.entry],
  () => {
    if (!props.visible) return
    formError.value = ''
    pickerOpen.value = false
    coursePickerOpen.value = false
    if (!props.entry?.id) {
      form.value = createEmptyForm()
      selectedStudents.value = []
      return
    }
    const n = normalizeWhitelistEntry(props.entry)
    const hours = { ...createEmptyForm().permissionHours }
    for (const perm of n.permissions || []) {
      if (perm.validHours != null) hours[perm.key] = perm.validHours
    }
    // 编辑展示以父项时长为准
    const parentHours =
      hours.supplement != null && Number(hours.supplement) > 0
        ? Number(hours.supplement)
        : SUPPLEMENT_INVITE_HOURS
    hours.supplement = parentHours
    const prereq = (n.permissions || []).find((p) => p.key === 'bypassPrerequisite')
    selectedStudents.value = [
      {
        studentId: n.studentId,
        studentName: n.studentName,
        programme: n.programme,
        intake: n.intake,
      },
    ]
    const parentOn = n.supplement !== false
    form.value = {
      supplement: parentOn,
      canAdd: parentOn && n.canAdd,
      canDrop: parentOn && n.canDrop,
      canRetake: parentOn && n.canRetake,
      bypassPrerequisite: n.bypassPrerequisite,
      // 旧行无模式 → 延后；新勾选默认在 createEmptyForm 为同修
      prereqWaiverMode: n.bypassPrerequisite
        ? normalizePrereqWaiverMode(n.prereqWaiverMode || prereq?.prereqWaiverMode)
        : PREREQ_WAIVER_MODE_CONCURRENT,
      bypassCreditMax: false,
      creditBypassExtra: n.creditBypassExtra > 0 ? n.creditBypassExtra : 3,
      allowFutureMandatory: n.allowFutureMandatory,
      futureMandatorySections: normalizeWhitelistSectionRefs(n.futureMandatorySections),
      allowInternshipConcurrentCourses: n.allowInternshipConcurrentCourses,
      internshipConcurrentSections: normalizeWhitelistSectionRefs(
        n.internshipConcurrentSections,
      ),
      allowCoreSectionSwitchAdd: parentOn && n.canAdd && n.allowCoreSectionSwitchAdd,
      coreSectionSwitchAddSections: normalizeWhitelistSectionRefs(
        n.coreSectionSwitchAddSections,
      ),
      allowCoreSectionSwitchRetake: false,
      coreSectionSwitchRetakeSections: [],
      allowFutureElective: n.allowFutureElective,
      allowGradExcessPaidElective: n.allowGradExcessPaidElective,
      allowDropBelowCreditMin: n.allowDropBelowCreditMin,
      dropBelowCreditMinFloor:
        n.dropBelowCreditMinFloor != null && Number.isFinite(Number(n.dropBelowCreditMinFloor))
          ? Math.min(11, Math.max(0, Math.floor(Number(n.dropBelowCreditMinFloor))))
          : 0,
      futureElectiveGeCredits:
        n.futureElectiveGeCredits > 0 ? n.futureElectiveGeCredits : 3,
      futureElectiveMeCredits:
        n.futureElectiveMeCredits > 0 ? n.futureElectiveMeCredits : 3,
      futureElectiveMeCategoryKeys: [...(n.futureElectiveMeCategoryKeys || [])],
      gradExcessPaidGeCredits:
        n.gradExcessPaidGeCredits > 0 ? n.gradExcessPaidGeCredits : 1,
      gradExcessPaidMeCredits:
        n.gradExcessPaidMeCredits > 0 ? n.gradExcessPaidMeCredits : 1,
      gradExcessPaidMeCategoryKeys: [...(n.gradExcessPaidMeCategoryKeys || [])],
      prereqCourseCodes: [...(prereq?.courseCodes || [])],
      prereqValidUntil: toSessionValue(prereq?.validUntil || ''),
      permissionHours: hours,
      remark: n.remark || '',
      sendInviteOnSave: false,
    }
  },
  { immediate: true },
)

const title = computed(() => {
  if (isCreate.value) return t('courseRegistration.whitelist.createTitle')
  return props.entry?.studentName || t('courseRegistration.whitelist.editTitle')
})

/** 新增须先选学生才能配权限；编辑始终可配 */
const permissionsLocked = computed(
  () => Boolean(isCreate.value) && !(selectedStudents.value || []).length,
)

/**
 * 右列只读：当前学期/批次加退课申请窗口时段
 * 增量 bm
 */
const applicationWindowRangeText = computed(() => {
  const batch = getActiveBatch()
  const win = resolveEffectiveAddDropWindow(batch)
  const text = formatRoundRange(win)
  if (!text || text === '—') return t('courseRegistration.whitelist.applicationWindowUnset')
  return text
})

/**
 * 性别文案（与选人弹框同源）
 * @param {string} gender
 */
function genderLabel(gender) {
  if (gender === 'M') return t('courseRegistration.result.genderMale')
  if (gender === 'F') return t('courseRegistration.result.genderFemale')
  return gender || '—'
}

/**
 * 已选学生副行：学号·性别·学院·专业·入学批次
 * @param {object} stu
 */
function studentMetaLine(stu) {
  if (!stu) return ''
  return [
    stu.studentId || '—',
    genderLabel(stu.gender),
    stu.faculty || '—',
    stu.programme || '—',
    formatIntakeBatch(stu.intake) || '—',
  ].join(' · ')
}

/** 已选学生专业（供选课弹框过滤；多生取并集） */
const selectedStudentProgrammes = computed(() => {
  const set = new Set()
  for (const stu of selectedStudents.value || []) {
    const p = String(stu.programme || '').trim()
    if (p) set.add(p)
  }
  return [...set]
})

const subtitle = computed(() => {
  if (isCreate.value) {
    const n = selectedStudents.value.length
    if (!n) return ''
    if (n === 1) {
      const s = selectedStudents.value[0]
      const intake = formatIntakeBatch(s.intake) || s.intake
      return `${s.studentId} · ${s.programme || '—'}/${intake || '—'}`
    }
    return t('courseRegistration.result.selectedStudents', { count: n })
  }
  const s = selectedStudents.value[0]
  if (!s?.studentId) return ''
  const intake = formatIntakeBatch(s.intake) || s.intake
  return `${s.studentId} · ${s.programme || '—'}/${intake || '—'}`
})

function onSupplementChange() {
  if (!form.value.supplement) {
    // 仅清空加退课二级动作；换组等一级权限独立保留
    form.value.canAdd = false
    form.value.canDrop = false
    form.value.canRetake = false
    form.value.allowCoreSectionSwitchRetake = false
    form.value.coreSectionSwitchRetakeSections = []
  } else {
    form.value.canAdd = true
    form.value.canDrop = true
    form.value.canRetake = true
  }
}

/**
 * 可加课变更：换组已升为一级，不再随可加课清空
 * @deprecated 原逻辑会清空换组；保留空处理避免旧引用
 */
function onCanAddChange() {
  // 换组与可加课解耦后无联动清空
}

/** @deprecated 重修下已无换组；保留空处理避免旧 @change 引用 */
function onCanRetakeChange() {
  form.value.allowCoreSectionSwitchRetake = false
  form.value.coreSectionSwitchRetakeSections = []
}

function onCoreSwitchAddChange() {
  if (!form.value.allowCoreSectionSwitchAdd) {
    form.value.coreSectionSwitchAddSections = []
  }
}

function onFutureMandatoryChange() {
  if (!form.value.allowFutureMandatory) {
    form.value.futureMandatorySections = []
  }
}

/** 取消实习并发权限时清空已选课组 */
function onInternshipConcurrentChange() {
  if (!form.value.allowInternshipConcurrentCourses) {
    form.value.internshipConcurrentSections = []
  }
}

function onPickStudents(rows) {
  selectedStudents.value = Array.isArray(rows) ? rows.map((r) => ({ ...r })) : []
  formError.value = ''
}

function removeStudent(studentId) {
  selectedStudents.value = selectedStudents.value.filter((s) => s.studentId !== studentId)
  formError.value = ''
}

function openStudentPicker() {
  pickerOpen.value = true
}

function openCoursePicker(mode = 'prereq') {
  if (permissionsLocked.value) {
    formError.value = t('courseRegistration.whitelist.permissionsNeedStudent')
    return
  }
  coursePickerMode.value = mode
  coursePickerOpen.value = true
}

function onCoursesPicked(payload) {
  if (coursePickerMode.value === 'prereq') {
    form.value.prereqCourseCodes = [...(payload || [])]
  } else if (coursePickerMode.value === 'futureMandatory') {
    form.value.futureMandatorySections = normalizeWhitelistSectionRefs(payload)
  } else if (coursePickerMode.value === 'coreSwitchAdd') {
    form.value.coreSectionSwitchAddSections = normalizeWhitelistSectionRefs(payload)
  } else if (coursePickerMode.value === 'coreSwitchRetake') {
    form.value.coreSectionSwitchRetakeSections = normalizeWhitelistSectionRefs(payload)
  } else if (coursePickerMode.value === 'internshipConcurrent') {
    form.value.internshipConcurrentSections = normalizeWhitelistSectionRefs(payload)
  }
  coursePickerOpen.value = false
}

function removePrereqCode(code) {
  form.value.prereqCourseCodes = (form.value.prereqCourseCodes || []).filter((c) => c !== code)
}

function removeSectionRef(listKey, ref) {
  const key = `${ref.courseCode}::${ref.sectionCode}`
  form.value[listKey] = normalizeWhitelistSectionRefs(form.value[listKey] || []).filter(
    (r) => `${r.courseCode}::${r.sectionCode}` !== key,
  )
}

const coursePickerProps = computed(() => {
  const mode = coursePickerMode.value
  const studentProgrammes = selectedStudentProgrammes.value
  if (mode === 'futureMandatory') {
    return {
      selectionUnit: 'section',
      coreOnly: true,
      studentProgrammes,
      selectedCodes: [],
      selectedSections: form.value.futureMandatorySections,
      titleKey: 'courseRegistration.whitelist.futureMandatoryPickTitle',
      hintKey: 'courseRegistration.whitelist.sectionPickHint',
    }
  }
  if (mode === 'coreSwitchAdd' || mode === 'coreSwitchRetake') {
    const sections =
      mode === 'coreSwitchAdd'
        ? form.value.coreSectionSwitchAddSections
        : form.value.coreSectionSwitchRetakeSections
    return {
      selectionUnit: 'section',
      coreOnly: true,
      studentProgrammes,
      selectedCodes: [],
      selectedSections: sections,
      titleKey: 'courseRegistration.whitelist.coreSwitchPickTitle',
      hintKey: 'courseRegistration.whitelist.sectionPickHint',
    }
  }
  // 增量 bp：实习期间可修其他课（必修+选修均可选组）
  if (mode === 'internshipConcurrent') {
    return {
      selectionUnit: 'section',
      coreOnly: false,
      studentProgrammes,
      selectedCodes: [],
      selectedSections: form.value.internshipConcurrentSections,
      titleKey: 'courseRegistration.whitelist.internshipConcurrentPickTitle',
      hintKey: 'courseRegistration.whitelist.sectionPickHint',
    }
  }
  return {
    selectionUnit: 'course',
    coreOnly: false,
    studentProgrammes,
    selectedCodes: form.value.prereqCourseCodes,
    selectedSections: [],
    titleKey: 'courseRegistration.whitelist.prereqCoursePickTitle',
    hintKey: 'courseRegistration.whitelist.prereqCoursePickHint',
  }
})

function buildPatch() {
  const codes = [...(form.value.prereqCourseCodes || [])]
  const permissionUntil = {}
  if (form.value.bypassPrerequisite) {
    permissionUntil.bypassPrerequisite = form.value.prereqValidUntil || ''
  }
  return {
    supplement: form.value.supplement,
    canAdd: form.value.canAdd,
    canDrop: form.value.canDrop,
    canRetake: form.value.canRetake,
    bypassPrerequisite: form.value.bypassPrerequisite,
    prereqWaiverMode: form.value.bypassPrerequisite
      ? normalizePrereqWaiverMode(form.value.prereqWaiverMode)
      : PREREQ_WAIVER_MODE_DEFERRED,
    /** 增量 bo：不再从表单写入学期超分 */
    bypassCreditMax: false,
    bypassCreditMin: false,
    creditBypassExtra: 0,
    allowFutureMandatory: form.value.allowFutureMandatory,
    futureMandatorySections: form.value.allowFutureMandatory
      ? normalizeWhitelistSectionRefs(form.value.futureMandatorySections)
      : [],
    allowInternshipConcurrentCourses: form.value.allowInternshipConcurrentCourses,
    internshipConcurrentSections: form.value.allowInternshipConcurrentCourses
      ? normalizeWhitelistSectionRefs(form.value.internshipConcurrentSections)
      : [],
    allowCoreSectionSwitchAdd:
      form.value.canAdd && form.value.allowCoreSectionSwitchAdd,
    coreSectionSwitchAddSections:
      form.value.canAdd && form.value.allowCoreSectionSwitchAdd
        ? normalizeWhitelistSectionRefs(form.value.coreSectionSwitchAddSections)
        : [],
    allowCoreSectionSwitchRetake: false,
    coreSectionSwitchRetakeSections: [],
    allowFutureElective: form.value.allowFutureElective,
    allowGradExcessPaidElective: form.value.allowGradExcessPaidElective,
    allowDropBelowCreditMin: form.value.allowDropBelowCreditMin,
    dropBelowCreditMinFloor: form.value.allowDropBelowCreditMin
      ? Math.min(11, Math.max(0, Math.floor(Number(form.value.dropBelowCreditMinFloor) || 0)))
      : 0,
    futureElectiveGeCredits: form.value.allowFutureElective
      ? Math.max(1, Number(form.value.futureElectiveGeCredits) || 1)
      : 0,
    futureElectiveMeCredits: form.value.allowFutureElective
      ? Math.max(1, Number(form.value.futureElectiveMeCredits) || 1)
      : 0,
    futureElectiveMeCategoryKeys: form.value.allowFutureElective
      ? [...(form.value.futureElectiveMeCategoryKeys || [])]
      : [],
    gradExcessPaidGeCredits: form.value.allowGradExcessPaidElective
      ? Math.max(1, Number(form.value.gradExcessPaidGeCredits) || 1)
      : 0,
    gradExcessPaidMeCredits: form.value.allowGradExcessPaidElective
      ? Math.max(1, Number(form.value.gradExcessPaidMeCredits) || 1)
      : 0,
    gradExcessPaidMeCategoryKeys: form.value.allowGradExcessPaidElective
      ? [...(form.value.gradExcessPaidMeCategoryKeys || [])]
      : [],
    prereqCourseCodes: codes,
    permissionHours: syncGatedHoursFromParent(form.value.permissionHours),
    permissionUntil,
    remark: form.value.remark,
  }
}

/** 标签：课号 + 分组（按课选择，展示课+分组） */
function prereqTagLabel(code) {
  const c = getCourseByCode(code)
  const groups = Array.isArray(c?.sections) && c.sections.length
    ? c.sections.map((s) => String(s.code || '').trim()).filter(Boolean)
    : []
  if (!groups.length) return code
  return `${code} · ${groups.join('/')}`
}

function handleSave() {
  formError.value = ''
  if (isCreate.value && !selectedStudents.value.length) {
    formError.value = t('courseRegistration.whitelist.studentRequired')
    return
  }
  if (isCreate.value && !String(form.value.remark || '').trim()) {
    formError.value = t('courseRegistration.whitelist.remarkRequired')
    return
  }
  if (
    form.value.supplement &&
    !form.value.canAdd &&
    !form.value.canDrop &&
    !form.value.canRetake
  ) {
    formError.value = t('courseRegistration.whitelist.permissionRequired')
    return
  }
  if (
    !form.value.supplement &&
    !form.value.bypassPrerequisite &&
    !form.value.allowGradExcessPaidElective &&
    !form.value.allowFutureMandatory &&
    !form.value.allowFutureElective &&
    !form.value.allowDropBelowCreditMin &&
    !form.value.allowCoreSectionSwitchAdd &&
    !form.value.allowInternshipConcurrentCourses
  ) {
    formError.value = t('courseRegistration.whitelist.permissionAnyRequired')
    return
  }
  if (form.value.allowGradExcessPaidElective) {
    const ge = Number(form.value.gradExcessPaidGeCredits)
    const me = Number(form.value.gradExcessPaidMeCredits)
    if (!Number.isFinite(ge) || ge < 1 || !Number.isFinite(me) || me < 1) {
      formError.value = t('courseRegistration.whitelist.gradExcessPaidCreditsRequired')
      return
    }
    if (!(form.value.gradExcessPaidMeCategoryKeys || []).length) {
      formError.value = t('courseRegistration.whitelist.gradExcessPaidMeCategoryRequired')
      return
    }
  }
  if (form.value.bypassPrerequisite) {
    if (!(form.value.prereqCourseCodes || []).length) {
      formError.value = t('courseRegistration.whitelist.prereqCoursesRequired')
      return
    }
    if (!String(form.value.prereqValidUntil || '').trim()) {
      formError.value = t('courseRegistration.whitelist.prereqValidUntilRequired')
      return
    }
  }
  if (form.value.allowFutureMandatory) {
    if (!normalizeWhitelistSectionRefs(form.value.futureMandatorySections).length) {
      formError.value = t('courseRegistration.whitelist.futureMandatorySectionsRequired')
      return
    }
  }
  if (form.value.allowInternshipConcurrentCourses) {
    if (!normalizeWhitelistSectionRefs(form.value.internshipConcurrentSections).length) {
      formError.value = t('courseRegistration.whitelist.internshipConcurrentSectionsRequired')
      return
    }
  }
  // 换组空清单 = 该生弹框范围内全部，不再强制必选课组
  if (form.value.allowDropBelowCreditMin) {
    const floor = Number(form.value.dropBelowCreditMinFloor)
    if (!Number.isFinite(floor) || floor < 0 || floor > 11 || Math.floor(floor) !== floor) {
      formError.value = t('courseRegistration.whitelist.dropBelowMinFloorInvalid')
      return
    }
  }
  if (form.value.allowFutureElective) {
    const ge = Number(form.value.futureElectiveGeCredits)
    const me = Number(form.value.futureElectiveMeCredits)
    if (!Number.isFinite(ge) || ge < 1 || !Number.isFinite(me) || me < 1) {
      formError.value = t('courseRegistration.whitelist.futureElectiveCreditsRequired')
      return
    }
    if (!(form.value.futureElectiveMeCategoryKeys || []).length) {
      formError.value = t('courseRegistration.whitelist.futureElectiveMeCategoryRequired')
      return
    }
  }

  const patch = buildPatch()

  if (isCreate.value) {
    const createdIds = []
    let skipped = 0
    for (const stu of selectedStudents.value) {
      const result = addStudentToSupplementList(stu, {
        source: 'manual',
        supplement: form.value.supplement,
        canAdd: form.value.canAdd,
        canDrop: form.value.canDrop,
        canRetake: form.value.canRetake,
        bypassPrerequisite: form.value.bypassPrerequisite,
        prereqWaiverMode: form.value.prereqWaiverMode,
        prereqCourseCodes: form.value.prereqCourseCodes,
        prereqValidUntil: form.value.prereqValidUntil,
        bypassCreditMax: false,
        creditBypassExtra: 0,
        allowFutureMandatory: form.value.allowFutureMandatory,
        futureMandatorySections: form.value.futureMandatorySections,
        allowInternshipConcurrentCourses: form.value.allowInternshipConcurrentCourses,
        internshipConcurrentSections: form.value.internshipConcurrentSections,
        allowCoreSectionSwitchAdd: form.value.allowCoreSectionSwitchAdd,
        coreSectionSwitchAddSections: form.value.coreSectionSwitchAddSections,
        allowCoreSectionSwitchRetake: false,
        coreSectionSwitchRetakeSections: [],
        allowFutureElective: form.value.allowFutureElective,
        allowGradExcessPaidElective: form.value.allowGradExcessPaidElective,
        gradExcessPaidGeCredits: form.value.gradExcessPaidGeCredits,
        gradExcessPaidMeCredits: form.value.gradExcessPaidMeCredits,
        gradExcessPaidMeCategoryKeys: form.value.gradExcessPaidMeCategoryKeys,
        allowDropBelowCreditMin: form.value.allowDropBelowCreditMin,
        dropBelowCreditMinFloor: form.value.dropBelowCreditMinFloor,
        futureElectiveGeCredits: form.value.futureElectiveGeCredits,
        futureElectiveMeCredits: form.value.futureElectiveMeCredits,
        futureElectiveMeCategoryKeys: form.value.futureElectiveMeCategoryKeys,
        remark: form.value.remark,
      })
      if (!result.ok) {
        skipped += 1
        continue
      }
      updateSupplementEntry(result.item.id, patch)
      // 仅勾选延期开门时才发通知起算延期时长
      if (form.value.supplement && form.value.sendInviteOnSave) {
        sendSupplementInvite(result.item.id)
      }
      createdIds.push(result.item.id)
    }
    if (!createdIds.length) {
      formError.value = t('courseRegistration.supplement.alreadyExists')
      return
    }
    if (skipped > 0) {
      window.alert(t('courseRegistration.whitelist.createSkippedExists', { n: skipped }))
    }
    emit('saved', { mode: 'create', ids: createdIds, skippedCount: skipped })
    return
  }

  updateSupplementEntry(props.entry.id, patch)
  emit('saved', { mode: 'edit', id: props.entry.id })
}
</script>

<template>
  <ApplicationDetailDrawer :visible="visible" :title="title" :subtitle="subtitle" @close="emit('close')">
    <div class="form-body">
      <CourseRegistrationCallout variant="info" class="form-hint-callout">
        <p class="hint">{{ t('courseRegistration.whitelist.formHint') }}</p>
      </CourseRegistrationCallout>

      <template v-if="isCreate">
        <label class="field-label">
          {{ t('courseRegistration.whitelist.selectStudent') }}
          <span class="req">*</span>
        </label>
        <div class="student-pick-row">
          <div
            class="tag-field"
            :class="{ 'tag-field--empty': !selectedStudents.length }"
            @click="openStudentPicker"
          >
            <template v-if="selectedStudents.length">
              <span
                v-for="stu in selectedStudents"
                :key="stu.studentId"
                class="tag-chip tag-chip--student"
                :title="studentMetaLine(stu)"
                @click.stop
              >
                <span class="tag-chip-body">
                  <span class="tag-chip-text">{{ stu.studentName || '—' }}</span>
                  <span class="tag-chip-meta">{{ studentMetaLine(stu) }}</span>
                </span>
                <button
                  type="button"
                  class="tag-chip-remove"
                  :aria-label="t('common.delete')"
                  @click.stop="removeStudent(stu.studentId)"
                >
                  ×
                </button>
              </span>
            </template>
            <span v-else class="tag-placeholder">
              {{ t('courseRegistration.whitelist.selectStudentPlaceholder') }}
            </span>
          </div>
          <button type="button" class="btn btn-default" @click="openStudentPicker">
            {{
              selectedStudents.length
                ? t('courseRegistration.batch.specialChangeStudent')
                : t('studentSelect.selectButton')
            }}
          </button>
        </div>
      </template>

      <p v-if="permissionsLocked" class="permissions-lock-tip">
        {{ t('courseRegistration.whitelist.permissionsNeedStudent') }}
      </p>
      <!-- 增量 bn：左列窗口内权限+申请窗口；右列延期开门 -->
      <div class="permission-layout" :class="{ 'is-locked': permissionsLocked }">
        <div class="permission-col permission-col--left">
          <div class="application-window-banner" :title="t('courseRegistration.whitelist.applicationWindowHint')">
            <span class="application-window-banner__label">
              {{ t('courseRegistration.whitelist.applicationWindowLabel') }}
            </span>
            <span class="application-window-banner__range">{{ applicationWindowRangeText }}</span>
          </div>
          <div class="permission-l1">
            <label
              class="checkbox-row"
              :class="{ 'is-disabled': permissionsLocked }"
            >
              <input
                v-model="form.allowCoreSectionSwitchAdd"
                type="checkbox"
                :disabled="permissionsLocked"
                @change="onCoreSwitchAddChange"
              />
              {{ t('courseRegistration.whitelist.perm.allowCoreSectionSwitch') }}
            </label>
            <div v-if="form.allowCoreSectionSwitchAdd" class="section-pick-inline">
              <div
                class="tag-field tag-field--single-line"
                :class="{
                  'tag-field--empty': !(form.coreSectionSwitchAddSections || []).length,
                }"
                @click="openCoursePicker('coreSwitchAdd')"
              >
                <template v-if="(form.coreSectionSwitchAddSections || []).length">
                  <span
                    v-for="ref in form.coreSectionSwitchAddSections"
                    :key="`${ref.courseCode}::${ref.sectionCode}`"
                    class="tag-chip"
                    @click.stop
                  >
                    <span
                      class="tag-chip-text"
                      :title="sectionTagTitle(ref)"
                    >{{ sectionTagLabel(ref) }}</span>
                    <button
                      type="button"
                      class="tag-chip-remove"
                      :aria-label="t('common.delete')"
                      @click.stop="removeSectionRef('coreSectionSwitchAddSections', ref)"
                    >
                      ×
                    </button>
                  </span>
                </template>
                <span v-else class="tag-placeholder">
                  {{ t('courseRegistration.whitelist.sectionPickEmpty') }}
                </span>
              </div>
              <button
                type="button"
                class="btn btn-default"
                @click="openCoursePicker('coreSwitchAdd')"
              >
                {{ t('studentSelect.selectButton') }}
              </button>
            </div>
          </div>
          <div class="permission-l1">
            <label
              class="checkbox-row"
              :class="{ 'is-disabled': permissionsLocked }"
            >
              <input
                v-model="form.bypassPrerequisite"
                type="checkbox"
                :disabled="permissionsLocked"
              />
              {{ t('courseRegistration.whitelist.perm.bypassPrerequisite') }}
            </label>
          </div>
          <div class="permission-l1">
            <label class="checkbox-row" :class="{ 'is-disabled': permissionsLocked }">
              <input
                v-model="form.allowGradExcessPaidElective"
                type="checkbox"
                :disabled="permissionsLocked"
              />
              {{ t('courseRegistration.whitelist.perm.allowGradExcessPaidElective') }}
            </label>
          </div>
          <div class="permission-l1">
            <label
              class="checkbox-row credit-bypass-inline"
              :class="{ 'is-disabled': permissionsLocked }"
            >
              <input
                v-model="form.allowDropBelowCreditMin"
                type="checkbox"
                :disabled="permissionsLocked"
              />
              <span class="credit-bypass-inline-text">
                {{
                  t('courseRegistration.whitelist.perm.allowDropBelowCreditMin') +
                  t('courseRegistration.whitelist.dropBelowMinInlineSep') +
                  t('courseRegistration.whitelist.dropBelowMinFloorLabel')
                }}
                <input
                  v-model.number="form.dropBelowCreditMinFloor"
                  type="number"
                  min="0"
                  max="11"
                  step="1"
                  class="inline-number"
                  :disabled="permissionsLocked || !form.allowDropBelowCreditMin"
                />
                {{ t('courseRegistration.whitelist.dropBelowMinFloorUnit') }}
              </span>
            </label>
          </div>
          <div class="permission-l1">
            <label
              class="checkbox-row"
              :class="{ 'is-disabled': permissionsLocked }"
            >
              <input
                v-model="form.allowFutureMandatory"
                type="checkbox"
                :disabled="permissionsLocked"
                @change="onFutureMandatoryChange"
              />
              {{ t('courseRegistration.whitelist.perm.allowFutureMandatory') }}
            </label>
          </div>
          <div class="permission-l1">
            <label
              class="checkbox-row"
              :class="{ 'is-disabled': permissionsLocked }"
            >
              <input
                v-model="form.allowFutureElective"
                type="checkbox"
                :disabled="permissionsLocked"
              />
              {{ t('courseRegistration.whitelist.perm.allowFutureElective') }}
            </label>
          </div>
          <!-- 增量 bp：实习期间可修其他课程（选具体课组） -->
          <div class="permission-l1">
            <label
              class="checkbox-row"
              :class="{ 'is-disabled': permissionsLocked }"
            >
              <input
                v-model="form.allowInternshipConcurrentCourses"
                type="checkbox"
                :disabled="permissionsLocked"
                @change="onInternshipConcurrentChange"
              />
              {{ t('courseRegistration.whitelist.perm.allowInternshipConcurrentCourses') }}
            </label>
            <div v-if="form.allowInternshipConcurrentCourses" class="section-pick-inline">
              <div
                class="tag-field tag-field--single-line"
                :class="{
                  'tag-field--empty': !(form.internshipConcurrentSections || []).length,
                }"
                @click="openCoursePicker('internshipConcurrent')"
              >
                <template v-if="(form.internshipConcurrentSections || []).length">
                  <span
                    v-for="ref in form.internshipConcurrentSections"
                    :key="`${ref.courseCode}::${ref.sectionCode}`"
                    class="tag-chip"
                    @click.stop
                  >
                    <span
                      class="tag-chip-text"
                      :title="sectionTagTitle(ref)"
                    >{{ sectionTagLabel(ref) }}</span>
                    <button
                      type="button"
                      class="tag-chip-remove"
                      :aria-label="t('common.delete')"
                      @click.stop="removeSectionRef('internshipConcurrentSections', ref)"
                    >
                      ×
                    </button>
                  </span>
                </template>
                <span v-else class="tag-placeholder">
                  {{ t('courseRegistration.whitelist.sectionPickEmpty') }}
                </span>
              </div>
              <button
                type="button"
                class="btn btn-default"
                @click="openCoursePicker('internshipConcurrent')"
              >
                {{ t('studentSelect.selectButton') }}
              </button>
            </div>
          </div>
        </div>
        <div class="permission-col permission-col--right">
          <div class="permission-l1 permission-l1--extension">
            <label class="checkbox-row checkbox-row--parent credit-bypass-inline">
              <input
                v-model="form.supplement"
                type="checkbox"
                :disabled="permissionsLocked"
                @change="onSupplementChange"
              />
              <span class="credit-bypass-inline-text">
                {{ t('courseRegistration.whitelist.perm.supplement')
                }}{{ t('courseRegistration.whitelist.hoursInlineSep')
                }}{{ t('courseRegistration.whitelist.inviteHoursPrefix') }}
                <input
                  v-model.number="form.permissionHours.supplement"
                  type="number"
                  min="1"
                  step="1"
                  class="inline-number"
                  :disabled="permissionsLocked || !form.supplement"
                />
                {{ t('courseRegistration.whitelist.inviteHoursUnit') }}
              </span>
            </label>
            <div class="permission-children permission-children--wide">
              <label
                class="checkbox-row"
                :class="{ 'is-disabled': permissionsLocked || !form.supplement }"
              >
                <input
                  v-model="form.canAdd"
                  type="checkbox"
                  :disabled="permissionsLocked || !form.supplement"
                  @change="onCanAddChange"
                />
                {{ t('courseRegistration.whitelist.perm.canAdd') }}
              </label>
              <label
                class="checkbox-row"
                :class="{ 'is-disabled': permissionsLocked || !form.supplement }"
              >
                <input
                  v-model="form.canDrop"
                  type="checkbox"
                  :disabled="permissionsLocked || !form.supplement"
                />
                {{ t('courseRegistration.whitelist.perm.canDrop') }}
              </label>
              <label
                class="checkbox-row"
                :class="{ 'is-disabled': permissionsLocked || !form.supplement }"
              >
                <input
                  v-model="form.canRetake"
                  type="checkbox"
                  :disabled="permissionsLocked || !form.supplement"
                  @change="onCanRetakeChange"
                />
                {{ t('courseRegistration.whitelist.perm.canRetake') }}
              </label>
            </div>
          </div>
        </div>
      </div>

      <template v-if="form.allowFutureElective">
        <div class="future-elective-block">
          <p class="field-label">
            {{ t('courseRegistration.whitelist.futureElectiveConfigLabel') }}
            <span class="req">*</span>
          </p>
          <div class="future-elective-credits">
            <label class="future-elective-credit-field">
              <span>{{ t('courseRegistration.whitelist.futureElectiveGeAllowSelect') }}</span>
              <input
                v-model.number="form.futureElectiveGeCredits"
                type="number"
                min="1"
                max="30"
                step="1"
                class="hours-input"
              />
              <span class="muted">{{ t('courseRegistration.whitelist.futureElectiveCreditUnit') }}</span>
            </label>
            <label class="future-elective-credit-field">
              <span>{{ t('courseRegistration.whitelist.futureElectiveMeAllowSelect') }}</span>
              <input
                v-model.number="form.futureElectiveMeCredits"
                type="number"
                min="1"
                max="30"
                step="1"
                class="hours-input"
              />
              <span class="muted">{{ t('courseRegistration.whitelist.futureElectiveCreditUnit') }}</span>
            </label>
          </div>
          <p class="field-label">
            {{ t('courseRegistration.whitelist.futureElectiveMeCategories') }}
            <span class="req">*</span>
          </p>
          <div class="me-category-grid">
            <label
              v-for="opt in meCategoryOptions"
              :key="opt.key"
              class="checkbox-row"
            >
              <input
                type="checkbox"
                :checked="isMeCategoryChecked(opt.key)"
                @change="toggleMeCategory(opt.key, $event.target.checked)"
              />
              {{ t(opt.labelKey) }}
            </label>
          </div>
        </div>
      </template>

      <!-- 增量 bo：超毕业选修付费额度（对齐未来学期选修展开） -->
      <template v-if="form.allowGradExcessPaidElective">
        <div class="future-elective-block">
          <p class="field-label">
            {{ t('courseRegistration.whitelist.gradExcessPaidConfigLabel') }}
            <span class="req">*</span>
          </p>
          <div class="future-elective-credits">
            <label class="future-elective-credit-field">
              <span>{{ t('courseRegistration.whitelist.gradExcessPaidGeLabel') }}</span>
              <input
                v-model.number="form.gradExcessPaidGeCredits"
                type="number"
                min="1"
                max="30"
                step="1"
                class="hours-input"
                :disabled="permissionsLocked"
              />
              <span class="muted">{{ t('courseRegistration.whitelist.gradExcessPaidCreditUnit') }}</span>
            </label>
            <label class="future-elective-credit-field">
              <span>{{ t('courseRegistration.whitelist.gradExcessPaidMeLabel') }}</span>
              <input
                v-model.number="form.gradExcessPaidMeCredits"
                type="number"
                min="1"
                max="30"
                step="1"
                class="hours-input"
                :disabled="permissionsLocked"
              />
              <span class="muted">{{ t('courseRegistration.whitelist.gradExcessPaidCreditUnit') }}</span>
            </label>
          </div>
          <p class="field-label">
            {{ t('courseRegistration.whitelist.gradExcessPaidMeCategories') }}
            <span class="req">*</span>
          </p>
          <div class="me-category-grid">
            <label
              v-for="opt in meCategoryOptions"
              :key="`paid-${opt.key}`"
              class="checkbox-row"
              :class="{ 'is-disabled': permissionsLocked }"
            >
              <input
                type="checkbox"
                :checked="isPaidMeCategoryChecked(opt.key)"
                :disabled="permissionsLocked"
                @change="togglePaidMeCategory(opt.key, $event.target.checked)"
              />
              {{ t(opt.labelKey) }}
            </label>
          </div>
        </div>
      </template>

      <template v-if="form.allowFutureMandatory">
        <div class="future-mandatory-block">
          <label class="field-label">
            {{ t('courseRegistration.whitelist.futureMandatorySections') }}
            <span class="req">*</span>
          </label>
          <div class="student-pick-row">
            <div
              class="tag-field tag-field--single-line"
              :class="{ 'tag-field--empty': !(form.futureMandatorySections || []).length }"
              @click="openCoursePicker('futureMandatory')"
            >
              <template v-if="(form.futureMandatorySections || []).length">
                <span
                  v-for="ref in form.futureMandatorySections"
                  :key="`${ref.courseCode}::${ref.sectionCode}`"
                  class="tag-chip"
                  @click.stop
                >
                  <span
                    class="tag-chip-text"
                    :title="sectionTagTitle(ref)"
                  >{{ sectionTagLabel(ref) }}</span>
                  <button
                    type="button"
                    class="tag-chip-remove"
                    :aria-label="t('common.delete')"
                    @click.stop="removeSectionRef('futureMandatorySections', ref)"
                  >
                    ×
                  </button>
                </span>
              </template>
              <span v-else class="tag-placeholder">
                {{ t('courseRegistration.whitelist.sectionPickEmpty') }}
              </span>
            </div>
            <button
              type="button"
              class="btn btn-default"
              @click="openCoursePicker('futureMandatory')"
            >
              {{ t('studentSelect.selectButton') }}
            </button>
          </div>
        </div>
      </template>

      <template v-if="form.bypassPrerequisite">
        <!-- 增量 br：同修 / 延后设定环节 -->
        <div class="prereq-mode-block">
          <label class="field-label">
            {{ t('courseRegistration.whitelist.prereqWaiverMode') }}
            <span class="req">*</span>
          </label>
          <div class="prereq-mode-radios" role="radiogroup">
            <label class="radio-row">
              <input
                v-model="form.prereqWaiverMode"
                type="radio"
                :value="PREREQ_WAIVER_MODE_CONCURRENT"
              />
              <span>
                <strong>{{ t('courseRegistration.whitelist.prereqWaiverModeConcurrent') }}</strong>
                <span class="radio-hint">{{
                  t('courseRegistration.whitelist.prereqWaiverModeConcurrentHint')
                }}</span>
              </span>
            </label>
            <label class="radio-row">
              <input
                v-model="form.prereqWaiverMode"
                type="radio"
                :value="PREREQ_WAIVER_MODE_DEFERRED"
              />
              <span>
                <strong>{{ t('courseRegistration.whitelist.prereqWaiverModeDeferred') }}</strong>
                <span class="radio-hint">{{
                  t('courseRegistration.whitelist.prereqWaiverModeDeferredHint')
                }}</span>
              </span>
            </label>
          </div>
        </div>
        <div class="prereq-row">
          <div class="prereq-col">
            <label class="field-label">
              {{ t('courseRegistration.whitelist.prereqCourses') }}
              <span class="req">*</span>
            </label>
            <div class="student-pick-row">
              <div
                class="tag-field tag-field--single-line"
                :class="{ 'tag-field--empty': !(form.prereqCourseCodes || []).length }"
                @click="openCoursePicker('prereq')"
              >
                <template v-if="(form.prereqCourseCodes || []).length">
                  <span
                    v-for="code in form.prereqCourseCodes"
                    :key="code"
                    class="tag-chip"
                    @click.stop
                  >
                    <span class="tag-chip-text" :title="prereqTagLabel(code)">{{
                      prereqTagLabel(code)
                    }}</span>
                    <button
                      type="button"
                      class="tag-chip-remove"
                      :aria-label="t('common.delete')"
                      @click.stop="removePrereqCode(code)"
                    >
                      ×
                    </button>
                  </span>
                </template>
                <span v-else class="tag-placeholder">
                  {{ t('courseRegistration.whitelist.prereqCoursesEmpty') }}
                </span>
              </div>
              <button type="button" class="btn btn-default" @click="openCoursePicker('prereq')">
                {{ t('studentSelect.selectButton') }}
              </button>
            </div>
          </div>
          <div class="prereq-col">
            <label class="field-label">
              {{ t('courseRegistration.whitelist.prereqValidUntil') }}
              <span class="req">*</span>
            </label>
            <AcademicSessionMonthPicker v-model="form.prereqValidUntil" />
          </div>
        </div>
      </template>

      <label class="field-label">
        {{ t('courseRegistration.supplement.remark') }}
        <span v-if="isCreate" class="req">*</span>
      </label>
      <textarea v-model="form.remark" class="form-input" rows="3" />

      <label v-if="isCreate && form.supplement" class="checkbox-row">
        <input v-model="form.sendInviteOnSave" type="checkbox" />
        {{ t('courseRegistration.whitelist.sendInviteOnSave') }}
      </label>

      <p v-if="formError" class="form-error">{{ formError }}</p>
    </div>

    <template #footer>
      <button type="button" class="btn btn-default" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button type="button" class="btn btn-primary" @click="handleSave">{{ t('common.save') }}</button>
    </template>
  </ApplicationDetailDrawer>

  <WhitelistStudentPickModal
    :visible="pickerOpen"
    :initial-selected="selectedStudents"
    @close="pickerOpen = false"
    @select="onPickStudents"
  />

  <WhitelistCoursePickModal
    :visible="coursePickerOpen"
    :selection-unit="coursePickerProps.selectionUnit"
    :core-only="coursePickerProps.coreOnly"
    :student-programmes="coursePickerProps.studentProgrammes"
    :selected-codes="coursePickerProps.selectedCodes"
    :selected-sections="coursePickerProps.selectedSections"
    :title-key="coursePickerProps.titleKey"
    :hint-key="coursePickerProps.hintKey"
    @close="coursePickerOpen = false"
    @confirm="onCoursesPicked"
  />
</template>

<style scoped>
.form-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.form-hint-callout {
  margin-bottom: 0;
}
.form-hint-callout :deep(.cr-callout__body) {
  min-width: 0;
}
.hint {
  margin: 0;
  font-size: 12px;
  color: #1e3a8a;
  line-height: 1.55;
  white-space: pre-line;
}
.student-pick-row {
  display: flex;
  gap: 8px;
  align-items: flex-start;
}
.tag-field {
  flex: 1;
  min-height: 36px;
  padding: 4px 8px;
  border: 1px solid #d1d5db;
  border-radius: 6px;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  cursor: pointer;
  background: #fff;
}
.tag-field--empty {
  align-items: center;
}
.tag-field--single-line {
  flex-wrap: nowrap;
  overflow: hidden;
  white-space: nowrap;
}
.tag-field--single-line .tag-chip {
  flex-shrink: 0;
}
.tag-placeholder {
  font-size: 13px;
  color: #9ca3af;
}
.req {
  color: #dc2626;
  margin-left: 2px;
}
.tag-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 100%;
  padding: 2px 6px 2px 8px;
  border-radius: 4px;
  background: #eff6ff;
  color: #1d4ed8;
  font-size: 12px;
}
.tag-chip--student {
  align-items: flex-start;
  max-width: 100%;
  padding: 6px 8px;
  gap: 8px;
}
.tag-chip-body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.tag-chip-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 600;
}
.tag-chip-meta {
  font-size: 11px;
  font-weight: 400;
  color: #64748b;
  line-height: 1.35;
  white-space: normal;
  word-break: break-word;
}
.tag-chip-remove {
  border: none;
  background: transparent;
  color: #6b7280;
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
}
.tag-chip-remove:hover {
  color: #111827;
  background: #e5e7eb;
}
.permissions-lock-tip {
  margin: 0 0 8px;
  font-size: 12px;
  color: #b45309;
  line-height: 1.4;
}

.permission-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 10px 24px;
  align-items: stretch;
}

.permission-layout.is-locked {
  opacity: 0.72;
}

.permission-col {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

/* 增量 bn：左列窗口内权限行距收紧 */
.permission-col--left {
  gap: 6px;
  justify-content: flex-start;
}

/* 增量 bn：右列延期块行距加宽 */
.permission-col--right {
  gap: 18px;
}

/* 一级权限外层块（勿挂到 label：column 会把勾选竖排到文字上方） */
.permission-l1 {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-height: 28px;
}

.permission-l1--extension {
  gap: 12px;
  flex: 1;
}

.application-window-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px 10px;
  margin: 0 0 2px;
  padding: 8px 10px;
  border-radius: 6px;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  font-size: 12px;
  line-height: 1.4;
  color: #334155;
}

.application-window-banner__label {
  font-weight: 600;
  color: #475569;
  flex-shrink: 0;
}

.application-window-banner__range {
  color: #0f172a;
  word-break: break-word;
}

.permission-group,
.permission-side {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.permission-children {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-left: 22px;
  padding-left: 10px;
  border-left: 2px solid #e5e7eb;
}

.permission-children--wide {
  gap: 14px;
}

.permission-nested {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-left: 22px;
  padding-left: 10px;
  border-left: 2px solid #e5e7eb;
}

.permission-nested--side {
  margin-left: 0;
  padding-left: 0;
  border-left: none;
  gap: 8px;
}

.permission-nested.is-disabled {
  opacity: 0.65;
}
.section-pick-inline {
  display: flex;
  gap: 8px;
  align-items: flex-start;
}
.section-pick-inline--side {
  margin-left: 22px;
}
.section-pick-inline .tag-field {
  flex: 1;
  min-width: 0;
}
.checkbox-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: #374151;
  cursor: pointer;
}
.checkbox-row--parent {
  font-weight: 600;
  color: #111827;
}
.checkbox-row.is-disabled {
  color: #9ca3af;
  cursor: not-allowed;
}
.checkbox-row > input[type='checkbox'] {
  accent-color: #2563eb;
  flex-shrink: 0;
  width: 14px;
  height: 14px;
  margin: 0;
  align-self: center;
}
.hours-input {
  width: 64px;
  padding: 4px 6px;
  border: 1px solid #d1d5db;
  border-radius: 4px;
}
.credit-bypass-inline {
  align-items: center;
}
.credit-bypass-inline-text {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0 2px;
  line-height: 1.4;
  min-width: 0;
}
.inline-number {
  width: 48px;
  height: 26px;
  margin: 0 4px;
  padding: 2px 4px;
  border: 1px solid #d1d5db;
  border-radius: 4px;
  font-size: 13px;
  line-height: 1.2;
  text-align: center;
  box-sizing: border-box;
}
.inline-number:disabled {
  opacity: 0.5;
  background: #f3f4f6;
  cursor: not-allowed;
}
.muted {
  color: #6b7280;
}
.future-elective-block {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  background: #f9fafb;
}
.future-elective-credits {
  display: flex;
  flex-wrap: wrap;
  gap: 16px 24px;
}
.future-elective-credit-field {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: #374151;
}
.me-category-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
  gap: 4px 12px;
}
.future-mandatory-block {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.prereq-mode-block {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 12px;
}
.prereq-mode-radios {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.radio-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-size: 13px;
  color: #374151;
  cursor: pointer;
}
.radio-row input {
  margin-top: 3px;
  flex-shrink: 0;
}
.radio-row strong {
  font-weight: 600;
  margin-right: 6px;
}
.radio-hint {
  display: inline;
  color: #6b7280;
  font-weight: 400;
}
.prereq-row {
  display: grid;
  grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
  gap: 12px 16px;
  align-items: start;
}
.prereq-col {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}
.field-label {
  font-size: 13px;
  color: #374151;
  font-weight: 500;
}
.form-input {
  width: 100%;
  padding: 8px 10px;
  border: 1px solid #d1d5db;
  border-radius: 6px;
  font-size: 13px;
  box-sizing: border-box;
}
.muted {
  font-size: 12px;
  color: #9ca3af;
  margin: 0;
}
.form-error {
  margin: 0;
  font-size: 13px;
  color: #dc2626;
}
.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 32px;
  padding: 0 14px;
  border-radius: 6px;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  border: 1px solid transparent;
}
.btn-primary {
  background: #2563eb;
  color: #fff;
  border-color: #2563eb;
}
.btn-default {
  background: #fff;
  border-color: #d1d5db;
  color: #374151;
}
@media (max-width: 720px) {
  .permission-layout,
  .prereq-row {
    grid-template-columns: 1fr;
  }
}
</style>

/**
 * 加退申请 demo 排课字段样本（对齐排课模块：教师 / 起止周 / 上课时间 / 地点）
 * 上课时间展示走 deriveClassTime；time 保留英文供课表解析。
 * meetings（1–3）供「上课时间地点」多行展示。
 */
import { deriveClassTime, getSectionMeetings } from './sectionScheduleFields.js'
import {
  resolveAddDropExcessCredits,
  buildFeeEstimateFromApplicationItems,
  CREDIT_FEE_RATES,
} from './addDropFeeRates.js'
import { buildAddDropPlanRemaining } from './studentRegistrationContext.js'

/** ME 默认文科单价（与 resolveFeeStream 一致；仅作无行时兜底） */
const DEMO_DEFAULT_FEE_RATE = CREDIT_FEE_RATES.arts

/**
 * 审批/详情/重提 demo 缺省课名与类型（对齐 selectableCourses / 课库，勿用课号冒充名称）
 * type：CORE=必修；GE/ME=选修（GE 可带 schoolElectiveCategory）
 */
const DEMO_COURSE_META = {
  COMP101: { courseName: 'Introduction to Programming', type: 'ME' },
  COMP201: { courseName: 'Data Structures', type: 'ME' },
  COMP301: { courseName: 'Database Systems', type: 'ME' },
  COMP3192: { courseName: 'Algorithm Design', type: 'ME' },
  COMP220: { courseName: 'Discrete Mathematics', type: 'ME' },
  MATH101: { courseName: 'Calculus I', type: 'CORE' },
  MATH201: { courseName: 'Linear Algebra', type: 'CORE' },
  MATH301: { courseName: 'Discrete Mathematics', type: 'ME' },
  STAT201: { courseName: 'Probability & Statistics', type: 'ME' },
  PHYS101: { courseName: 'Physics I', type: 'CORE' },
  BUS201: { courseName: 'Business Ethics', type: 'GE', schoolElectiveCategory: 'business' },
  MPU3183: { courseName: 'Malaysian Studies', type: 'GE', schoolElectiveCategory: 'arts' },
  MPU3193: { courseName: 'Philosophy and Current Issues', type: 'GE', schoolElectiveCategory: 'arts' },
  ENGL201: { courseName: 'Academic Writing', type: 'GE', schoolElectiveCategory: 'arts' },
  ENG201: { courseName: 'Academic Writing', type: 'GE', schoolElectiveCategory: 'arts' },
  AI110: { courseName: 'Introduction to AI', type: 'GE', schoolElectiveCategory: 'ai_open' },
  IT102: { courseName: 'Digital Literacy Workshop', type: 'ME' },
  HUM110: { courseName: 'Introduction to Humanities', type: 'GE', schoolElectiveCategory: 'arts' },
  WEB210: { courseName: 'Web Development', type: 'ME' },
}

/** @deprecated 增量 ab 起由 DEMO_COURSE_META 覆盖；保留导出名逻辑供旧引用 */
const DEMO_COURSE_NAMES = Object.fromEntries(
  Object.entries(DEMO_COURSE_META).map(([code, meta]) => [code, meta.courseName]),
)

function resolveDemoCourseMeta(courseCode) {
  const code = String(courseCode || '').trim()
  return code ? DEMO_COURSE_META[code] || null : null
}

function resolveDemoCourseName(courseCode) {
  return resolveDemoCourseMeta(courseCode)?.courseName || ''
}

/** 图示样本池（含多段 meetings） */
export const ADD_DROP_SCHEDULE_SAMPLES = [
  {
    lecturer: 'Dr. Sarah',
    weekRange: '1-5',
    // 增量 cf：多样本多段易撞基线；展示样本收敛单段
    time: 'Mon 14:00–16:00',
    room: 'A3-509',
    meetings: [{ time: 'Mon 14:00–16:00', room: 'A3-509', weekRange: '1-5' }],
  },
  {
    lecturer: 'Dr. Brown',
    weekRange: '1-5',
    // 增量 cf：原 Wed09–11/Thu09–11 易撞 MATH101 等基线课；收敛为单段展示样本
    time: 'Tue 14:00–16:00',
    room: 'A1-G01',
    meetings: [{ time: 'Tue 14:00–16:00', room: 'A1-G01', weekRange: '1-5' }],
  },
  {
    lecturer: 'Ms. Chan',
    weekRange: '1-14',
    // 增量 cf：去掉 Mon10 附加段，避免撞基线
    time: 'Fri 09:00–12:00',
    room: 'A2-2-105',
    meetings: [{ time: 'Fri 09:00–12:00', room: 'A2-2-105', weekRange: '1-14' }],
  },
  {
    lecturer: 'Dr. Ng',
    weekRange: '1-18',
    time: 'Mon 16:00–18:00',
    room: 'A2-3-101',
  },
  {
    lecturer: 'Ms. Tay',
    weekRange: '1-18',
    // 增量 cf：去掉 Wed14 附加段，避免撞基线/他课
    time: 'Fri 16:00–18:00',
    room: 'A2-3-102',
    meetings: [{ time: 'Fri 16:00–18:00', room: 'A2-3-102', weekRange: '1-18' }],
  },
]

export function sampleScheduleAt(index) {
  const s = ADD_DROP_SCHEDULE_SAMPLES[index % ADD_DROP_SCHEDULE_SAMPLES.length]
  return {
    ...s,
    classTime: deriveClassTime(s.time),
    meetings: s.meetings ? s.meetings.map((m) => ({ ...m })) : undefined,
  }
}

/**
 * 解析 enrich 用的 meetings：避免样本多段串入已有 time 导致课表冲突
 * @param {object} item 申请行
 * @param {{ time: string, room: string, weekRange: string, sample: object }} ctx
 * @returns {object[]}
 */
function resolveEnrichMeetings(item, ctx) {
  const { time, room, weekRange, sample } = ctx
  // 行上已显式给 meetings：尊重原数据
  if (Array.isArray(item?.meetings) && item.meetings.length) {
    return item.meetings
  }
  const hasExplicitTime = Boolean(String(item?.time || item?.classTime || '').trim())
  // 增量 cf：有手写 time 只用单段，禁止样本池多段覆盖（如 Dr.Brown Wed09 撞 MATH101）
  if (hasExplicitTime) {
    return getSectionMeetings({ time, room, weekRange })
  }
  // 无手写 time：样本亦收敛为主时段单段，降低与基线课表冲突概率
  const sampleTime = sample?.time || time
  const sampleRoom = sample?.room || room
  const sampleWeek = sample?.weekRange || weekRange
  return getSectionMeetings({
    time: sampleTime,
    room: sampleRoom,
    weekRange: sampleWeek,
  })
}

/** 补齐单条 item 的排课字段；缺省时从样本池/课库元数据取，不留空 */
export function enrichAddDropScheduleItem(item, index = 0) {
  if (!item) return item
  const sample = sampleScheduleAt(index)
  const meta = resolveDemoCourseMeta(item.courseCode || item.code)
  const time = item.time || sample.time
  const weekRange = item.weekRange || sample.weekRange
  const room = item.room || item.venue || sample.room
  const meetings = resolveEnrichMeetings(item, { time, room, weekRange, sample })
  const courseName =
    item.courseName ||
    item.name ||
    meta?.courseName ||
    resolveDemoCourseName(item.courseCode || item.code) ||
    ''
  // 增量 ab：缺 type 时按课库合理补齐，避免重提/详情「课程类型」长期 —
  const type = item.type || meta?.type || ''
  const schoolElectiveCategory =
    item.schoolElectiveCategory || meta?.schoolElectiveCategory || undefined

  /** demo 名额：已有字段优先；否则按 index 给稳定样本 */
  const capacityRaw = Number(item.capacity ?? item.sectionCapacity)
  const remainingRaw = Number(item.remainingCapacity)
  const capacity =
    Number.isFinite(capacityRaw) && capacityRaw > 0
      ? capacityRaw
      : [40, 35, 30, 40, 25][index % 5]
  const remaining =
    Number.isFinite(remainingRaw) && remainingRaw >= 0
      ? Math.min(remainingRaw, capacity)
      : Math.max(0, capacity - ([5, 12, 0, 8, 3][index % 5]))

  return {
    ...item,
    courseName,
    ...(type ? { type } : {}),
    ...(schoolElectiveCategory ? { schoolElectiveCategory } : {}),
    capacity,
    remainingCapacity: remaining,
    section: item.section || item.sectionCode || '01',
    sectionName:
      item.sectionName ||
      item.name ||
      `分组名称${item.section || item.sectionCode || sample.code || '01'}`,
    time,
    classTime: item.classTime || deriveClassTime(time),
    weekRange,
    room,
    lecturer: item.lecturer || item.lecturers || sample.lecturer,
    meetings,
  }
}

function pickPrimaryItem(app) {
  const items = app?.items || []
  if (app?.type === 'Drop') return items.find((i) => i.action === 'Drop') || items[0]
  if (app?.type === 'AddDrop') return items.find((i) => i.action === 'Add') || items[0]
  if (app?.type === 'RetakeDrop') return items.find((i) => i.action === 'Retake') || items[0]
  return items.find((i) => i.action === 'Add' || i.action === 'Retake') || items[0]
}

function netCreditDelta(app) {
  return (app?.items || []).reduce((sum, item) => {
    const cr = Number(item.credits) || 0
    if (item.action === 'Drop') return sum - cr
    if (item.action === 'Add' || item.action === 'Retake') return sum + cr
    return sum
  }, 0)
}

/** 超出学分：与费用计费学分同源；有计费/账单时不以显式 excessCredits:0 覆盖 */
function deriveExcessCredits(app) {
  if (app?.type === 'Drop') return 0
  const fromBillable = resolveAddDropExcessCredits(app)
  if (fromBillable > 0) return fromBillable
  if (app?.excessCredits != null && app.excessCredits !== '') {
    return Math.max(0, Number(app.excessCredits) || 0)
  }
  const current = Number(app?.currentCredits) || 0
  const max = Number(app?.creditMax) || 20
  return Math.max(0, current + netCreditDelta(app) - max)
}

function appHasDropLine(app) {
  const type = String(app?.type || '')
  if (type === 'Drop' || type === 'AddDrop' || type === 'RetakeDrop') return true
  return (app?.items || []).some((i) => i.action === 'Drop')
}

/** demo：退课原因必填口径；缺文案时回落 reason / 默认说明 */
function resolveDemoDropReason(app) {
  const existing = String(app?.dropReason || app?.reason || '').trim()
  if (existing) return existing
  if (!appHasDropLine(app)) return ''
  return '课程安排调整'
}

/**
 * 按「重修全额 + 加课毕业超出」重建费用；不再用学期帽伪造单行
 * 增量 dj：adr-hist-01 保留种子 feeEstimate（计划重算会把加课 GE 算成 0）
 * @param {object} app
 * @returns {{ feeEstimate: object, billableCredits: number }}
 */
function rebuildDemoFeeEstimate(app) {
  // 增量 dj：hist-01 六行账单 demo 依赖种子 2 加课 + 2 重修，禁止计划重算覆盖
  if (app?.id === 'adr-hist-01' && app?.feeEstimate?.items?.length) {
    return {
      feeEstimate: app.feeEstimate,
      billableCredits: Math.max(0, Number(app.feeEstimate.billableCredits) || 0),
    }
  }
  const hasBillLines = (app?.items || []).some(
    (i) => i?.action === 'Add' || i?.action === 'Retake',
  )
  if (!hasBillLines) {
    return {
      feeEstimate: app?.feeEstimate || null,
      billableCredits: 0,
    }
  }
  const planRemaining = buildAddDropPlanRemaining(app.studentId)
  const feeEstimate = buildFeeEstimateFromApplicationItems(
    app,
    planRemaining,
    app.studentCategory || 'Local',
  )
  return {
    feeEstimate,
    billableCredits: Math.max(0, Number(feeEstimate?.billableCredits) || 0),
  }
}

/**
 * 对齐 excess / bill / feeEstimate（费用以两段规则重建为准）
 * @param {object} app
 * @param {number} [_legacyExcess] 保留参数兼容调用方；不再作计费依据
 */
function reconcileExcessFeeBill(app, _legacyExcess) {
  void _legacyExcess
  const dropReason = resolveDemoDropReason(app)
  const reason = String(app?.reason || dropReason || '').trim()
  const { feeEstimate, billableCredits } = rebuildDemoFeeEstimate(app)
  const payable =
    Number(feeEstimate?.payableTotal) ||
    Number(feeEstimate?.total) ||
    (billableCredits > 0 ? billableCredits * DEMO_DEFAULT_FEE_RATE : 0)
  const status = String(app?.status || '')
  const terminalNoBill = status === 'Rejected' || status === 'Cancelled'
  // 有重建费用时以应付为准；无计费行时清零
  const billAmount = terminalNoBill ? 0 : payable > 0 ? payable : 0
  let billStatus = app?.billStatus
  if (terminalNoBill || billAmount <= 0) {
    billStatus = terminalNoBill && app?.billStatus === 'cancelled' ? 'cancelled' : 'none'
  } else if (!billStatus || billStatus === 'none') {
    billStatus = 'pending'
  }
  return {
    /** 列表「超出」：与合计计费学分对齐（含重修） */
    excessCredits: billableCredits,
    billableCredits,
    billAmount,
    billStatus,
    feeEstimate: feeEstimate || null,
    sstAmount: feeEstimate?.sstAmount ?? 0,
    dropReason,
    reason,
  }
}

/** 审批列表专业码 demo 对照（展示用） */
const DEMO_PROGRAMME_NAMES = {
  SWE: 'Software Engineering',
  COS: 'Computer Science',
  DSA: 'Data Science',
  AIT: 'Artificial Intelligence',
  ACC: 'Accounting',
  FIN: 'Finance',
  BUS: 'Business',
  MAT: 'Mathematics',
}

/** 从学号前缀或已有字段解析专业码 */
export function resolveDemoProgrammeCode(app) {
  const existing = String(app?.programme || app?.programmeCode || '').trim()
  if (existing) return existing
  const sid = String(app?.studentId || '').trim()
  const prefix = sid.match(/^([A-Za-z]+)/)?.[1]
  if (prefix) return prefix.toUpperCase()
  return 'SWE'
}

function resolveDemoProgrammeName(app, code) {
  const named = String(app?.programmeName || '').trim()
  if (named) return named
  return DEMO_PROGRAMME_NAMES[code] || code
}

/** 合法重修类型；别名/缺省按成绩兜底 */
function resolveDemoRetakeType(app) {
  const type = String(app?.type || '')
  if (type !== 'Retake' && type !== 'RetakeDrop') return app?.retakeType || ''
  const raw = String(app?.retakeType || '').trim()
  if (raw === 'failed' || raw === 'improve_grade') return raw
  if (raw === 'improve' || raw === 'improveGrade') return 'improve_grade'
  const grades = (app?.items || [])
    .filter((i) => i.action === 'Retake')
    .map((i) => String(i.retakeGrade || i.gradeEarned || '').toUpperCase())
  if (grades.some((g) => g === 'F' || g === 'M' || g === 'FAIL')) return 'failed'
  return 'improve_grade'
}

/** 补齐申请顶层与 items 排课字段，供列表/详情直接展示 */
export function enrichAddDropApplicationSchedule(app, seedIndex = 0) {
  if (!app) return app
  const items = (app.items || []).map((item, i) => enrichAddDropScheduleItem(item, seedIndex + i))
  const primary = pickPrimaryItem({ ...app, items }) || sampleScheduleAt(seedIndex)
  const classTime = app.classTime || primary.classTime || deriveClassTime(primary.time)
  const venue = app.venue || primary.room || ''
  const lecturers = app.lecturers || primary.lecturer || ''
  const weekRange = app.weekRange || primary.weekRange || '1-18'
  const sectionCode = app.sectionCode || primary.section || '01'
  const sectionName =
    app.sectionName || primary.sectionName || primary.name || `分组名称${sectionCode}`
  const meetings = primary.meetings || app.meetings
  const excessCredits = deriveExcessCredits(app)
  const feeBill = reconcileExcessFeeBill(app, excessCredits)
  const retakeType = resolveDemoRetakeType(app)
  const phone = String(app.contactPhone || '').trim()
  const session = String(app.academicSession || '').trim()
  const programme = resolveDemoProgrammeCode(app)
  const programmeName = resolveDemoProgrammeName(app, programme)
  return {
    ...app,
    items,
    ...(retakeType ? { retakeType } : {}),
    programme,
    programmeName,
    sectionCode,
    sectionName,
    classTime,
    venue,
    lecturers,
    weekRange,
    meetings,
    time: app.time || primary.time,
    academicSession: session || '2026/04',
    contactPhone: phone && phone !== '—' ? phone : demoContactPhone(app.studentId),
    declarationAgreed: app.declarationAgreed !== false,
    ...feeBill,
  }
}

function demoContactPhone(studentId) {
  if (studentId === 'XMUM2309001') return '0123456789'
  const digits = String(studentId || '').replace(/\D/g, '')
  const tail = (digits.slice(-8) || '87654321').padStart(8, '8')
  return `01${tail}`
}

export function enrichAddDropQueueSchedule(rows) {
  return (rows || []).map((row, index) => enrichAddDropApplicationSchedule(row, index))
}

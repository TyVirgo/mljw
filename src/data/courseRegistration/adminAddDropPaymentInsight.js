/**
 * 审批历史：课级账单明细、缴费剩余、催缴门槛、重新生成订单（延期截止）
 */
import {
  addDropApprovalQueue,
  filterApprovedAddDropItems,
} from './addDropApprovalQueue.js'
import { feeRosterRows } from './feeRosterQueue.js'
import {
  paymentLines,
  paymentOrders,
  ensureStudentCoursePaymentSeeded,
  PAYMENT_DEMO_SST_CATEGORY,
} from './studentCoursePaymentStore.js'
import {
  buildFeeEstimateFromApplicationItems,
  computeSstAmount,
} from './addDropFeeRates.js'
import { buildAddDropPlanRemaining } from './studentRegistrationContext.js'
import { getWhitelistGradExcessPaidElectiveConfig } from './supplementListQueue.js'
import {
  parseBatchDateTime,
  formatLocalDateTimeWithSeconds,
  addDaysToDateTime,
} from './registrationBatchFormUtils.js'

export const PAYMENT_REMIND_WITHIN_MS = 24 * 60 * 60 * 1000
export const PAYMENT_URGENT_WITHIN_MS = 12 * 60 * 60 * 1000

let demoDueSeeded = false

function pad2(n) {
  return String(n).padStart(2, '0')
}

/** 本地 YYYY-MM-DDTHH:mm（供 datetime-local） */
export function toDatetimeLocalValue(value) {
  const d = value instanceof Date ? value : parseBatchDateTime(value)
  if (!d || Number.isNaN(d.getTime())) return ''
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

export function fromDatetimeLocalValue(value) {
  const raw = String(value || '').trim()
  if (!raw) return ''
  const d = new Date(raw)
  if (Number.isNaN(d.getTime())) return ''
  return formatLocalDateTimeWithSeconds(d)
}

function hasBillableFee(app) {
  if (!app) return false
  if (Number(app.billAmount) > 0) return true
  if (Number(app.feeEstimate?.total) > 0) return true
  return (app.items || []).some((i) => Number(i.fee) > 0)
}

function isHistoryBillRow(app) {
  return (
    app &&
    (app.status === 'Approved' || app.status === 'PartiallyApproved') &&
    hasBillableFee(app) &&
    app.billStatus &&
    app.billStatus !== 'none'
  )
}

/**
 * 为历史待缴 demo 行补相对截止（只跑一次）：超时 / &lt;12h / &lt;24h / 尚远
 */
/**
 * 为历史账单明细补整单课级行（多课整单待缴 / 整单已缴；不再演示同申请部分已缴）
 */
function ensureRichBillDetailLines() {
  const extras = [
    // ADR2509101：整单待缴（多课）
    {
      id: 'admin-bill-hist01-stat',
      studentId: 'COS2409018',
      courseCode: 'STAT201',
      courseName: 'Probability & Statistics',
      credits: 3,
      billableCredits: 1,
      feeAmount: 550,
      amount: 550,
      type: 'GE',
      schoolElectiveCategory: 'science',
      sectionName: '01',
      sourceRef: 'adr-hist-01',
      applicationNo: 'ADR2509101',
      paymentDueAt: '',
      status: 'unpaid',
      paidAt: '',
      orderNo: '',
      academicSession: '2026/09',
    },
    {
      id: 'admin-bill-hist01-engl',
      studentId: 'COS2409018',
      courseCode: 'ENGL201',
      courseName: 'Academic Writing',
      credits: 3,
      billableCredits: 1,
      feeAmount: 550,
      amount: 550,
      type: 'GE',
      schoolElectiveCategory: 'arts',
      sectionName: '01',
      sourceRef: 'adr-hist-01',
      applicationNo: 'ADR2509101',
      paymentDueAt: '',
      status: 'unpaid',
      paidAt: '',
      orderNo: '',
      academicSession: '2026/09',
    },
    // 增量 dd/dh：本学期已缴重修（供 COMP110/CHEM101 退费判定；不入本单待缴表）
    {
      id: 'admin-bill-hist01-comp110-paid-retake',
      studentId: 'COS2409018',
      courseCode: 'COMP110',
      courseName: 'Programming Fundamentals',
      credits: 3,
      billableCredits: 1,
      feeAmount: 550,
      amount: 550,
      type: 'CORE',
      sectionName: '01',
      sourceRef: 'adr-hist-01-prior-retake',
      applicationNo: 'ADR2509000',
      paymentDueAt: '2026-07-10 23:59:00',
      status: 'paid',
      paidAt: '2026-07-09 14:00',
      orderNo: 'PAY20260709-RETAKE',
      academicSession: '2026/09',
      action: 'Retake',
      paidRetakeCurrentTerm: true,
    },
    {
      id: 'admin-bill-hist01-chem101-paid-retake',
      studentId: 'COS2409018',
      courseCode: 'CHEM101',
      courseName: 'General Chemistry',
      credits: 3,
      billableCredits: 1,
      feeAmount: 400,
      amount: 400,
      type: 'CORE',
      sectionName: '01',
      sourceRef: 'adr-hist-01-prior-retake-chem',
      applicationNo: 'ADR2509001',
      paymentDueAt: '2026-07-11 23:59:00',
      status: 'paid',
      paidAt: '2026-07-10 11:00',
      orderNo: 'PAY20260710-RETAKE',
      academicSession: '2026/09',
      action: 'Retake',
      paidRetakeCurrentTerm: true,
    },
    // SST 仅用于合计口径；明细表不再展示 SST 行（保留 id 供旧缓存清理）
    {
      id: 'admin-bill-hist01-sst',
      studentId: 'COS2409018',
      courseCode: 'SST',
      courseName: 'SST',
      credits: 0,
      billableCredits: 0,
      amount: 162,
      sectionName: '—',
      sourceRef: 'adr-hist-01',
      applicationNo: 'ADR2509101',
      paymentDueAt: '',
      status: 'unpaid',
      paidAt: '',
      orderNo: '',
      academicSession: '2026/09',
    },
    // ADR2509102：整单待缴（仅审批通过的课；不再混入已缴行）
    {
      id: 'admin-bill-hist02-comp-unpaid',
      studentId: 'DSA2409011',
      courseCode: 'COMP201',
      courseName: 'Data Structures',
      credits: 4,
      billableCredits: 1,
      feeAmount: 550,
      amount: 550,
      type: 'CORE',
      sectionName: '01',
      sourceRef: 'adr-hist-02',
      applicationNo: 'ADR2509102',
      paymentDueAt: '2026-07-25 23:59:00',
      status: 'unpaid',
      paidAt: '',
      orderNo: '',
      academicSession: '2026/09',
    },
    // ADR2509103：整单已缴
    {
      id: 'admin-bill-hist03-ai-paid',
      studentId: 'SWE2409008',
      courseCode: 'AI110',
      courseName: 'Introduction to AI',
      credits: 3,
      billableCredits: 1,
      feeAmount: 550,
      amount: 550,
      type: 'GE',
      schoolElectiveCategory: 'ai_open',
      sectionName: '01',
      sourceRef: 'adr-hist-03',
      applicationNo: 'ADR2509103',
      paymentDueAt: '2026-07-18 23:59:00',
      status: 'paid',
      paidAt: '2026-07-17 16:20',
      orderNo: 'PAY20260717-DEMO2',
      academicSession: '2026/09',
    },
  ]
  // 去掉历史「部分已缴」残留行（同申请 MATH 已缴 + COMP 待缴）
  const dropIds = new Set(['admin-bill-hist02-math-paid'])
  let next = paymentLines.value.filter((l) => !dropIds.has(l.id))
  const existing = new Set(next.map((l) => l.id))
  const toAdd = extras.filter((l) => !existing.has(l.id))
  if (toAdd.length || next.length !== paymentLines.value.length) {
    paymentLines.value = [...next, ...toAdd]
  }
}

/**
 * 增量 dj/dk：adr-hist-01 加课/重修收费行截止统一为同一 now+3d（初始态无行间错开）
 * @param {number} [now] 当前时间戳
 */
export function ensureHist01ChargeDueDemo(now = Date.now()) {
  const i = addDropApprovalQueue.value.findIndex((a) => a.id === 'adr-hist-01')
  if (i < 0) return
  const app = addDropApprovalQueue.value[i]
  // 收费课代码（加课 STAT201/ENGL201；重修 MATH210/PHYS201）
  const chargeCodes = ['STAT201', 'ENGL201', 'MATH210', 'PHYS201']
  // 增量 dk：四门同一到期时刻，禁止 +1h 错开；覆盖关闭/延期残留与旧种子日
  const dueStr = formatLocalDateTimeWithSeconds(new Date(now + 3 * 24 * 60 * 60 * 1000))
  const lineDueMap = { ...(app.billLinePaymentDueAt || {}) }
  chargeCodes.forEach((code) => {
    lineDueMap[code] = dueStr
  })
  // 退费行不设截止（UI 到期/剩余均为 —）
  delete lineDueMap.COMP110
  delete lineDueMap.CHEM101
  addDropApprovalQueue.value[i] = {
    ...app,
    paymentDueAt: dueStr,
    billLinePaymentDueAt: lineDueMap,
    paymentGraceDays: null,
    paymentGraceHours: app.paymentGraceHours ?? 48,
  }
  // 同步 paymentLines 上同源收费行的截止（同一 dueStr）
  paymentLines.value = paymentLines.value.map((line) => {
    if (line.sourceRef !== 'adr-hist-01' && line.applicationNo !== app.applicationNo) {
      return line
    }
    const code = String(line.courseCode || '').trim()
    if (!chargeCodes.includes(code)) return line
    return { ...line, paymentDueAt: dueStr }
  })
}

/**
 * 为历史账单补缴费截止：pending 与 paid 缺值均补；已缴用过去截止日
 * 增量 dj：每次调用末尾刷新 hist-01 收费截止为 now+3d
 * @param {number} [now] 当前时间戳
 */
export function ensureHistoryPaymentDueDemo(now = Date.now()) {
  if (!demoDueSeeded) {
  demoDueSeeded = true
  try {
    ensureStudentCoursePaymentSeeded()
  } catch {
    /* ignore */
  }
  ensureRichBillDetailLines()
  const pendingTargets = addDropApprovalQueue.value.filter(
    (app) => isHistoryBillRow(app) && app.billStatus === 'pending' && !app.paymentDueAt,
  )
  const paidTargets = addDropApprovalQueue.value.filter(
    (app) => isHistoryBillRow(app) && app.billStatus === 'paid' && !app.paymentDueAt,
  )
  const pendingOffsetsMs = [
    -3 * 60 * 60 * 1000,
    10 * 60 * 60 * 1000,
    20 * 60 * 60 * 1000,
    3 * 24 * 60 * 60 * 1000,
  ]
  const dueByAppId = new Map()
  pendingTargets.forEach((app, idx) => {
    // 增量 dj：hist-01 由 ensureHist01ChargeDueDemo 统一写入，此处跳过
    if (app.id === 'adr-hist-01') return
    const due = new Date(now + (pendingOffsetsMs[idx] ?? pendingOffsetsMs[pendingOffsetsMs.length - 1]))
    const dueStr = formatLocalDateTimeWithSeconds(due)
    dueByAppId.set(app.id, dueStr)
    const i = addDropApprovalQueue.value.findIndex((a) => a.id === app.id)
    if (i < 0) return
    // 增量 dc：多课待缴时行级错开截止，便于明细列各自展示剩余时间
    const lineDueMap = { ...(addDropApprovalQueue.value[i].billLinePaymentDueAt || {}) }
    const feeCodes = (app.feeEstimate?.items || [])
      .map((it) => String(it.courseCode || '').trim())
      .filter(Boolean)
    feeCodes.forEach((code, codeIdx) => {
      if (lineDueMap[code]) return
      const staggered = new Date(due.getTime() + codeIdx * 6 * 60 * 60 * 1000)
      lineDueMap[code] = formatLocalDateTimeWithSeconds(staggered)
    })
    addDropApprovalQueue.value[i] = {
      ...addDropApprovalQueue.value[i],
      paymentDueAt: dueStr,
      billLinePaymentDueAt: lineDueMap,
      paymentGraceDays: null,
      paymentGraceHours: addDropApprovalQueue.value[i].paymentGraceHours ?? 48,
    }
  })
  // 已缴：补「缴前」截止（相对已付时间或固定 demo 截止）
  paidTargets.forEach((app, idx) => {
    const paidLine = paymentLines.value.find(
      (l) =>
        (l.sourceRef === app.id || l.applicationNo === app.applicationNo) && l.paidAt,
    )
    let dueStr = ''
    if (paidLine?.paymentDueAt) {
      dueStr = paidLine.paymentDueAt
    } else if (paidLine?.paidAt) {
      const paidAt = parseBatchDateTime(paidLine.paidAt)
      if (paidAt && !Number.isNaN(paidAt.getTime())) {
        dueStr = formatLocalDateTimeWithSeconds(new Date(paidAt.getTime() + 24 * 60 * 60 * 1000))
      }
    }
    if (!dueStr) {
      const due = new Date(now - (2 + idx) * 24 * 60 * 60 * 1000)
      dueStr = formatLocalDateTimeWithSeconds(due)
    }
    dueByAppId.set(app.id, dueStr)
    const i = addDropApprovalQueue.value.findIndex((a) => a.id === app.id)
    if (i < 0) return
    addDropApprovalQueue.value[i] = {
      ...addDropApprovalQueue.value[i],
      paymentDueAt: dueStr,
      paymentGraceDays: null,
      paymentGraceHours: addDropApprovalQueue.value[i].paymentGraceHours ?? 48,
    }
  })
  // 增量 dc：已有整单截止但缺行级 map 时补种（避免刷新后仍无课行各自剩余）
  addDropApprovalQueue.value.forEach((app, i) => {
    if (!isHistoryBillRow(app) || app.billStatus !== 'pending') return
    // 增量 dj：hist-01 行级截止由 ensureHist01ChargeDueDemo 覆盖
    if (app.id === 'adr-hist-01') return
    const existingMap = app.billLinePaymentDueAt || {}
    const feeCodes = (app.feeEstimate?.items || [])
      .map((it) => String(it.courseCode || '').trim())
      .filter(Boolean)
    const needFill = feeCodes.some((code) => !existingMap[code])
    if (!needFill || !feeCodes.length) return
    const baseDue =
      app.paymentDueAt ||
      dueByAppId.get(app.id) ||
      formatLocalDateTimeWithSeconds(new Date(now + 3 * 24 * 60 * 60 * 1000))
    const baseDate = parseBatchDateTime(baseDue) || new Date(now + 3 * 24 * 60 * 60 * 1000)
    const nextMap = { ...existingMap }
    feeCodes.forEach((code, codeIdx) => {
      if (nextMap[code]) return
      nextMap[code] = formatLocalDateTimeWithSeconds(
        new Date(baseDate.getTime() + codeIdx * 6 * 60 * 60 * 1000),
      )
    })
    addDropApprovalQueue.value[i] = {
      ...app,
      billLinePaymentDueAt: nextMap,
      paymentDueAt: app.paymentDueAt || baseDue,
    }
  })

  if (dueByAppId.size) {
    const allTargets = [...pendingTargets, ...paidTargets]
    const appNoById = new Map(allTargets.map((a) => [a.id, a.applicationNo || '']))
    paymentLines.value = paymentLines.value.map((line) => {
      if (line.paymentDueAt) return line
      let dueStr = dueByAppId.get(line.sourceRef)
      if (!dueStr && line.applicationNo) {
        for (const [id, no] of appNoById) {
          if (no && no === line.applicationNo) {
            dueStr = dueByAppId.get(id)
            break
          }
        }
      }
      if (!dueStr) return line
      return { ...line, paymentDueAt: dueStr }
    })
  }
  } // end if (!demoDueSeeded)
  // 增量 dj：无论是否首次种子，均刷新 hist-01 收费截止
  ensureHist01ChargeDueDemo(now)
}

function resolveAppSstAmount(app) {
  const n = Number(app?.sstAmount ?? app?.feeEstimate?.sstAmount)
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0
}

/**
 * 课程费行之外补 SST 行（与学生缴费含税应付对齐）；已有 SST 行则去重
 * @param {object} app
 * @param {object[]} lines
 */
function appendSstBillLine(app, lines) {
  const list = Array.isArray(lines) ? [...lines] : []
  const sst = resolveAppSstAmount(app)
  if (!sst || !list.length) return list
  if (list.some((l) => String(l.courseCode || '').toUpperCase() === 'SST')) return list

  const anyUnpaid = list.some((l) => l.status === 'unpaid' || l.status === 'locked')
  const allPaid = list.length > 0 && list.every((l) => l.status === 'paid')
  const status = allPaid && !anyUnpaid ? 'paid' : anyUnpaid || app.billStatus === 'pending' ? 'unpaid' : 'paid'
  const paidSample = list.find((l) => l.paidAt)

  list.push({
    id: `admin-bill-${app.id}-sst`,
    studentId: app.studentId,
    courseCode: 'SST',
    courseName: 'SST',
    credits: 0,
    billableCredits: 0,
    amount: sst,
    sectionName: '—',
    sourceRef: app.id,
    applicationNo: app.applicationNo || '',
    paymentDueAt: app.paymentDueAt || list[0]?.paymentDueAt || '',
    status,
    paidAt: status === 'paid' ? paidSample?.paidAt || '' : '',
    orderNo: status === 'paid' ? paidSample?.orderNo || '' : '',
    academicSession: app.academicSession || '',
  })
  return list
}

/**
 * 审结单按通过行重算预估，与列表预估费用同源
 * @param {object} app
 */
function resolveBillFeeEstimate(app) {
  // 增量 di：hist-01 固定用种子 feeEstimate（含 2 加课+2 重修），避免重建把加课算成 0
  if (app?.id === 'adr-hist-01' && app?.feeEstimate?.items?.length) {
    return app.feeEstimate
  }
  const status = String(app?.status || '')
  const settled =
    status === 'Approved' || status === 'PartiallyApproved' || status === 'Rejected'
  if (settled) {
    return buildFeeEstimateFromApplicationItems(
      { ...app, items: filterApprovedAddDropItems(app) },
      buildAddDropPlanRemaining(app.studentId),
      app.studentCategory || 'Local',
      getWhitelistGradExcessPaidElectiveConfig(app.studentId),
    )
  }
  return app?.feeEstimate || null
}

/**
 * 解析课行缴费截止：行级覆盖 → 行自身 → 申请整单
 * @param {object} app
 * @param {object} line
 * @returns {string}
 */
export function resolveBillLinePaymentDueAt(app, line) {
  const code = String(line?.courseCode || '').trim()
  const overrides = app?.billLinePaymentDueAt || {}
  if (code && overrides[code]) return String(overrides[code])
  if (line?.paymentDueAt) return String(line.paymentDueAt)
  return String(app?.paymentDueAt || '')
}

/**
 * 真源：审批后 feeEstimate 应付课（amount>0）
 * @param {object} app
 * @param {object|null} [estimate]
 * @returns {object[]}
 */
function synthesizeLinesFromFeeEstimate(app, estimate = null) {
  const feeEstimate = estimate || resolveBillFeeEstimate(app) || app?.feeEstimate
  const items = (feeEstimate?.items || []).filter((i) => Number(i.amount) > 0)
  if (!items.length) return []
  const paid = app.billStatus === 'paid'
  const itemByCode = new Map()
  for (const row of app?.items || []) {
    const code = String(row.courseCode || '').trim()
    if (code) itemByCode.set(code, row)
  }
  return items.map((item, idx) => {
    const code = item.courseCode || '—'
    const appItem = itemByCode.get(String(code).trim())
    const line = {
      id: `admin-bill-${app.id}-${item.courseCode || idx}`,
      studentId: app.studentId,
      courseCode: code,
      courseName: item.courseName || appItem?.courseName || item.courseCode || '—',
      credits: item.credits || item.billableCredits || appItem?.credits || 0,
      billableCredits: Number(item.billableCredits) || item.credits || 0,
      feeAmount: Number(item.amount) || 0,
      amount: Number(item.amount) || 0,
      sectionName: item.sectionName || item.section || appItem?.section || '01',
      sourceRef: app.id,
      applicationNo: app.applicationNo || '',
      paymentDueAt: '',
      status: paid ? 'paid' : 'unpaid',
      paidAt: paid ? app.approvalLog?.slice(-1)?.[0]?.at || '' : '',
      orderNo: '',
      academicSession: app.academicSession || '',
      action: item.action || appItem?.action || '',
      reason: item.reason || '',
      isRefund: Boolean(item.isRefund),
    }
    line.paymentDueAt = resolveBillLinePaymentDueAt(app, line)
    return line
  })
}

/**
 * 是否「当前学期已缴费的重修」课（增量 dd：仅此类退课才退费）
 * @param {object} app
 * @param {string} courseCode
 * @returns {boolean}
 */
function isPaidCurrentTermRetakeCourse(app, courseCode) {
  const code = String(courseCode || '').trim()
  if (!app || !code) return false
  const session = String(app.academicSession || '').trim()
  return paymentLines.value.some((line) => {
    if (String(line.studentId || '') !== String(app.studentId || '')) return false
    if (String(line.courseCode || '').trim() !== code) return false
    if (line.status !== 'paid') return false
    const lineSession = String(line.academicSession || '').trim()
    if (session && lineSession && lineSession !== session) return false
    const action = String(line.action || line.priorAction || '').trim()
    // demo / 正式：重修缴费行
    if (action === 'Retake') return true
    if (line.isRetake === true) return true
    // 显式标记本学期已缴重修（demo 种子）
    if (line.paidRetakeCurrentTerm === true) return true
    return false
  })
}

/**
 * 构造退课账单行
 * @param {object} app
 * @param {object} opts
 * @returns {object}
 */
function buildDropBillLine(app, opts) {
  const isRefund = Boolean(opts.isRefund)
  const line = {
    id: opts.id || `admin-bill-${app.id}-drop-${opts.courseCode}`,
    studentId: app.studentId,
    courseCode: opts.courseCode,
    courseName: opts.courseName || opts.courseCode,
    credits: opts.credits != null ? opts.credits : 0,
    billableCredits: isRefund ? Number(opts.billableCredits) || 0 : 0,
    feeAmount: isRefund ? Number(opts.feeAmount) || 0 : 0,
    amount: isRefund ? Number(opts.feeAmount) || 0 : 0,
    type: opts.type || 'CORE',
    schoolElectiveCategory: opts.schoolElectiveCategory || '',
    sectionName: opts.sectionName || '01',
    sourceRef: app.id,
    applicationNo: app.applicationNo || '',
    paymentDueAt: '',
    status: 'unpaid',
    paidAt: '',
    orderNo: '',
    academicSession: app.academicSession || '',
    action: 'Drop',
    isRefund,
    // 增量 dd：未缴退课不展示费用
    hideFee: !isRefund,
  }
  line.paymentDueAt = resolveBillLinePaymentDueAt(app, line)
  return line
}

/**
 * 增量 dc/dd/dh：待缴单补退课退费 demo 行（仅已缴本学期重修可退费）
 * 增量 dh：固定两条退费（COMP110/CHEM101），可抵扣加课/重修；去掉未缴无金额对比行
 * @param {object[]} lines
 * @param {object} app
 * @returns {object[]}
 */
function appendDemoDropBillLines(lines, app) {
  if (!app || app.billStatus !== 'pending') return lines || []
  const list = Array.isArray(lines) ? [...lines] : []
  // 仅给多课待缴 demo 单补行
  if (app.id !== 'adr-hist-01') return list

  const hasCode = (code) =>
    list.some((l) => String(l.courseCode || '').trim() === code)

  // 退费行 1：COMP110
  if (!hasCode('COMP110')) {
    list.push(
      buildDropBillLine(app, {
        id: `admin-bill-${app.id}-refund-comp110`,
        courseCode: 'COMP110',
        courseName: 'Programming Fundamentals',
        credits: 3,
        billableCredits: 1,
        feeAmount: 550,
        type: 'CORE',
        isRefund: true,
      }),
    )
  }

  // 退费行 2：CHEM101
  if (!hasCode('CHEM101')) {
    list.push(
      buildDropBillLine(app, {
        id: `admin-bill-${app.id}-refund-chem101`,
        courseCode: 'CHEM101',
        courseName: 'General Chemistry',
        credits: 3,
        billableCredits: 1,
        feeAmount: 400,
        type: 'CORE',
        isRefund: true,
      }),
    )
  }

  return list
}

/**
 * 增量 dh：将退费总额按收费行金额比例写入 balanceOffset（账户余额抵扣）
 * @param {object[]} lines
 * @returns {object[]}
 */
export function applyRefundBalanceOffsets(lines) {
  const list = Array.isArray(lines) ? lines.map((l) => ({ ...l })) : []
  const chargeLines = list.filter((l) => !l.isRefund && !l.hideFee)
  const refundLines = list.filter((l) => l.isRefund && !l.hideFee)
  const refundPool = refundLines.reduce(
    (s, l) => s + Math.abs(resolveBillLineCourseFee(l)),
    0,
  )
  const chargeTotal = chargeLines.reduce(
    (s, l) => s + Math.abs(resolveBillLineCourseFee(l)),
    0,
  )
  if (refundPool <= 0 || chargeTotal <= 0 || !chargeLines.length) return list

  let allocated = 0
  chargeLines.forEach((line, idx) => {
    const fee = Math.abs(resolveBillLineCourseFee(line))
    let offset =
      idx === chargeLines.length - 1
        ? Math.max(0, refundPool - allocated)
        : Math.round((refundPool * fee) / chargeTotal)
    offset = Math.min(offset, fee)
    allocated += offset
    line.balanceOffset = offset
  })
  for (const line of refundLines) {
    line.refundAppliedAsOffset = true
  }
  return list
}

/**
 * @deprecated 增量 dd：改用 appendDemoDropBillLines；dh 起不再含未缴无金额对比行
 * @param {object[]} lines
 * @param {object} app
 */
function appendDemoRefundBillLine(lines, app) {
  return appendDemoDropBillLines(lines, app)
}

function synthesizeLinesFromApp(app) {
  // 优先审批后预估明细，保证与列表预估费用一致
  const fromEstimate = synthesizeLinesFromFeeEstimate(app)
  if (fromEstimate.length) return appendSstBillLine(app, fromEstimate)

  const feeItems = (app.items || []).filter((i) => Number(i.fee) > 0)
  const items =
    feeItems.length > 0
      ? feeItems
      : Number(app.billAmount) > 0
        ? [
            (app.items || []).find((i) => ['Add', 'Retake'].includes(i.action)) ||
              (app.items || [])[0],
          ].filter(Boolean)
        : []
  const paid = app.billStatus === 'paid'
  const courseFeeTotal = feeItems.reduce((s, i) => s + (Number(i.fee) || 0), 0)
  const sst = resolveAppSstAmount(app)
  /** billAmount 若已含税且无逐课 fee，首行只取不含税部分，避免与 SST 行双计 */
  const payableBill = Number(app.billAmount) || 0
  const firstLineFee =
    courseFeeTotal > 0
      ? 0
      : sst > 0 && payableBill > sst
        ? payableBill - sst
        : payableBill

  const lines = items.map((item, idx) => ({
    id: `admin-bill-${app.id}-${item.courseCode || idx}`,
    studentId: app.studentId,
    courseCode: item.courseCode || '—',
    courseName: item.courseName || item.courseCode || '—',
    credits: item.credits || 0,
    billableCredits: item.billableCredits ?? item.credits ?? 0,
    amount:
      Number(item.fee) ||
      (idx === 0 ? (courseFeeTotal > 0 ? 0 : firstLineFee) : 0),
    sectionName: item.sectionName || item.section || '01',
    sourceRef: app.id,
    applicationNo: app.applicationNo || '',
    paymentDueAt: app.paymentDueAt || '',
    status: paid ? 'paid' : 'unpaid',
    paidAt: paid ? app.approvalLog?.slice(-1)?.[0]?.at || '' : '',
    orderNo: '',
    academicSession: app.academicSession || '',
  }))
  return appendSstBillLine(app, lines)
}

/** 是否为 SST 占位课行（不入课程表） */
function isSstBillLine(line) {
  return String(line?.courseCode || '').trim().toUpperCase() === 'SST'
}

/**
 * 课行展示用课程费（优先 feeAmount，避免含税 amount 与合计 SST 双计）
 * @param {object} line
 */
export function resolveBillLineCourseFee(line) {
  if (!line || isSstBillLine(line)) return 0
  if (line.feeAmount != null && line.feeAmount !== '') return Number(line.feeAmount) || 0
  const amount = Number(line.amount) || 0
  const sst = Number(line.sstAmount) || 0
  if (sst > 0 && amount >= sst) return amount - sst
  return amount
}

/**
 * 增量 df：为账单明细课行补齐财务展示字段（demo 可推导）
 * @param {object} line 课行
 * @param {object} app 申请
 * @returns {object}
 */
export function enrichBillLineFinanceFields(line, app) {
  if (!line) return line
  const code = String(line.courseCode || '').trim() || 'X'
  const appNo = String(app?.applicationNo || line.applicationNo || app?.id || 'BILL').trim()
  const billNo = String(line.billNo || '').trim() || `BL-${appNo}-${code}`
  const orderNo = String(line.orderNo || '').trim()
  const paid = line.status === 'paid' || app?.billStatus === 'paid'
  // 未开发票展示为空，由 UI 落「—」
  const invoiceNo = String(line.invoiceNo || '').trim() || (paid && orderNo ? `INV-${orderNo}` : '')
  const termLabel =
    String(line.termLabel || line.academicSession || app?.academicSession || '').trim() || '—'
  const dueAt = String(line.paymentDueAt || app?.paymentDueAt || '').trim()
  const hideFee = Boolean(line.hideFee) || (line.action === 'Drop' && !line.isRefund)

  const rawFee = Math.abs(
    line.displayFee != null ? Number(line.displayFee) || 0 : resolveBillLineCourseFee(line),
  )
  const billAmount = hideFee ? 0 : rawFee
  const isRefund = Boolean(line.isRefund) && !hideFee
  // 增量 di：退费行无缴费截止；支付相关列全 0（账单金额仍展示退费额）
  const dueAtResolved = isRefund ? '' : dueAt
  const waiverAmount =
    hideFee || isRefund ? 0 : Math.max(0, Number(line.waiverAmount) || 0)
  const balanceOffset =
    hideFee || isRefund ? 0 : Math.max(0, Number(line.balanceOffset) || 0)
  const payableAmount =
    hideFee || isRefund ? 0 : Math.max(0, billAmount - waiverAmount - balanceOffset)
  const refundOffsetApplied = Boolean(isRefund && line.refundAppliedAsOffset)
  const paidAmount =
    hideFee || isRefund
      ? 0
      : paid
        ? payableAmount
        : Math.max(0, Number(line.paidAmount) || 0)
  const unpaidAmount =
    hideFee || isRefund ? 0 : Math.max(0, payableAmount - paidAmount)

  let lineBillStatus = 'unpaid'
  if (hideFee && line.action === 'Drop' && !line.isRefund) lineBillStatus = 'none'
  else if (isRefund || refundOffsetApplied) lineBillStatus = 'offset'
  else if (paid || (paidAmount >= payableAmount && payableAmount > 0)) lineBillStatus = 'paid'
  else if (line.status === 'locked') lineBillStatus = 'locked'
  else lineBillStatus = 'unpaid'

  return {
    ...line,
    billNo,
    invoiceNo,
    termLabel,
    dueAt: dueAtResolved,
    paymentDueAt: isRefund ? '' : line.paymentDueAt,
    billAmount,
    waiverAmount,
    balanceOffset,
    payableAmount,
    paidAmount,
    unpaidAmount,
    lineBillStatus,
    hideFee,
  }
}

/**
 * 同申请课行去重：优先 sourceRef===app.id，再按 courseCode 保留一行
 * @param {object[]} lines
 * @param {object} app
 */
function dedupeBillCourseLines(lines, app) {
  const courseLines = (lines || []).filter((l) => !isSstBillLine(l))
  const preferred = courseLines.filter((l) => l.sourceRef === app.id)
  const pool = preferred.length ? preferred : courseLines
  /** @type {Map<string, object>} */
  const byCode = new Map()
  for (const line of pool) {
    const code = String(line.courseCode || '').trim() || line.id
    const existing = byCode.get(code)
    if (!existing) {
      byCode.set(code, line)
      continue
    }
    // 优先带 feeAmount 的行（课程费口径更清晰）
    const preferNew =
      (line.feeAmount != null && line.feeAmount !== '' && (existing.feeAmount == null || existing.feeAmount === '')) ||
      (line.sourceRef === app.id && existing.sourceRef !== app.id)
    if (preferNew) byCode.set(code, line)
  }
  return [...byCode.values()]
}

/**
 * 保证课行有可解析的统一类别字段（禁止明细落成「—」）
 * @param {object} row
 */
function ensureCourseTypeFields(row) {
  const next = { ...row }
  let type = String(next.type || '').trim()
  let school =
    next.schoolElectiveCategory ||
    next.feeStream ||
    ''
  if (!type) {
    // 无类型时：有 feeStream 按 GE；否则默认必修（重修/加课 demo 常见）
    if (school) type = 'GE'
    else type = 'CORE'
  }
  if ((type === 'GE' || type === 'ME') && !school) {
    school = 'arts'
  }
  next.type = type
  if (school) next.schoolElectiveCategory = school
  return next
}

/**
 * 从申请 items 补齐课行类型字段，供统一类别展示
 * @param {object[]} lines
 * @param {object} app
 */
function enrichBillLinesWithCourseType(lines, app) {
  const itemByCode = new Map()
  for (const item of app?.items || []) {
    const code = String(item.courseCode || '').trim()
    if (code) itemByCode.set(code, item)
  }
  return (lines || []).map((line) => {
    const item = itemByCode.get(String(line.courseCode || '').trim())
    const merged = item
      ? {
          ...line,
          courseName: line.courseName || item.courseName || line.courseCode,
          type: line.type || item.type || '',
          schoolElectiveCategory:
            line.schoolElectiveCategory || item.schoolElectiveCategory || item.feeStream || '',
          feeStream: line.feeStream || item.feeStream || '',
          // 收费行补申请类型；退费行保留自身 action/isRefund
          action: line.action || item.action || '',
        }
      : { ...line }
    const withType = ensureCourseTypeFields(merged)
    const dueAt = resolveBillLinePaymentDueAt(app, withType)
    const action = String(withType.action || '').trim()
    // 增量 dd：退课仅「当前学期已缴重修」才退费；否则无费用展示
    let isRefund = Boolean(withType.isRefund)
    let hideFee = Boolean(withType.hideFee)
    if (action === 'Drop') {
      if (!isRefund && isPaidCurrentTermRetakeCourse(app, withType.courseCode)) {
        isRefund = true
        hideFee = false
      }
      if (!isRefund) hideFee = true
    }
    const rawFee = Math.abs(resolveBillLineCourseFee(withType))
    return {
      ...withType,
      paymentDueAt: dueAt,
      isRefund,
      hideFee,
      displayFee: hideFee ? 0 : rawFee,
    }
  })
}

/**
 * 解析整单 SST：申请字段 / SST 行 / 课行 sstAmount
 * @param {object} app
 * @param {object[]} rawLines
 * @param {object[]} courseLines
 */
/**
 * 与学生课程缴费同源 SST（demo 国际生口径）
 * @param {object} app
 * @param {object[]} rawLines
 * @param {object[]} courseLines
 */
function resolveBillSstAmount(app, rawLines, courseLines) {
  const courseFee = (courseLines || []).reduce(
    (s, l) => s + resolveBillLineCourseFee(l),
    0,
  )
  // 优先与学生待缴整单一致：按课程合计 × demo 税率
  const fromStudentPay = computeSstAmount(courseFee, PAYMENT_DEMO_SST_CATEGORY)
  if (fromStudentPay > 0) return fromStudentPay

  const fromApp = resolveAppSstAmount(app)
  if (fromApp > 0) return fromApp
  const fromSstRows = (rawLines || [])
    .filter(isSstBillLine)
    .reduce((s, l) => s + (Number(l.amount) || 0), 0)
  if (fromSstRows > 0) return fromSstRows
  return (courseLines || []).reduce((s, l) => s + (Number(l.sstAmount) || 0), 0)
}

/**
 * @param {object} app
 * @returns {{
 *   unpaid: object[],
 *   paid: object[],
 *   all: object[],
 *   billLines: object[],
 *   paymentDueAt: string,
 *   sstUnpaid: number,
 *   sstPaid: number,
 *   courseFeeUnpaid: number,
 *   courseFeePaid: number,
 *   payableUnpaid: number,
 *   payablePaid: number,
 * }}
 */
export function getApplicationBillDetail(app) {
  const empty = {
    unpaid: [],
    paid: [],
    all: [],
    // 增量 dc：账单明细单表行（待缴收费 + 退费；不含已缴节）
    billLines: [],
    paymentDueAt: '',
    sstUnpaid: 0,
    sstPaid: 0,
    courseFeeCharge: 0,
    courseFeeRefund: 0,
    courseFeeUnpaid: 0,
    courseFeePaid: 0,
    payableUnpaid: 0,
    payablePaid: 0,
  }
  if (!app) return empty
  // 禁止在 computed/列表渲染路径调用 seed/merge（会反复写 paymentLines 导致卡死）
  // 课目以审批后预估为准；paymentLines 仅用于回填已缴 paidAt/orderNo

  // 已缴状态可从 paymentLines 回填 paidAt/orderNo；课目以审批后预估为准
  const existingPayLines = paymentLines.value.filter(
    (l) =>
      l.sourceRef === app.id ||
      (app.applicationNo && l.applicationNo === app.applicationNo),
  )

  const billEstimate = resolveBillFeeEstimate(app)
  const appForSst = {
    ...app,
    feeEstimate: billEstimate || app.feeEstimate,
    sstAmount: billEstimate?.sstAmount ?? app.sstAmount,
  }

  let rawLines = []
  const fromEstimate = synthesizeLinesFromFeeEstimate(app, billEstimate)
  if (fromEstimate.length) {
    rawLines = fromEstimate.map((line) => {
      const paidMatch = existingPayLines.find(
        (e) =>
          e.status === 'paid' &&
          String(e.courseCode || '') === String(line.courseCode || ''),
      )
      if (paidMatch || app.billStatus === 'paid') {
        return {
          ...line,
          status: 'paid',
          paidAt: paidMatch?.paidAt || line.paidAt || '',
          orderNo: paidMatch?.orderNo || line.orderNo || '',
        }
      }
      return line
    })
  } else if (hasBillableFee(app)) {
    // 无预估明细时再回退合成（含旧单）
    rawLines = synthesizeLinesFromApp(app)
  } else if (existingPayLines.length) {
    // 无应付预估：不展示同学号其它课；仅保留已明确挂到本单且已缴的历史行
    rawLines = existingPayLines.filter((l) => l.status === 'paid' && !isSstBillLine(l))
  }

  // 整单语义：以申请 billStatus 为准
  const appBill = String(app.billStatus || '')
  if (appBill === 'paid') {
    rawLines = rawLines.map((l) =>
      l.status === 'paid'
        ? l
        : { ...l, status: 'paid', paidAt: l.paidAt || '', orderNo: l.orderNo || '' },
    )
  } else if (appBill === 'pending' || appBill === 'cancelled') {
    rawLines = rawLines.map((l) =>
      l.status === 'unpaid' || l.status === 'locked'
        ? l
        : { ...l, status: 'unpaid', paidAt: '', orderNo: '' },
    )
  }

  let courseLines = enrichBillLinesWithCourseType(dedupeBillCourseLines(rawLines, app), app)
  // 增量 dc/dd/dh：待缴单附带退课退费行（已缴本学期重修）
  courseLines = enrichBillLinesWithCourseType(appendDemoDropBillLines(courseLines, app), app)
  // 增量 dh：退费按比例抵扣加课/重修（写入 balanceOffset）
  courseLines = applyRefundBalanceOffsets(courseLines)
  // SST / 应付合计仅按收费行
  const chargeLinesForSst = courseLines.filter((l) => !l.isRefund)
  const sstTotal = resolveBillSstAmount(appForSst, rawLines, chargeLinesForSst)

  const unpaid = courseLines.filter((l) => l.status === 'unpaid' || l.status === 'locked')
  const paid = courseLines.filter((l) => l.status === 'paid')
  // 增量 dc：账单明细表 = 待缴收费行 + 退费行
  // 增量 df/dh：财务字段 + 退费抵扣后的待支付
  const billLines = unpaid.map((line) => enrichBillLineFinanceFields(line, app))
  // 增量 dh：课程待缴 = 收费合计 − 退费合计（不为负）
  const courseFeeCharge = unpaid
    .filter((l) => !l.isRefund)
    .reduce((s, l) => s + resolveBillLineCourseFee(l), 0)
  const courseFeeRefund = unpaid
    .filter((l) => l.isRefund)
    .reduce((s, l) => s + resolveBillLineCourseFee(l), 0)
  const courseFeeUnpaid = Math.max(0, courseFeeCharge - courseFeeRefund)
  const courseFeePaid = paid.reduce((s, l) => s + resolveBillLineCourseFee(l), 0)
  // 整单：待缴 SST 进待缴合计；已缴整单 SST 进已缴合计
  const sstUnpaid = appBill === 'paid' ? 0 : sstTotal
  const sstPaid = appBill === 'paid' ? sstTotal : 0

  // 整单截止兜底：申请级或课行最早截止（催缴等仍可用）
  const lineDues = courseLines
    .map((l) => l.paymentDueAt)
    .filter(Boolean)
    .sort()
  return {
    unpaid,
    paid,
    all: courseLines,
    billLines,
    paymentDueAt: app.paymentDueAt || lineDues[0] || '',
    sstUnpaid,
    sstPaid,
    // 增量 di：底栏展示用——收费合计 / 退费合计 / 净值课程
    courseFeeCharge,
    courseFeeRefund,
    courseFeeUnpaid,
    courseFeePaid,
    payableUnpaid: courseFeeUnpaid + sstUnpaid,
    payablePaid: courseFeePaid + sstPaid,
  }
}

/**
 * 课行缴费剩余（增量 dc：按行 paymentDueAt）
 * @param {object} app
 * @param {object} line
 * @param {number} [now]
 */
export function getBillLinePaymentRemainingInfo(app, line, now = Date.now()) {
  if (!line) {
    return { kind: 'unknown', labelKey: null, remainingMs: null, dueAt: '', urgent: false }
  }
  if (line.status === 'paid' || app?.billStatus === 'paid') {
    return {
      kind: 'settled',
      labelKey: null,
      remainingMs: null,
      dueAt: resolveBillLinePaymentDueAt(app, line),
      urgent: false,
    }
  }
  const dueAt = resolveBillLinePaymentDueAt(app, line)
  const dueDate = parseBatchDateTime(dueAt)
  if (!dueDate || Number.isNaN(dueDate.getTime())) {
    return {
      kind: 'unknown',
      labelKey: 'courseRegistration.approval.paymentRemainingUnknown',
      remainingMs: null,
      dueAt,
      urgent: false,
    }
  }
  const remainingMs = dueDate.getTime() - now
  if (remainingMs <= 0) {
    return {
      kind: 'overdue',
      labelKey: 'courseRegistration.approval.paymentOverdue',
      remainingMs,
      dueAt,
      urgent: true,
    }
  }
  return {
    kind: 'remaining',
    labelKey: null,
    remainingMs,
    dueAt,
    urgent: remainingMs < PAYMENT_URGENT_WITHIN_MS,
    warn: remainingMs < PAYMENT_REMIND_WITHIN_MS,
  }
}

/**
 * 根据行级截止 map 重算申请整单最早截止（催缴/列表兜底）
 * @param {object} app
 * @param {Record<string, string>} dueMap
 * @param {object[]} [lines]
 */
function resolveEarliestDueFromMap(app, dueMap, lines = []) {
  const dues = Object.values(dueMap || {}).filter(Boolean).sort()
  if (dues.length) return dues[0]
  const fromLines = (lines || []).map((l) => l.paymentDueAt).filter(Boolean).sort()
  if (fromLines.length) return fromLines[0]
  return app?.paymentDueAt || ''
}

/**
 * 写回单课缴费截止，并同步 paymentLines / 整单最早截止
 * @param {string} appId
 * @param {string} courseCode
 * @param {string} dueStr
 * @param {{ actionLabel?: string }} [meta]
 * @returns {{ ok: boolean, reason?: string, paymentDueAt?: string }}
 */
function writeBillLinePaymentDue(appId, courseCode, dueStr, meta = {}) {
  const code = String(courseCode || '').trim()
  if (!appId || !code || !dueStr) return { ok: false, reason: 'invalid' }

  const idx = addDropApprovalQueue.value.findIndex((a) => a.id === appId)
  if (idx < 0) return { ok: false, reason: 'not_found' }
  const app = addDropApprovalQueue.value[idx]
  if (
    (app.status !== 'Approved' && app.status !== 'PartiallyApproved') ||
    app.billStatus !== 'pending'
  ) {
    return { ok: false, reason: 'bad_status' }
  }

  const stamp = formatLocalDateTimeWithSeconds(new Date())
  const prevMap = { ...(app.billLinePaymentDueAt || {}) }
  const previousDueAt = prevMap[code] || app.paymentDueAt || ''
  const nextMap = { ...prevMap, [code]: dueStr }
  const earliest = resolveEarliestDueFromMap(app, nextMap)

  addDropApprovalQueue.value[idx] = {
    ...app,
    billLinePaymentDueAt: nextMap,
    paymentDueAt: earliest,
    orderRegenLog: [
      ...(app.orderRegenLog || []),
      {
        at: stamp,
        courseCode: code,
        previousDueAt,
        newDueAt: dueStr,
        actor: 'AC Demo',
        note: meta.actionLabel || 'line_extend',
      },
    ],
    approvalLog: [
      ...(app.approvalLog || []),
      {
        at: stamp,
        actor: 'AC Demo',
        action: meta.actionLabel === 'close' ? 'PaymentWindowClosed' : 'PaymentDueExtended',
        comment: `${code} paymentDueAt → ${dueStr}`,
      },
    ],
  }

  try {
    ensureStudentCoursePaymentSeeded()
  } catch {
    /* ignore */
  }

  const touchLine = (line) =>
    (line.sourceRef === appId ||
      (app.applicationNo && line.applicationNo === app.applicationNo)) &&
    String(line.courseCode || '').trim() === code

  const touchedLineIds = new Set()
  paymentLines.value = paymentLines.value.map((line) => {
    if (!touchLine(line)) return line
    if (line.status === 'paid') return line
    touchedLineIds.add(line.id)
    return {
      ...line,
      paymentDueAt: dueStr,
      status: line.status === 'locked' ? 'unpaid' : line.status,
    }
  })

  if (touchedLineIds.size) {
    paymentOrders.value = paymentOrders.value.map((order) => {
      if (order.status !== 'open' && order.status !== 'expired') return order
      const hit = (order.lineIds || []).some((id) => touchedLineIds.has(id))
      return hit ? { ...order, status: 'cancelled' } : order
    })
  }

  feeRosterRows.value = feeRosterRows.value.map((row) => {
    if (row.studentId !== app.studentId) return row
    if (String(row.courseCode || '').trim() !== code) return row
    if (row.paid === 'Y') return row
    return { ...row, paymentDueAt: dueStr, paid: 'N', outstandingFee: 'Y' }
  })

  return { ok: true, paymentDueAt: dueStr }
}

/**
 * 增量 dc：单课缴费延期
 * @param {string} appId 申请主键 id
 * @param {string} courseCode 课号
 * @param {string} newDueAt 本地 YYYY-MM-DD HH:mm:ss
 * @returns {{ ok: boolean, reason?: string, paymentDueAt?: string }}
 */
export function extendBillLinePaymentDue(appId, courseCode, newDueAt) {
  const due = String(newDueAt || '').trim()
  const dueDate = parseBatchDateTime(due)
  if (!due || !dueDate || Number.isNaN(dueDate.getTime())) {
    return { ok: false, reason: 'invalid_due' }
  }
  if (dueDate.getTime() <= Date.now()) {
    return { ok: false, reason: 'due_not_future' }
  }
  const dueStr = formatLocalDateTimeWithSeconds(dueDate)
  return writeBillLinePaymentDue(appId, courseCode, dueStr, { actionLabel: 'extend' })
}

/**
 * 增量 dc：立即关闭该课缴费窗（截止改为当前时刻）
 * @param {string} appId
 * @param {string} courseCode
 * @returns {{ ok: boolean, reason?: string, paymentDueAt?: string }}
 */
export function closeBillLinePaymentWindow(appId, courseCode) {
  const dueStr = formatLocalDateTimeWithSeconds(new Date())
  return writeBillLinePaymentDue(appId, courseCode, dueStr, { actionLabel: 'close' })
}

/**
 * @param {object} app
 * @param {number} [now]
 */
export function getPaymentRemainingInfo(app, now = Date.now()) {
  if (!isHistoryBillRow(app)) {
    return { kind: 'none', labelKey: null, remainingMs: null, dueAt: '', urgent: false }
  }
  if (app.billStatus === 'paid' || app.billStatus === 'cancelled') {
    return { kind: 'settled', labelKey: null, remainingMs: null, dueAt: app.paymentDueAt || '', urgent: false }
  }

  const detail = getApplicationBillDetail(app)
  if (!detail.unpaid.length && app.billStatus !== 'pending') {
    return { kind: 'settled', labelKey: null, remainingMs: null, dueAt: detail.paymentDueAt, urgent: false }
  }

  const dueAt = detail.paymentDueAt || app.paymentDueAt || ''
  const dueDate = parseBatchDateTime(dueAt)
  if (!dueDate || Number.isNaN(dueDate.getTime())) {
    return { kind: 'unknown', labelKey: 'courseRegistration.approval.paymentRemainingUnknown', remainingMs: null, dueAt, urgent: false }
  }

  const remainingMs = dueDate.getTime() - now
  if (remainingMs <= 0) {
    return {
      kind: 'overdue',
      labelKey: 'courseRegistration.approval.paymentOverdue',
      remainingMs,
      dueAt,
      urgent: true,
    }
  }
  return {
    kind: 'remaining',
    labelKey: null,
    remainingMs,
    dueAt,
    urgent: remainingMs < PAYMENT_URGENT_WITHIN_MS,
    warn: remainingMs < PAYMENT_REMIND_WITHIN_MS,
  }
}

export function formatRemainingDuration(ms, t) {
  if (ms == null || ms < 0) return ''
  const totalMin = Math.floor(ms / 60000)
  const days = Math.floor(totalMin / (60 * 24))
  const hours = Math.floor((totalMin % (60 * 24)) / 60)
  const mins = totalMin % 60
  return t('courseRegistration.approval.paymentRemainingDhm', {
    d: days,
    h: hours,
    m: mins,
  })
}

export function canShowBillDetail(app) {
  return isHistoryBillRow(app)
}

/**
 * 将历史申请列表展开为「导出缴费」课行（一行一课；整单 SST/总费用挂在每行供合并）
 * @param {object[]} applications 当前筛选的历史行
 * @returns {object[]}
 */
export function collectApprovalPaymentExportLines(applications = []) {
  const out = []
  for (const app of applications) {
    if (!app || !isHistoryBillRow(app)) continue
    const billStatus = String(app.billStatus || '')
    if (!billStatus || billStatus === 'none') continue
    const detail = getApplicationBillDetail(app)
    const lines = detail.all || []
    if (!lines.length) continue
    // 整单 SST / 总费用（与账单明细合计一致）
    const sstFee =
      billStatus === 'paid'
        ? Number(detail.sstPaid) || 0
        : Number(detail.sstUnpaid) || 0
    const totalFee =
      billStatus === 'paid'
        ? Number(detail.payablePaid) || 0
        : Number(detail.payableUnpaid) || 0
    const billPaid = billStatus === 'paid'
    const applicationNo = app.applicationNo || ''
    for (const line of lines) {
      const credits =
        line.billableCredits != null && line.billableCredits !== ''
          ? Number(line.billableCredits)
          : Number(line.credits) || 0
      out.push({
        mergeKey: applicationNo || app.id || '',
        studentId: app.studentId || line.studentId || '',
        studentName: app.studentName || line.studentName || '',
        applicationNo,
        billStatus,
        paymentStatus: billPaid ? 'paid' : 'unpaid',
        sstFee,
        totalFee,
        courseCode: line.courseCode || '',
        courseName: line.courseName || '',
        credits: Number.isFinite(credits) ? credits : 0,
        courseFee: resolveBillLineCourseFee(line),
      })
    }
  }
  return out
}

export function canRemindPayment(app, _now = Date.now()) {
  if (
    !app ||
    (app.status !== 'Approved' && app.status !== 'PartiallyApproved') ||
    app.billStatus !== 'pending'
  ) {
    return false
  }
  // 历史已生成待缴账单即可催缴（不限剩余不足 24h）
  return true
}

/**
 * 历史「缴费延期」：已通过/部分通过且待缴即可（增量 cw：含未逾期、新生成账单）
 * @param {object|null|undefined} app
 * @param {number} [now] 保留参数以兼容调用方；本步不再用逾期判定
 * @returns {boolean}
 */
export function canRegeneratePaymentOrder(app, now = Date.now()) {
  void now
  if (
    !app ||
    (app.status !== 'Approved' && app.status !== 'PartiallyApproved') ||
    app.billStatus !== 'pending'
  ) {
    return false
  }
  return true
}

export function buildPaymentRemindDraft(app, t) {
  const info = getPaymentRemainingInfo(app)
  const remainText =
    info.kind === 'remaining'
      ? formatRemainingDuration(info.remainingMs, t)
      : t('courseRegistration.approval.paymentOverdue')
  return {
    subject: t('courseRegistration.approval.paymentRemindDraft.subject', {
      name: app.studentName,
      id: app.studentId,
    }),
    body: [
      t('courseRegistration.approval.paymentRemindDraft.greeting', {
        name: app.studentName,
        id: app.studentId,
      }),
      '',
      t('courseRegistration.approval.paymentRemindDraft.line1', {
        no: app.applicationNo,
        due: info.dueAt || '—',
        remain: remainText,
      }),
      t('courseRegistration.approval.paymentRemindDraft.line2'),
      '',
      t('courseRegistration.approval.paymentRemindDraft.signoff'),
    ].join('\n'),
  }
}

/**
 * 延期该申请下全部未缴课截止（增量 bp：缴费时间延期；演示原称「重新生成订单」）
 * @deprecated 增量 dc：改由课行 `extendBillLinePaymentDue`；保留供无课行上下文的旧调用兜底整单延期
 * @param {string} appId 申请主键 id
 * @param {string} newDueAt 本地 YYYY-MM-DD HH:mm:ss
 * @returns {{ ok: boolean, reason?: string, paymentDueAt?: string }}
 */
export function regenerateApplicationPaymentOrder(appId, newDueAt) {
  const due = String(newDueAt || '').trim()
  const dueDate = parseBatchDateTime(due)
  if (!due || !dueDate || Number.isNaN(dueDate.getTime())) {
    return { ok: false, reason: 'invalid_due' }
  }
  if (dueDate.getTime() <= Date.now()) {
    return { ok: false, reason: 'due_not_future' }
  }

  const idx = addDropApprovalQueue.value.findIndex((a) => a.id === appId)
  if (idx < 0) return { ok: false, reason: 'not_found' }
  const app = addDropApprovalQueue.value[idx]
  // 增量 bp：已通过或部分通过 + 待缴 均可延期写回
  if (
    (app.status !== 'Approved' && app.status !== 'PartiallyApproved') ||
    app.billStatus !== 'pending'
  ) {
    return { ok: false, reason: 'bad_status' }
  }

  const dueStr = formatLocalDateTimeWithSeconds(dueDate)
  const stamp = formatLocalDateTimeWithSeconds(new Date())

  addDropApprovalQueue.value[idx] = {
    ...app,
    paymentDueAt: dueStr,
    billStatus: 'pending',
    orderRegenLog: [
      ...(app.orderRegenLog || []),
      { at: stamp, previousDueAt: app.paymentDueAt || '', newDueAt: dueStr, actor: 'AC Demo' },
    ],
    approvalLog: [
      ...(app.approvalLog || []),
      {
        at: stamp,
        actor: 'AC Demo',
        action: 'PaymentDueExtended',
        comment: `paymentDueAt → ${dueStr}`,
      },
    ],
  }

  try {
    ensureStudentCoursePaymentSeeded()
  } catch {
    /* ignore */
  }

  const touchLine = (line) =>
    line.sourceRef === appId ||
    (app.applicationNo && line.applicationNo === app.applicationNo)

  const touchedLineIds = new Set()
  paymentLines.value = paymentLines.value.map((line) => {
    if (!touchLine(line)) return line
    if (line.status === 'paid') return line
    touchedLineIds.add(line.id)
    return { ...line, paymentDueAt: dueStr, status: line.status === 'locked' ? 'unpaid' : line.status }
  })

  // 取消仍 open/expired 且含本申请行的订单，便于学生重新结算
  if (touchedLineIds.size) {
    paymentOrders.value = paymentOrders.value.map((order) => {
      if (order.status !== 'open' && order.status !== 'expired') return order
      const hit = (order.lineIds || []).some((id) => touchedLineIds.has(id))
      return hit ? { ...order, status: 'cancelled' } : order
    })
  }

  const codes = new Set(
    (app.items || []).filter((i) => Number(i.fee) > 0).map((i) => i.courseCode),
  )
  feeRosterRows.value = feeRosterRows.value.map((row) => {
    if (row.studentId !== app.studentId) return row
    if (codes.size && !codes.has(row.courseCode)) return row
    if (row.paid === 'Y') return row
    return { ...row, paymentDueAt: dueStr, paid: 'N', outstandingFee: 'Y' }
  })

  return { ok: true, paymentDueAt: dueStr }
}

/** 默认延期建议：当前时刻 + 3 天 */
export function defaultRegenDueAt(days = 3) {
  return addDaysToDateTime(days)
}

export { isHistoryBillRow, hasBillableFee, formatLocalDateTimeWithSeconds }

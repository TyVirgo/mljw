import { ref } from 'vue'
import {
  computeCreditsAfterApproval,
  detectScheduleConflict,
  suggestApprovalOrder,
  resolveTermCreditMax,
} from './registrationRules.js'
import {
  confirmCoursesFromAddDropItems,
  dropConfirmedCourseByCode,
  getStudentProfileFields,
  holdAddDropSectionSeat,
  releaseAddDropSectionSeat,
} from './studentRegistrationStore.js'
import {
  appendFeeRosterFromApproval,
  cancelFeeRosterRowsForApplication,
} from './feeRosterQueue.js'
import { getPaymentGraceHours } from './registrationRuleSettings.js'
import {
  getSupplementEntry,
  getSupplementDoorStatus,
  entryHasActivePermission,
} from './supplementListQueue.js'
import { isWithinAddDropApplicationWindow } from './addDropApplicationWindow.js'
import { getActiveBatch } from './registrationBatches.js'
import {
  addHoursToDateTime,
  nowDateTimeWithSeconds,
} from './registrationBatchFormUtils.js'
import { isFreshmanStudent } from './studentAudience.js'
import { enrichAddDropQueueSchedule, enrichAddDropApplicationSchedule } from './addDropScheduleDemo.js'
import { ADD_DROP_TYPE_TABS, isShieldedAddDropType } from './addDropListColumns.js'
import { matchesPrimaryTypeFilter, ADD_DROP_PRIMARY_TYPES } from './addDropFormSections.js'
import {
  addDropLineKey,
  addDropApprovalLineKey,
  summarizeLineDecisions,
  sumApplicationActionCredits,
  buildApprovalDecisionTermCreditStrip,
  buildLiveConfirmedTermCreditStrip,
} from './addDropMultiItems.js'
import { matchesAddDropStudentListStatusFilter } from './addDropStudentListStatus.js'
import {
  buildFeeEstimateFromApplicationItems,
  sumAddGraduationExcessBillable,
  sumRetakeFullBillableCredits,
} from './addDropFeeRates.js'
import { buildAddDropPlanRemaining } from './studentRegistrationContext.js'
import { getWhitelistGradExcessPaidElectiveConfig } from './supplementListQueue.js'

/** 行决策为通过（缺省在已通过整单时视为通过） */
function isApprovedLineDecision(item, status) {
  const d = String(item?.lineDecision || '').trim()
  if (d === 'approved') return true
  // 增量 ce：已取消不计通过
  if (d === 'rejected' || d === 'update_required' || d === 'pending' || d === 'cancelled') {
    return false
  }
  return status === 'Approved'
}

/** 审结后计入选课生效 / 账单的行 */
export function filterApprovedAddDropItems(app) {
  const status = String(app?.status || '')
  if (status === 'Rejected') return []
  const items = app?.items || []
  if (status === 'Approved' || status === 'PartiallyApproved') {
    return items.filter((item) => isApprovedLineDecision(item, status))
  }
  return items
}

/**
 * 课表是否已对该审结单生效（无应付即批完生效；有应付须缴完或已标记 scheduleApplied）
 * 增量 bq：显式 `scheduleApplied === false` 禁止落课（即使已缴/无账）
 * @param {object|null|undefined} app
 */
export function isAddDropScheduleEffective(app) {
  if (!app) return false
  const status = String(app.status || '')
  if (status !== 'Approved' && status !== 'PartiallyApproved') return false
  // 演示/业务可显式禁止并入我的选课
  if (app.scheduleApplied === false) return false
  if (app.scheduleApplied) return true
  if (String(app.billStatus || '') === 'paid') return true
  // 待缴：尚未落课
  if (String(app.billStatus || '') === 'pending') return false
  // 无待缴账单：审批结束即视为可进课表
  return true
}

/**
 * 按通过行重建费用快照（部分通过不含不通过/驳回课）
 * @param {object} app
 * @param {object[]} approvedItems
 */
function buildPostDecisionFeePatch(app, approvedItems) {
  const feeEstimate = buildFeeEstimateFromApplicationItems(
    { ...app, items: approvedItems },
    buildAddDropPlanRemaining(app.studentId),
    app.studentCategory || 'Local',
    getWhitelistGradExcessPaidElectiveConfig(app.studentId),
  )
  return {
    feeEstimate,
    billAmount: Number(feeEstimate?.total) || 0,
    excessCredits: sumAddGraduationExcessBillable(feeEstimate),
    billableCredits: Number(feeEstimate?.billableCredits) || 0,
    retakeCredits: sumRetakeFullBillableCredits(feeEstimate),
  }
}

const initialQueue = [
  {
    id: 'adr-001',
    applicationNo: 'ADR2509001',
    studentId: 'COS2409001',
    studentName: 'Ahmad bin Ali',
    programme: 'COS',
    intake: '2409',
    type: 'AddDrop',
    status: 'Pending',
    submittedAt: '2026-07-10 09:15:00',
    currentCredits: 22,
    creditMax: 20,
    billStatus: 'pending',
    billAmount: 1000,
    excessCredits: 2,
    billableCredits: 2,
    dropReason: '课程冲突，调整专业选修课表',
    reason: '课程冲突，调整专业选修课表',
    /**
     * 真超额：毕业 ME 基线 22/24；退 CORE 不减 ME；加 ME 4 → 26/24，计费 2。
     * 学期 ME 仍 8→12/22，学期超出为 0。
     */
    termCreditStripBaseline: {
      geCurrent: 3,
      geMax: 6,
      meCurrent: 8,
      meMax: 22,
      gradGeCurrent: 3,
      gradGeMax: 18,
      gradMeCurrent: 22,
      gradMeMax: 24,
      // 毕业必修与学期必修同源
      gradMandatoryCurrent: 13,
      gradMandatoryMax: 72,
      mandatorySelected: 13,
    },
    feeEstimate: {
      total: 1000,
      sstAmount: 0,
      payableTotal: 1000,
      billableCredits: 2,
      items: [
        {
          courseCode: 'COMP3192',
          billableCredits: 2,
          amount: 1000,
          feeStream: 'arts',
          rate: 500,
        },
      ],
    },
    items: [
      {
        action: 'Drop',
        courseCode: 'COMP201',
        courseName: 'Data Structures',
        credits: 4,
        type: 'CORE',
        sourceType: 'required',
        section: '01',
        time: 'Mon 10:00–12:00',
      },
      {
        action: 'Add',
        courseCode: 'COMP3192',
        courseName: 'Algorithm Design',
        credits: 4,
        type: 'ME',
        schoolElectiveCategory: 'arts',
        // 增量 cg：原 Wed14–16 撞演示基线 SE201；改 Fri 空档
        section: '04',
        time: 'Fri 14:00–16:00',
        retakeGrade: 'F',
        fee: 1000,
      },
    ],
    schedule: [{ day: 'Mon', start: 10, end: 12, course: 'COMP201' }],
    approvalLog: [],
  },
  {
    id: 'adr-002',
    applicationNo: 'ADR2509002',
    studentId: 'DSA2504002',
    studentName: 'Lee Wei Ming',
    programme: 'DSA',
    intake: '2504',
    type: 'Add',
    status: 'Pending',
    submittedAt: '2026-07-11 14:20:00',
    currentCredits: 8,
    creditMax: 20,
    billStatus: 'pending',
    billAmount: 320,
    items: [
      {
        action: 'Add',
        courseCode: 'COMP201',
        courseName: 'Data Structures',
        credits: 4,
        type: 'CORE',
        // 增量 cg：原 Wed14–16 撞 SE201；改 Mon 上午空档
        section: '02',
        time: 'Mon 08:00–10:00',
        fee: 320,
      },
    ],
    schedule: [{ day: 'Tue', start: 9, end: 12, course: 'MPU3183' }],
    approvalLog: [],
  },
  {
    id: 'adr-003',
    applicationNo: 'ADR2509003',
    studentId: 'AIT2409010',
    studentName: 'Siti Nurhaliza',
    programme: 'AIT',
    intake: '2409',
    type: 'Retake',
    status: 'Pending',
    submittedAt: '2026-07-11 16:45:00',
    currentCredits: 16,
    creditMax: 20,
    billStatus: 'pending',
    billAmount: 320,
    retakeType: 'failed',
    addNotes: 'Prefer Friday afternoon section if available.',
    retakeNotes: '',
    items: [
      {
        action: 'Retake',
        courseCode: 'MATH201',
        courseName: 'Linear Algebra',
        credits: 4,
        type: 'CORE',
        section: '01',
        time: 'Fri 14:00–16:00',
        retakeGrade: 'M',
        fee: 320,
        // 详情「曾修课程」列 demo
        replacesCourseCode: 'MATH201',
        replacesCourseName: 'Linear Algebra',
      },
    ],
    schedule: [
      { day: 'Mon', start: 10, end: 12, course: 'COMP201' },
      { day: 'Wed', start: 14, end: 16, course: 'COMP3192' },
    ],
    approvalLog: [],
  },
  {
    id: 'adr-004',
    applicationNo: 'ADR2508001',
    studentId: 'COS2409005',
    studentName: 'Wong Kah Wai',
    programme: 'COS',
    intake: '2409',
    type: 'Drop',
    status: 'Approved',
    submittedAt: '2026-07-05 11:00:00',
    currentCredits: 16,
    creditMax: 20,
    billStatus: 'none',
    billAmount: 0,
    dropReason: '课程负荷调整',
    reason: '课程负荷调整',
    items: [
      {
        action: 'Drop',
        courseCode: 'MPU3183',
        courseName: 'Malaysian Studies',
        credits: 3,
        section: '01',
        time: 'Tue 09:00–12:00',
        lineDecision: 'approved',
      },
    ],
    schedule: [],
    approvalLog: [{ at: '2026-07-05 15:30', actor: 'AC COS', action: 'Approved' }],
  },
  {
    id: 'adr-hist-01',
    applicationNo: 'ADR2509101',
    studentId: 'COS2409018',
    studentName: 'Chen Wei',
    programme: 'COS',
    intake: '2409',
    type: 'Add',
    status: 'Approved',
    submittedAt: '2026-07-18 09:00:00',
    currentCredits: 22,
    creditMax: 20,
    billStatus: 'pending',
    // 增量 dh：2 加课 + 2 重修收费 2700；退费抵扣 950 后课程净值 1750；SST 按收费 6%=162
    billAmount: 1912,
    paymentRemindCount: 1,
    // 增量 dj：静态种子仅占位；运行时 ensureHist01ChargeDueDemo 覆盖为 now+3d
    paymentDueAt: '2026-07-28 23:59:00',
    sstAmount: 162,
    feeEstimate: {
      total: 2700,
      sstAmount: 162,
      payableTotal: 2862,
      billableCredits: 6,
      items: [
        {
          courseCode: 'STAT201',
          courseName: 'Probability & Statistics',
          billableCredits: 1,
          amount: 550,
          feeStream: 'science',
          rate: 550,
          action: 'Add',
        },
        {
          courseCode: 'ENGL201',
          courseName: 'Academic Writing',
          billableCredits: 1,
          amount: 550,
          feeStream: 'arts',
          rate: 550,
          action: 'Add',
        },
        {
          courseCode: 'MATH210',
          courseName: 'Discrete Mathematics',
          billableCredits: 2,
          amount: 800,
          feeStream: 'science',
          rate: 400,
          action: 'Retake',
        },
        {
          courseCode: 'PHYS201',
          courseName: 'Physics II',
          billableCredits: 2,
          amount: 800,
          feeStream: 'science',
          rate: 400,
          action: 'Retake',
        },
      ],
    },
    items: [
      {
        action: 'Add',
        courseCode: 'STAT201',
        courseName: 'Probability & Statistics',
        credits: 3,
        type: 'GE',
        schoolElectiveCategory: 'science',
        // 增量 cg：原 Mon14–16 撞 CYS201；改 Fri 上午
        section: '01',
        time: 'Fri 10:00–12:00',
        fee: 550,
        lineDecision: 'approved',
        lineComment: '符合学期 GE 进度，同意加课。',
      },
      {
        action: 'Add',
        courseCode: 'ENGL201',
        courseName: 'Academic Writing',
        credits: 3,
        type: 'GE',
        schoolElectiveCategory: 'arts',
        // 增量 cg：原 Tue10–12 撞 BUS301；改 Thu 下午空档
        section: '01',
        time: 'Thu 14:00–16:00',
        fee: 550,
        lineDecision: 'approved',
        lineComment: '',
      },
      {
        action: 'Retake',
        courseCode: 'MATH210',
        courseName: 'Discrete Mathematics',
        credits: 3,
        type: 'CORE',
        section: '01',
        time: 'Wed 10:00–12:00',
        fee: 800,
        lineDecision: 'approved',
        lineComment: '重修缴费 demo。',
      },
      {
        action: 'Retake',
        courseCode: 'PHYS201',
        courseName: 'Physics II',
        credits: 3,
        type: 'CORE',
        section: '01',
        time: 'Tue 14:00–16:00',
        fee: 800,
        lineDecision: 'approved',
        lineComment: '',
      },
      // 增量 dh：两条已缴重修退课（退费行由 appendDemoDropBillLines 生成）
      {
        action: 'Drop',
        courseCode: 'COMP110',
        courseName: 'Programming Fundamentals',
        credits: 3,
        type: 'CORE',
        section: '01',
        time: 'Mon 10:00–12:00',
        fee: 0,
        lineDecision: 'approved',
        lineComment: '退已缴重修，退费可抵扣。',
      },
      {
        action: 'Drop',
        courseCode: 'CHEM101',
        courseName: 'General Chemistry',
        credits: 3,
        type: 'CORE',
        section: '01',
        time: 'Thu 10:00–12:00',
        fee: 0,
        lineDecision: 'approved',
        lineComment: '',
      },
    ],
    schedule: [],
    approvalLog: [{ at: '2026-07-18 15:00', actor: 'AC COS', action: 'Approved' }],
  },
  {
    id: 'adr-hist-02',
    applicationNo: 'ADR2509102',
    studentId: 'DSA2409011',
    studentName: 'Nur Aisyah',
    programme: 'DSA',
    intake: '2409',
    type: 'Retake',
    status: 'PartiallyApproved',
    submittedAt: '2026-07-17 11:20:00',
    currentCredits: 18,
    creditMax: 20,
    billStatus: 'pending',
    billAmount: 550,
    paymentRemindCount: 2,
    paymentDueAt: '2026-07-25 23:59:00',
    retakeType: 'failed',
    items: [
      {
        action: 'Retake',
        courseCode: 'COMP201',
        courseName: 'Data Structures',
        credits: 4,
        type: 'CORE',
        // 增量 cg：原 Wed14–16 撞 SE201；改 Mon 上午
        section: '01',
        time: 'Mon 08:00–10:00',
        retakeGrade: 'F',
        fee: 1100,
        lineDecision: 'rejected',
        lineComment: '本学期名额已满，建议下学期再申请重修。',
      },
      {
        action: 'Retake',
        courseCode: 'MATH201',
        courseName: 'Linear Algebra',
        credits: 4,
        type: 'CORE',
        section: '01',
        time: 'Fri 14:00–16:00',
        retakeGrade: 'F',
        fee: 550,
        lineDecision: 'approved',
        lineComment: '成绩与课表核对无误，同意重修。',
      },
      // 增量 ce：学生重提取消行永久保留，详情/审批只读「已取消」
      {
        action: 'Retake',
        courseCode: 'STAT201',
        courseName: 'Probability',
        credits: 3,
        type: 'CORE',
        section: '01',
        time: 'Mon 10:00–12:00',
        retakeGrade: 'F',
        fee: 0,
        lineDecision: 'cancelled',
        lineComment: '',
      },
    ],
    schedule: [],
    approvalLog: [{ at: '2026-07-17 16:40', actor: 'AC DSA', action: 'PartiallyApproved' }],
  },
  {
    id: 'adr-hist-03',
    applicationNo: 'ADR2509103',
    studentId: 'SWE2409008',
    studentName: 'Tan Mei Ling',
    programme: 'SWE',
    intake: '2409',
    type: 'Add',
    status: 'Approved',
    submittedAt: '2026-07-16 10:00:00',
    currentCredits: 20,
    creditMax: 20,
    billStatus: 'paid',
    billAmount: 550,
    paymentRemindCount: 1,
    paymentDueAt: '2026-07-18 23:59:00',
    sstAmount: 33,
    items: [
      {
        action: 'Add',
        courseCode: 'AI110',
        courseName: 'Introduction to AI',
        credits: 3,
        type: 'GE',
        schoolElectiveCategory: 'ai_open',
        // 增量 cg：原 Thu09–11 与 CST201 Thu10–12 重叠；改 Fri 上午
        section: '01',
        time: 'Fri 08:00–10:00',
        fee: 550,
        lineDecision: 'approved',
      },
    ],
    schedule: [],
    approvalLog: [{ at: '2026-07-16 14:00', actor: 'AC SWE', action: 'Approved' }],
  },
  {
    id: 'adr-005',
    applicationNo: 'ADR2509004',
    studentId: 'COS2409022',
    studentName: 'Priya Devi',
    programme: 'COS',
    intake: '2409',
    type: 'AddDrop',
    status: 'Pending',
    submittedAt: '2026-07-12 10:00:00',
    currentCredits: 12,
    creditMax: 20,
    billStatus: 'none',
    billAmount: 0,
    dropReason: '个人兴趣调整，更换专业选修',
    reason: '个人兴趣调整，更换专业选修',
    items: [
      {
        action: 'Drop',
        courseCode: 'COMP101',
        courseName: 'Introduction to Programming',
        credits: 4,
        section: '01',
        weekRange: '1-18',
        lecturers: 'Dr. Lim',
        meetings: [{ time: 'Thu 14:00–16:00', room: 'A1#101', weekRange: '1-18' }],
      },
      {
        action: 'Add',
        courseCode: 'COMP201',
        courseName: 'Data Structures',
        credits: 4,
        section: '02',
        // 增量 cg：原 Mon14–16 撞 CYS201；改 Thu 下午空档
        time: 'Thu 14:00–16:00',
        weekRange: '1-5',
        lecturers: 'Dr. Sarah',
        fee: 0,
        meetings: [{ time: 'Thu 14:00–16:00', room: 'A3#509', weekRange: '1-5' }],
      },
    ],
    schedule: [{ day: 'Thu', start: 14, end: 16, course: 'COMP101' }],
    approvalLog: [],
  },
  {
    id: 'adr-006',
    applicationNo: 'ADR2508002',
    studentId: 'DSA2409008',
    studentName: 'Raj Kumar',
    programme: 'DSA',
    intake: '2409',
    type: 'Add',
    status: 'Rejected',
    submittedAt: '2026-07-04 16:00:00',
    currentCredits: 20,
    creditMax: 20,
    billStatus: 'none',
    billAmount: 0,
    items: [
      {
        action: 'Add',
        courseCode: 'MATH201',
        courseName: 'Linear Algebra',
        type: 'CORE',
        credits: 4,
        section: '01',
        time: 'Fri 14:00–16:00',
        fee: 320,
        // 已驳回样例：行操作驳回（可重新提交）
        lineDecision: 'update_required',
        lineComment: '学分超限，请调整后重提',
      },
    ],
    schedule: [{ day: 'Tue', start: 9, end: 12, course: 'MPU3183' }],
    approvalLog: [{ at: '2026-07-05 09:00', actor: 'AC DSA', action: 'Update Required', comment: 'Credit max exceeded' }],
  },
  {
    id: 'adr-007',
    applicationNo: 'ADR2508003',
    studentId: 'AIT2504003',
    studentName: 'Hassan Ibrahim',
    programme: 'AIT',
    intake: '2504',
    type: 'Retake',
    status: 'Approved',
    submittedAt: '2026-07-03 14:00:00',
    currentCredits: 14,
    creditMax: 20,
    billStatus: 'paid',
    billAmount: 480,
    paymentDueAt: '2026-07-06 23:59:00',
    retakeType: 'failed',
    items: [
      {
        action: 'Retake',
        courseCode: 'COMP101',
        courseName: 'Introduction to Programming',
        credits: 4,
        type: 'CORE',
        section: '01',
        time: 'Mon 08:00–10:00',
        retakeGrade: 'F',
        fee: 480,
      },
    ],
    schedule: [],
    approvalLog: [{ at: '2026-07-04 10:00', actor: 'AC AIT', action: 'Approved' }],
  },
  {
    id: 'adr-008',
    applicationNo: 'ADR2508004',
    studentId: 'COS2504015',
    studentName: 'Tan Mei Ling',
    programme: 'COS',
    intake: '2504',
    type: 'Add',
    status: 'Cancelled',
    submittedAt: '2026-07-02 11:00:00',
    currentCredits: 0,
    creditMax: 20,
    billStatus: 'cancelled',
    billAmount: 320,
    items: [
      {
        action: 'Add',
        courseCode: 'COMP201',
        courseName: 'Data Structures',
        credits: 4,
        section: '01',
        time: 'Mon 10:00–12:00',
        fee: 320,
      },
    ],
    schedule: [],
    approvalLog: [
      { at: '2026-07-02 15:00', actor: 'AC COS', action: 'Approved' },
      { at: '2026-07-04 15:00', actor: 'System', action: 'Cancelled', comment: 'Bill unpaid 48h' },
    ],
  },
  {
    id: 'adr-hist-04',
    applicationNo: 'ADR2509104',
    studentId: 'SWE2409012',
    studentName: 'Lim Jia Hui',
    programme: 'SWE',
    intake: '2409',
    type: 'AddDrop',
    status: 'Approved',
    submittedAt: '2026-07-19 08:30:00',
    currentCredits: 20,
    creditMax: 20,
    billStatus: 'pending',
    billAmount: 1060,
    paymentRemindCount: 0,
    sstAmount: 60,
    billableCredits: 2,
    excessCredits: 2,
    dropReason: '更换专业选修以匹配毕业进度',
    reason: '更换专业选修以匹配毕业进度',
    termCreditStripBaseline: {
      geCurrent: 3,
      geMax: 6,
      meCurrent: 8,
      meMax: 22,
      gradGeCurrent: 3,
      gradGeMax: 18,
      gradMeCurrent: 22,
      gradMeMax: 24,
      // 毕业必修与学期必修同源
      gradMandatoryCurrent: 13,
      gradMandatoryMax: 72,
      mandatorySelected: 13,
    },
    feeEstimate: {
      total: 1000,
      sstAmount: 60,
      payableTotal: 1060,
      billableCredits: 2,
      items: [
        { courseCode: 'COMP3192', billableCredits: 2, amount: 1000, feeStream: 'arts', rate: 500 },
      ],
    },
    items: [
      {
        action: 'Drop',
        courseCode: 'COMP101',
        courseName: 'Introduction to Programming',
        credits: 4,
        type: 'CORE',
        sourceType: 'required',
        section: '01',
        time: 'Thu 14:00–16:00',
        lineDecision: 'approved',
      },
      {
        action: 'Add',
        courseCode: 'COMP3192',
        courseName: 'Algorithm Design',
        credits: 4,
        type: 'ME',
        schoolElectiveCategory: 'arts',
        // 增量 cg：原 Wed14–16 撞 SE201；改 Fri 下午（与课库 sec04 一致）
        section: '04',
        time: 'Fri 14:00–16:00',
        fee: 1000,
        lineDecision: 'approved',
      },
    ],
    schedule: [],
    approvalLog: [{ at: '2026-07-19 14:00', actor: 'AC SWE', action: 'Approved' }],
  },
  {
    id: 'adr-hist-05',
    applicationNo: 'ADR2509105',
    studentId: 'AIT2409020',
    studentName: 'Ahmad Faizal',
    programme: 'AIT',
    intake: '2409',
    type: 'RetakeDrop',
    status: 'Approved',
    submittedAt: '2026-07-20 10:15:00',
    currentCredits: 16,
    creditMax: 20,
    billStatus: 'paid',
    billAmount: 583,
    paymentRemindCount: 1,
    paymentDueAt: '2026-07-22 23:59:00',
    sstAmount: 33,
    retakeType: 'failed',
    addNotes: '',
    retakeNotes: '退统计导论后重修线性代数，课表已核对无冲突。',
    dropReason: '重修线性代数，退选统计导论腾出名额',
    reason: '重修线性代数，退选统计导论腾出名额',
    feeEstimate: {
      total: 550,
      sstAmount: 33,
      payableTotal: 583,
      billableCredits: 1,
      items: [
        { courseCode: 'MATH201', billableCredits: 1, amount: 550, feeStream: 'science', rate: 550 },
      ],
    },
    items: [
      {
        action: 'Drop',
        // 课库无 STAT101：行内写明 type+校选，详情统一类别 → GE03
        courseCode: 'STAT101',
        courseName: 'Intro Statistics',
        credits: 3,
        type: 'GE',
        schoolElectiveCategory: 'science',
        section: '01',
        time: 'Mon 09:00–11:00',
        lineDecision: 'approved',
      },
      {
        action: 'Retake',
        courseCode: 'MATH201',
        courseName: 'Linear Algebra',
        credits: 4,
        type: 'CORE',
        section: '01',
        time: 'Fri 14:00–16:00',
        retakeGrade: 'F',
        fee: 550,
        lineDecision: 'approved',
        replacesCourseCode: 'MATH201',
        replacesCourseName: 'Linear Algebra',
      },
    ],
    schedule: [],
    approvalLog: [{ at: '2026-07-20 16:00', actor: 'AC AIT', action: 'Approved' }],
  },
]

export const addDropApprovalQueue = ref(
  enrichAddDropQueueSchedule(
    initialQueue.map((item) => {
      const academicSession = item.academicSession || '2026/09'
      return {
        ...item,
        academicSession,
        creditMax: item.creditMax ?? resolveTermCreditMax(academicSession),
      }
    }),
  ),
)

export function classifyAddDropBucket(row, tab) {
  // 单级审批：In Review 兼容并入待审批；不再有「已提交」桶
  if (tab === 'pending') {
    return row.status === 'Pending' || row.status === 'In Review' ? 'pending' : null
  }
  if (tab === 'history') {
    return ['Approved', 'Rejected', 'Cancelled', 'PartiallyApproved'].includes(row.status)
      ? 'history'
      : null
  }
  return null
}

function normalizeBillStatus(status) {
  if (status == null || status === '' || status === 'none') return 'none'
  return String(status)
}

export function filterAddDropQueue(rows, tab, filters = {}) {
  let list = rows.filter((row) => !isShieldedAddDropType(row.type) && classifyAddDropBucket(row, tab))
  if (filters.programme) {
    const kw = String(filters.programme).toLowerCase()
    list = list.filter((r) => {
      const code = String(r.programme || r.programmeCode || '').toLowerCase()
      const name = String(r.programmeName || '').toLowerCase()
      return code.includes(kw) || name.includes(kw)
    })
  }
  if (filters.type) {
    list = list.filter((r) => matchesPrimaryTypeFilter(r.type, filters.type, r))
  }
  if (filters.status) {
    // 增量 z：历史筛选项可为四态键（已驳回/已结束/已取消），亦兼容内部码
    list = list.filter(
      (r) =>
        matchesAddDropStudentListStatusFilter(r, filters.status) ||
        r.status === filters.status,
    )
  }
  if (filters.billStatus) {
    list = list.filter((r) => normalizeBillStatus(r.billStatus) === filters.billStatus)
  }
  if (filters.academicSession) {
    const session = String(filters.academicSession).trim().toLowerCase()
    list = list.filter((r) => String(r.academicSession || '').toLowerCase() === session)
  }
  if (filters.studentId) {
    const kw = String(filters.studentId).trim().toLowerCase()
    list = list.filter((r) => String(r.studentId || '').toLowerCase().includes(kw))
  }
  if (filters.studentName) {
    const kw = String(filters.studentName).trim().toLowerCase()
    list = list.filter((r) => String(r.studentName || '').toLowerCase().includes(kw))
  }
  if (filters.keyword) {
    const kw = String(filters.keyword).trim().toLowerCase()
    list = list.filter((r) => {
      const no = String(r.applicationNo || '').toLowerCase()
      const sid = String(r.studentId || '').toLowerCase()
      const name = String(r.studentName || '').toLowerCase()
      return no.includes(kw) || sid.includes(kw) || name.includes(kw)
    })
  }
  if (filters.applicationNo) {
    const kw = String(filters.applicationNo).trim().toLowerCase()
    list = list.filter((r) => String(r.applicationNo || '').toLowerCase().includes(kw))
  }
  return list
}

export function getAddDropApplicationById(id) {
  return addDropApprovalQueue.value.find((item) => item.id === id) || null
}

export function buildAddDropValidation(application) {
  const dropCredits = application.items
    .filter((i) => i.action === 'Drop')
    .reduce((sum, i) => sum + i.credits, 0)
  const addCredits = application.items
    .filter((i) => ['Add', 'Retake'].includes(i.action))
    .reduce((sum, i) => sum + i.credits, 0)
  const creditsAfter = computeCreditsAfterApproval(application.currentCredits, dropCredits, addCredits)
  // 仅作展示/核对；超分不拦截审批（见 approveAddDropApplication）
  const creditOk = creditsAfter <= application.creditMax
  const addItem = application.items.find((i) => ['Add', 'Retake'].includes(i.action))
  let conflict = false
  if (addItem?.time) {
    const match = addItem.time.match(/(\w+)\s+(\d+):(\d+)–(\d+):(\d+)/)
    if (match) {
      const dayMap = { Mon: 'Mon', Tue: 'Tue', Wed: 'Wed', Thu: 'Thu', Fri: 'Fri' }
      const slot = {
        day: dayMap[match[1]] || match[1],
        start: Number(match[2]) + Number(match[3]) / 60,
        end: Number(match[4]) + Number(match[5]) / 60,
      }
      conflict = detectScheduleConflict(slot, application.schedule)
    }
  }
  const order = suggestApprovalOrder(application.items)
  const retakeF = application.items.some((i) => i.retakeGrade === 'F')
  const retakeM = application.items.some((i) => i.retakeGrade === 'M')
  return {
    creditsAfter,
    creditOk,
    conflict,
    suggestedOrder: order.map((i) => `${i.action} ${i.courseCode}`).join(' → '),
    retakePriority: retakeF && retakeM ? 'F' : null,
    dropCredits,
    addCredits,
  }
}

/** 审批应收金额：items.fee → billAmount → feeEstimate.total */
export function resolveAddDropBillAmount(app) {
  if (!app) return 0
  const fromItems = (app.items || []).reduce((sum, i) => sum + (Number(i.fee) || 0), 0)
  if (fromItems > 0) return fromItems
  const fromBill = Number(app.billAmount)
  if (Number.isFinite(fromBill) && fromBill > 0) return fromBill
  const fromEst = Number(app.feeEstimate?.total)
  if (Number.isFinite(fromEst) && fromEst > 0) return fromEst
  return 0
}

export function addDropApplicationHasBillableFee(app) {
  if (resolveAddDropBillAmount(app) > 0) return true
  const excess = Number(app?.excessCredits ?? app?.billableCredits ?? app?.feeEstimate?.billableCredits)
  return Number.isFinite(excess) && excess > 0
}

/**
 * 从 options.lineComments 取某行意见
 * @param {object|null} lineComments
 * @param {object} item
 * @param {number} idx
 */
function resolveLineCommentFromOptions(lineComments, item, idx) {
  if (!lineComments) return String(item?.lineComment || '').trim()
  const bareKey = addDropLineKey(item)
  const approvalKey = addDropApprovalLineKey(item, idx)
  const raw =
    lineComments[idx] ??
    lineComments[approvalKey] ??
    lineComments[bareKey] ??
    lineComments[item?.courseCode] ??
    item?.lineComment
  return String(raw || '').trim()
}

export function approveAddDropApplication(id, comment = '', generateBill = true, options = {}) {
  const index = addDropApprovalQueue.value.findIndex((item) => item.id === id)
  if (index === -1) return { ok: false }
  const app = addDropApprovalQueue.value[index]

  const lineDecisions = options.lineDecisions || null
  const lineComments = options.lineComments || null
  // 增量 aa：行决策含驳回时改走 requestAddDropUpdate（整单已驳回，不落课/不生账单）
  const mappedPreview = (app.items || []).map((item, idx) => {
    const bareKey = addDropLineKey(item)
    const approvalKey = addDropApprovalLineKey(item, idx)
    const fromMap =
      lineDecisions?.[idx] ??
      lineDecisions?.[approvalKey] ??
      lineDecisions?.[bareKey] ??
      lineDecisions?.[item.courseCode]
    return String(fromMap || item.lineDecision || 'approved')
  })
  if (mappedPreview.some((d) => d === 'update_required')) {
    return requestAddDropUpdate(id, comment, {
      lineDecisions,
      lineComments,
    })
  }
  const items = (app.items || []).map((item, idx) => {
    const bareKey = addDropLineKey(item)
    const approvalKey = addDropApprovalLineKey(item, idx)
    const fromMap =
      lineDecisions?.[idx] ??
      lineDecisions?.[approvalKey] ??
      lineDecisions?.[bareKey] ??
      lineDecisions?.[item.courseCode]
    const decision = String(fromMap || item.lineDecision || 'approved').trim()
    // 增量 bq/ce：保留已取消；其余仅通过 / 不通过 → 展示已结束
    let resolved = 'approved'
    if (decision === 'cancelled') resolved = 'cancelled'
    else if (decision === 'rejected') resolved = 'rejected'
    return {
      ...item,
      lineDecision: resolved,
      // 行级评价意见写入课行
      lineComment: resolveLineCommentFromOptions(lineComments, item, idx),
    }
  })
  const status = summarizeLineDecisions(items)
  const approvedItems = items.filter((i) => i.lineDecision === 'approved')
  const draftForStrip = { ...app, items, status }
  const termCreditStrip = buildApprovalDecisionTermCreditStrip(draftForStrip, {})
  const feePatch = buildPostDecisionFeePatch(draftForStrip, approvedItems)
  const fee = Number(feePatch.billAmount) || 0

  // 超分为加课常态：不因学分超限拦截，仅核对信息后可通过
  const patch = {
    items,
    status,
    termCreditStrip,
    ...feePatch,
    approvalLog: [
      ...app.approvalLog,
      {
        at: new Date().toISOString().slice(0, 16).replace('T', ' '),
        actor: 'AC Demo',
        action: status === 'PartiallyApproved' ? 'PartiallyApproved' : 'Approved',
        comment,
        stage: 'Academic Coordinator',
      },
    ],
  }
  if (generateBill && fee > 0 && status !== 'Rejected') {
    const hasRetake =
      approvedItems.some((i) => i.action === 'Retake') ||
      String(app.type || '') === 'Retake' ||
      String(app.type || '') === 'RetakeDrop'
    patch.billStatus = 'pending'
    // 增量 ay：账单生成时间（与缴费待收费展示同源）
    patch.billGeneratedAt = nowDateTimeWithSeconds()
    if (hasRetake) {
      // 重修通过后付费默认 72 小时
      patch.paymentGraceDays = null
      patch.paymentGraceHours = 72
      patch.paymentDueAt = addHoursToDateTime(72)
    } else {
      // CR107：校级全局缴费宽限（小时）
      const graceHours = getPaymentGraceHours()
      patch.paymentGraceDays = null
      patch.paymentGraceHours = graceHours
      patch.paymentDueAt = addHoursToDateTime(graceHours)
    }
    // 通过后催缴次数从 0 起；仅点击「发送邮件提醒」后累计
    patch.paymentRemindCount = 0
  } else if (status === 'Rejected' || fee <= 0) {
    patch.billStatus = app.billStatus === 'paid' ? app.billStatus : ''
    patch.billAmount = 0
    patch.paymentDueAt = ''
    patch.billGeneratedAt = ''
  }
  const needsPayment = Boolean(generateBill && fee > 0 && status !== 'Rejected')
  addDropApprovalQueue.value[index] = { ...app, ...patch }

  // 写回选课 / 缴费名单失败不回滚已通过状态（原型侧写）
  try {
    // 无应付：审批结束即落课；有应付：缴费成功后再落课（学分随之变）
    if (!needsPayment && approvedItems.length) {
      applyApprovedAddDropScheduleEffects(
        { ...app, ...patch, scheduleApplied: false },
        approvedItems,
      )
    }
    if (needsPayment) {
      appendFeeRosterFromApproval({ ...app, ...patch, items: approvedItems })
      // 动态 import，避免与 studentCoursePaymentStore 循环依赖
      import('./studentCoursePaymentStore.js')
        .then((mod) => {
          if (typeof mod.mergeLiveUnpaidFromApproval === 'function') {
            mod.mergeLiveUnpaidFromApproval()
          }
        })
        .catch(() => {
          /* demo：缴费同步失败不阻断审批 */
        })
    }
  } catch {
    /* demo：侧写异常不影响审批通过 */
  }

  return { ok: true, status }
}

/**
 * 将通过行落入当前学生课表（退课 + 确认加/重修）
 * @param {object} app
 * @param {object[]} [approvedItems]
 */
export function applyApprovedAddDropScheduleEffects(app, approvedItems = null) {
  if (!app?.id) return { ok: false }
  if (app.scheduleApplied) return { ok: true, skipped: true }
  const items =
    approvedItems ||
    filterApprovedAddDropItems({ ...app, status: app.status || 'Approved' })
  if (!items.length) return { ok: true, skipped: true }
  const currentId = getStudentProfileFields().studentId
  if (app.studentId !== currentId) return { ok: false, reason: 'not_current_student' }
  for (const item of items) {
    if (item.action === 'Drop' && item.courseCode) {
      dropConfirmedCourseByCode(item.courseCode)
    }
  }
  confirmCoursesFromAddDropItems(items, {
    seatAlreadyHeld: Boolean((app.seatHolds || []).length),
  })
  const liveStrip = buildLiveConfirmedTermCreditStrip()
  const index = addDropApprovalQueue.value.findIndex((a) => a.id === app.id)
  if (index >= 0) {
    addDropApprovalQueue.value[index] = {
      ...addDropApprovalQueue.value[index],
      scheduleApplied: true,
      termCreditStrip: liveStrip,
    }
  }
  return { ok: true }
}

/** 再次发送缴费提醒邮件：次数 +1 */
export function incrementPaymentRemindCount(id) {
  const index = addDropApprovalQueue.value.findIndex((item) => item.id === id)
  if (index === -1) return { ok: false }
  const app = addDropApprovalQueue.value[index]
  const next = (Number(app.paymentRemindCount) || 0) + 1
  addDropApprovalQueue.value[index] = { ...app, paymentRemindCount: next }
  return { ok: true, paymentRemindCount: next }
}

/**
 * 保证申请含 items（详情审批弹窗逐课操作依赖）
 * @param {object|null} app
 * @returns {object|null}
 */
export function ensureApplicationItems(app) {
  if (!app) return app
  if (Array.isArray(app.items) && app.items.length) return app
  const items = []
  const snap = app.courseSnapshots || {}
  const pushFromSnap = (action, s) => {
    if (!s?.courseCode && !s?.code) return
    items.push({
      action,
      courseCode: s.courseCode || s.code || '',
      courseName: s.courseName || s.name || '',
      credits: Number(s.credits) || 0,
      section: s.sectionCode || s.section || s.groupNo || '01',
      sectionCode: s.sectionCode || s.section || '',
      sectionName: s.sectionName || '',
      weekRange: s.weekRange || '',
      time: s.classTime || s.time || '',
      classTime: s.classTime || s.time || '',
      venue: s.venue || s.room || '',
      lecturers: s.lecturers || s.lecturer || '',
      meetings: s.meetings || null,
      lineDecision: 'pending',
      fee: Number(s.fee) || 0,
    })
  }
  if (snap.drop) pushFromSnap('Drop', snap.drop)
  if (snap.add) pushFromSnap('Add', snap.add)
  if (snap.retake) pushFromSnap('Retake', snap.retake)
  if (!items.length && app.courseCode) {
    const action =
      app.type === 'Drop' ? 'Drop' : app.type === 'Retake' || app.type === 'RetakeDrop' ? 'Retake' : 'Add'
    items.push({
      action,
      courseCode: app.courseCode,
      courseName: app.courseName || app.courseCode,
      credits: Number(app.credits) || 0,
      section: app.sectionCode || '01',
      lineDecision: 'pending',
      fee: Number(app.billAmount) || 0,
    })
  }
  if (!items.length) return app
  const next = { ...app, items }
  const index = addDropApprovalQueue.value.findIndex((a) => a.id === app.id)
  if (index >= 0) addDropApprovalQueue.value[index] = next
  return next
}

/**
 * 详情/审批：按环节行决策投影学分要求，并补齐本次申请三学分
 * 待审无决策=全量计入；审结后仅通过行计入（与审批弹框同源）
 * @param {object|null} app
 */
export function ensureApplicationDetailCredits(app) {
  if (!app) return app
  const base = ensureApplicationItems(app)
  const items = base.items || []
  const status = String(base.status || '')
  const settled =
    status === 'Approved' || status === 'PartiallyApproved' || status === 'Rejected'
  const creditItems = settled ? filterApprovedAddDropItems(base) : items
  const applicationCredits = settled
    ? sumApplicationActionCredits(creditItems)
    : base.applicationCredits && typeof base.applicationCredits === 'object'
      ? {
          add: Number(base.applicationCredits.add) || 0,
          retake: Number(base.applicationCredits.retake) || 0,
          drop: Number(base.applicationCredits.drop) || 0,
        }
      : sumApplicationActionCredits(items)
  // 当前生已落课/已付款：详情用课表确认态
  // 增量 bk：Rejected 待重提 MUST NOT 用纯 live——按行决策投影（已通过计入；不通过/驳回不计），与重提主界面同源
  const currentId = getStudentProfileFields().studentId
  const isCurrentStudent = String(base.studentId || '') === String(currentId || '')
  const billPending = String(base.billStatus || '') === 'pending'
  const useLiveStrip =
    settled &&
    isCurrentStudent &&
    status !== 'Rejected' &&
    (base.scheduleApplied || base.billStatus === 'paid' || !billPending)

  let termCreditStrip = null
  if (useLiveStrip) {
    termCreditStrip = buildLiveConfirmedTermCreditStrip()
  } else if (items.length) {
    // 用 items 上 lineDecision 建 map，与重提/审批投影口径一致
    /** @type {Record<string, string>} */
    const decisionsByKey = {}
    items.forEach((item, idx) => {
      const decision = String(item?.lineDecision || 'pending').trim() || 'pending'
      const approvalKey = addDropApprovalLineKey(item, idx)
      const bareKey = addDropLineKey(item)
      decisionsByKey[approvalKey] = decision
      if (bareKey) decisionsByKey[bareKey] = decision
      decisionsByKey[idx] = decision
    })
    termCreditStrip = buildApprovalDecisionTermCreditStrip(base, decisionsByKey)
  } else {
    termCreditStrip = base.termCreditStrip || null
  }
  let feeEstimate = base.feeEstimate
  // 增量 dj：adr-hist-01 保留种子 feeEstimate（计划重算会把加课 GE 算成 0，导致账单少行）
  if (settled && base.id !== 'adr-hist-01') {
    feeEstimate = buildFeeEstimateFromApplicationItems(
      { ...base, items: filterApprovedAddDropItems(base) },
      buildAddDropPlanRemaining(base.studentId),
      base.studentCategory || 'Local',
      getWhitelistGradExcessPaidElectiveConfig(base.studentId),
    )
  }

  if (
    base.applicationCredits?.add === applicationCredits.add &&
    base.applicationCredits?.retake === applicationCredits.retake &&
    base.applicationCredits?.drop === applicationCredits.drop &&
    base.termCreditStrip === termCreditStrip &&
    base.feeEstimate === feeEstimate
  ) {
    return base
  }
  return { ...base, applicationCredits, termCreditStrip, feeEstimate }
}

/**
 * 拒绝整单；可选写入各行 lineComment
 * @param {string} id
 * @param {string} [comment]
 * @param {{ lineComments?: object }} [options]
 */
export function rejectAddDropApplication(id, comment = '', options = {}) {
  const index = addDropApprovalQueue.value.findIndex((item) => item.id === id)
  if (index === -1) return { ok: false }
  const app = addDropApprovalQueue.value[index]
  if (app.status === 'Pending' || app.status === 'In Review') {
    releaseSeatsForApplication(app)
  }
  const lineComments = options.lineComments || null
  const items = (app.items || []).map((item, idx) => ({
    ...item,
    lineDecision: 'rejected',
    lineComment: resolveLineCommentFromOptions(lineComments, item, idx),
  }))
  const draft = { ...app, items, status: 'Rejected' }
  const termCreditStrip = buildApprovalDecisionTermCreditStrip(draft, {})
  const feePatch = buildPostDecisionFeePatch(draft, [])
  addDropApprovalQueue.value[index] = {
    ...app,
    items,
    status: 'Rejected',
    termCreditStrip,
    ...feePatch,
    billStatus: '',
    billAmount: 0,
    paymentDueAt: '',
    seatHolds: [],
    approvalLog: [
      ...app.approvalLog,
      {
        at: new Date().toISOString().slice(0, 16).replace('T', ' '),
        actor: 'AC Demo',
        action: 'Rejected',
        comment,
        stage: 'Academic Coordinator',
      },
    ],
  }
  return { ok: true }
}

/**
 * Update Required / 含驳回行：整单已驳回，写回各行决策
 * @deprecated 旧行为曾保持 Pending 且不写 lineDecision；增量 aa 改为 status=Rejected 并保留通过/不通过/驳回行
 * @param {string} id
 * @param {string} [comment]
 * @param {{ lineComments?: object, lineDecisions?: object }} [options]
 */
export function requestAddDropUpdate(id, comment = '', options = {}) {
  const index = addDropApprovalQueue.value.findIndex((item) => item.id === id)
  if (index === -1) return { ok: false }
  const app = addDropApprovalQueue.value[index]
  const lineComments = options.lineComments || null
  const lineDecisions = options.lineDecisions || null
  const items = (app.items || []).map((item, idx) => {
    const bareKey = addDropLineKey(item)
    const approvalKey = addDropApprovalLineKey(item, idx)
    const fromMap =
      lineDecisions?.[idx] ??
      lineDecisions?.[approvalKey] ??
      lineDecisions?.[bareKey] ??
      lineDecisions?.[item.courseCode]
    const raw = String(fromMap || item.lineDecision || 'update_required')
    // 允许通过 / 不通过 / 驳回 / 已取消；未知值按驳回
    const decision =
      raw === 'approved' ||
      raw === 'rejected' ||
      raw === 'update_required' ||
      raw === 'cancelled'
        ? raw
        : 'update_required'
    return {
      ...item,
      lineDecision: decision,
      lineComment: resolveLineCommentFromOptions(lineComments, item, idx),
    }
  })
  // 无驳回行时不应走本函数；兜底仍标 Rejected 展示层会按行再判
  const hasUpdate = items.some((i) => i.lineDecision === 'update_required')
  const status = hasUpdate ? 'Rejected' : summarizeLineDecisions(items)
  const draft = { ...app, items, status }
  const termCreditStrip = buildApprovalDecisionTermCreditStrip(draft, {})
  const feePatch = buildPostDecisionFeePatch(draft, [])
  addDropApprovalQueue.value[index] = {
    ...app,
    items,
    status,
    termCreditStrip,
    ...feePatch,
    billStatus: '',
    billAmount: 0,
    paymentDueAt: '',
    approvalLog: [
      ...app.approvalLog,
      {
        at: new Date().toISOString().slice(0, 16).replace('T', ' '),
        actor: 'AC Demo',
        action: 'Update Required',
        comment,
        stage: 'Academic Coordinator',
      },
    ],
  }
  return { ok: true }
}

/**
 * 统一决策入口（单条/批量）
 * @param {'Approved'|'Rejected'|'Update Required'} action
 * @param {string} [comment]
 * @param {{ generateBill?: boolean, lineDecisions?: object, lineComments?: object }} [options]
 */
export function decideAddDropApplication(id, action, comment = '', options = {}) {
  const generateBill = options.generateBill !== false
  if (action === 'Approved') {
    return approveAddDropApplication(id, comment, generateBill, {
      lineDecisions: options.lineDecisions,
      lineComments: options.lineComments,
    })
  }
  if (action === 'Rejected') {
    return rejectAddDropApplication(id, comment, { lineComments: options.lineComments })
  }
  if (action === 'Update Required') {
    return requestAddDropUpdate(id, comment, {
      lineComments: options.lineComments,
      lineDecisions: options.lineDecisions,
    })
  }
  return { ok: false, errorKey: 'courseRegistration.approval.invalidAction' }
}

/** 行级决策写入（审批详情内点选） */
export function setAddDropLineDecision(id, itemKeyOrIndex, decision) {
  const index = addDropApprovalQueue.value.findIndex((item) => item.id === id)
  if (index === -1) return { ok: false }
  const app = addDropApprovalQueue.value[index]
  const items = (app.items || []).map((item, idx) => {
    const bareKey = addDropLineKey(item)
    const approvalKey = addDropApprovalLineKey(item, idx)
    const match =
      itemKeyOrIndex === idx ||
      itemKeyOrIndex === approvalKey ||
      itemKeyOrIndex === bareKey ||
      itemKeyOrIndex === item.courseCode
    if (!match) return item
    return { ...item, lineDecision: decision }
  })
  addDropApprovalQueue.value[index] = { ...app, items }
  return { ok: true, items }
}

/**
 * 审批取消存草稿：写回各行 lineDecision / lineComment，状态仍待审
 * 再次打开审批弹窗时由 initLineDecisions 回显
 * @param {string} id 申请 id
 * @param {{ lineDecisions?: Record<string, string>, lineComments?: Record<string, string> }} [options]
 */
export function saveAddDropApprovalDraft(id, options = {}) {
  const index = addDropApprovalQueue.value.findIndex((item) => item.id === id)
  if (index === -1) return { ok: false, errorKey: 'common.notFound' }
  const app = addDropApprovalQueue.value[index]
  const status = String(app.status || '')
  // 仅待审/审批中可存草稿
  if (status !== 'Pending' && status !== 'In Review') {
    return { ok: false, errorKey: 'courseRegistration.approval.invalidAction' }
  }
  const lineDecisions = options.lineDecisions || null
  const lineComments = options.lineComments || null
  const items = (app.items || []).map((item, idx) => {
    const bareKey = addDropLineKey(item)
    const approvalKey = addDropApprovalLineKey(item, idx)
    const decision =
      (lineDecisions &&
        (lineDecisions[approvalKey] ??
          lineDecisions[bareKey] ??
          lineDecisions[idx] ??
          lineDecisions[item.courseCode])) ||
      item.lineDecision ||
      'pending'
    const comment = resolveLineCommentFromOptions(lineComments, item, idx)
    return {
      ...item,
      // 增量 bq：草稿亦保留 cancelled
      lineDecision:
        decision === 'approved' ||
        decision === 'rejected' ||
        decision === 'update_required' ||
        decision === 'cancelled'
          ? decision
          : item.lineDecision || 'pending',
      lineComment: comment,
    }
  })
  addDropApprovalQueue.value[index] = {
    ...app,
    items,
    approvalDraftSavedAt: new Date().toISOString(),
  }
  return { ok: true, application: addDropApprovalQueue.value[index] }
}

/** 本期申请类型（筛选/展示用主类型三选一；关联归入加课/重修） */
export const addDropTypeOptions = [...ADD_DROP_PRIMARY_TYPES]
export const ALL_ADD_DROP_ACTIONS = [...ADD_DROP_TYPE_TABS]

let studentAdrSeq = 9005

/**
 * 白名单有效权限 → 允许的申请类型（含三是否合并提交的组合类型）
 * @param {object|null|undefined} entry
 * @param {Date} [now]
 * @returns {string[]}
 */
function actionsFromSupplementEntry(entry, now = new Date()) {
  if (!entry) return []
  // 窗外/新生：须补注册门有效；动作看各权限是否有效
  const doorOk = entryHasActivePermission(entry, 'supplement', now)
  if (!doorOk) return []
  const actions = []
  const canAdd = entryHasActivePermission(entry, 'canAdd', now)
  const canDrop = entryHasActivePermission(entry, 'canDrop', now)
  const canRetake = entryHasActivePermission(entry, 'canRetake', now)
  if (canAdd) actions.push('Add')
  if (canDrop) actions.push('Drop')
  if (canRetake) actions.push('Retake')
  if (canAdd && canDrop) actions.push('AddDrop')
  if (canRetake && canDrop) actions.push('RetakeDrop')
  // 三是否合并提交：加课+重修 / 加课+退课+重修 为合法组合，不另开权限键
  if (canAdd && canRetake) actions.push('AddRetake')
  if (canAdd && canDrop && canRetake) actions.push('AddDropRetake')
  return actions
}

/**
 * 加退课访问闸门（含新生默认禁止、补注册权限与邀请时效）
 */
export function getAddDropAccess(studentId, batch = getActiveBatch(), now = new Date()) {
  const freshman = Boolean(studentId && isFreshmanStudent(studentId))
  const inWindow = isWithinAddDropApplicationWindow(batch, now)
  const entry = studentId ? getSupplementEntry(studentId) : null

  if (freshman) {
    if (!entry) {
      return {
        ok: false,
        freshmanBlocked: true,
        allowedActions: [],
        errorKey: 'courseRegistration.student.freshmanAddDropBlocked',
      }
    }
    const door = getSupplementDoorStatus(studentId, now)
    if (!door.ok) {
      return {
        ok: false,
        via: 'whitelist',
        allowedActions: [],
        errorKey: door.errorKey,
        invite: door,
        entry,
      }
    }
    const allowedActions = actionsFromSupplementEntry(entry, now)
    return {
      ok: allowedActions.length > 0,
      via: 'whitelist',
      allowedActions,
      entry,
      invite: door,
      errorKey: allowedActions.length ? undefined : 'courseRegistration.student.freshmanAddDropBlocked',
    }
  }

  if (inWindow) {
    return { ok: true, via: 'window', allowedActions: [...ALL_ADD_DROP_ACTIONS] }
  }

  if (entry) {
    const door = getSupplementDoorStatus(studentId, now)
    if (!door.ok) {
      return {
        ok: false,
        via: 'whitelist',
        allowedActions: [],
        errorKey: door.errorKey,
        invite: door,
        entry,
      }
    }
    const allowedActions = actionsFromSupplementEntry(entry, now)
    return {
      ok: allowedActions.length > 0,
      via: 'whitelist',
      allowedActions,
      entry,
      invite: door,
      errorKey: allowedActions.length
        ? undefined
        : 'courseRegistration.student.addDropWindowClosedShort',
    }
  }

  return {
    ok: false,
    allowedActions: [],
    errorKey: 'courseRegistration.student.addDropWindowClosedShort',
  }
}

/** 是否允许学生发起申请；可选校验具体 action 类型 */
export function canStudentSubmitAddDrop(studentId, batch = getActiveBatch(), action = null) {
  const access = getAddDropAccess(studentId, batch)
  if (!access.ok) return access
  if (action && (isShieldedAddDropType(action) || !access.allowedActions.includes(action))) {
    return {
      ok: false,
      errorKey: 'courseRegistration.student.addDropActionNotAllowed',
      allowedActions: access.allowedActions,
      via: access.via,
    }
  }
  return access
}

function holdSeatsForAddDropItems(items = []) {
  const holds = []
  for (const item of items) {
    if (item.action !== 'Add' && item.action !== 'Retake') continue
    const result = holdAddDropSectionSeat({
      courseId: item.courseId,
      courseCode: item.courseCode,
      sectionId: item.sectionId,
      sectionCode: item.section || item.sectionCode,
    })
    if (!result.ok) {
      for (const hold of holds) releaseAddDropSectionSeat(hold)
      return result
    }
    holds.push(result.hold)
  }
  return { ok: true, holds }
}

function releaseSeatsForApplication(app) {
  const holds = app?.seatHolds || []
  for (const hold of holds) releaseAddDropSectionSeat(hold)
}

/**
 * 从 items 推断申请类型（加/退/重修组合）
 * @param {object[]} items
 * @param {string} [explicitType]
 */
function inferAddDropTypeFromItems(items = [], explicitType = '') {
  if (explicitType) return explicitType
  const hasAddItem = items.some((i) => i.action === 'Add')
  const hasDropItem = items.some((i) => i.action === 'Drop')
  const hasRetakeItem = items.some((i) => i.action === 'Retake')
  if (hasAddItem && hasRetakeItem && hasDropItem) return 'AddDropRetake'
  if (hasAddItem && hasRetakeItem) return 'AddRetake'
  if (hasAddItem && hasDropItem) return 'AddDrop'
  if (hasRetakeItem && hasDropItem) return 'RetakeDrop'
  if (hasAddItem) return 'Add'
  if (hasRetakeItem) return 'Retake'
  if (hasDropItem) return 'Drop'
  return items[0]?.action || ''
}

/**
 * 移除草稿行（提交转正或覆盖前）
 * @param {string} draftId
 */
function removeAddDropDraftById(draftId) {
  const id = String(draftId || '').trim()
  if (!id) return
  const index = addDropApprovalQueue.value.findIndex((item) => item.id === id)
  if (index === -1) return
  const app = addDropApprovalQueue.value[index]
  if (String(app?.status || '') !== 'Draft') return
  addDropApprovalQueue.value.splice(index, 1)
}

/**
 * 学生取消申请窗：存入草稿（不占座、不进审批、不挡二次申请）
 * @param {object} studentFields
 * @param {object[]} items
 * @param {object} [options]
 */
export function saveStudentAddDropDraft(studentFields, items = [], options = {}) {
  const inferredType = inferAddDropTypeFromItems(items, options.type)
  const normalizedItems = (items || []).map((item) => ({
    ...item,
    lineDecision: item.lineDecision || 'pending',
  }))
  const draftId = String(options.draftId || '').trim()
  const existingIndex = draftId
    ? addDropApprovalQueue.value.findIndex((item) => item.id === draftId)
    : -1
  const existing =
    existingIndex >= 0 && String(addDropApprovalQueue.value[existingIndex]?.status || '') === 'Draft'
      ? addDropApprovalQueue.value[existingIndex]
      : null

  const id = existing?.id || (() => {
    studentAdrSeq += 1
    return `adr-stu-${studentAdrSeq}`
  })()
  const applicationNo =
    existing?.applicationNo ||
    `ADR${new Date().getFullYear()}${String(studentAdrSeq).slice(-4)}`

  const app = {
    id,
    applicationNo,
    studentId: studentFields.studentId,
    studentName: studentFields.studentName,
    programme: studentFields.programme || studentFields.programmeCode || '',
    programmeName: studentFields.programmeName || studentFields.programme || '',
    intake: studentFields.intake,
    type: inferredType || existing?.type || '',
    status: 'Draft',
    submittedAt: existing?.submittedAt || nowDateTimeWithSeconds(),
    updatedAt: nowDateTimeWithSeconds(),
    academicSession: options.academicSession || existing?.academicSession || '',
    currentCredits: options.currentCredits ?? existing?.currentCredits ?? 0,
    creditMax: options.creditMax ?? existing?.creditMax ?? resolveTermCreditMax(options.academicSession),
    creditMaxBypass: Boolean(options.creditMaxBypass),
    termCreditOver: Boolean(options.termCreditOver),
    billStatus: 'none',
    billAmount: options.billAmount ?? options.feeEstimate?.total ?? 0,
    items: normalizedItems,
    schedule: options.schedule || existing?.schedule || [],
    reason: options.reason || '',
    feeWaiver: options.feeWaiver ?? null,
    attachments: options.attachments || [],
    teachingWeek: options.teachingWeek,
    contactPhone: options.contactPhone || '',
    primaryType: options.primaryType || '',
    needDrop: options.needDrop === 'yes' || options.needDrop === 'no' ? options.needDrop : '',
    needAdd: options.needAdd === 'yes' || options.needAdd === 'no' ? options.needAdd : '',
    needRetake:
      options.needRetake === 'yes' || options.needRetake === 'no' ? options.needRetake : '',
    addType: options.addType || '',
    addNotes: options.addNotes || '',
    retakeNotes: options.retakeNotes || '',
    dropReason: options.dropReason || options.reason || '',
    previouslyTakenCourse: options.previouslyTakenCourse || '',
    gradeEarned: options.gradeEarned || '',
    academicSessionTaken: options.academicSessionTaken || '',
    previousCourseGradesText: options.previousCourseGradesText || '',
    retakeType: options.retakeType || '',
    declarationAgreed: Boolean(options.declarationAgreed),
    courseSnapshots: options.courseSnapshots || null,
    feeEstimate: options.feeEstimate || null,
    billableCredits: options.billableCredits ?? options.feeEstimate?.billableCredits ?? 0,
    termCreditExcess: Math.max(0, Number(options.termCreditExcess) || 0),
    excessCredits: options.excessCredits ?? 0,
    termCreditStrip: options.termCreditStrip || null,
    termCreditStripBaseline: options.termCreditStripBaseline || null,
    applicationCredits:
      options.applicationCredits || sumApplicationActionCredits(normalizedItems),
    seatHolds: [],
    sstAmount: options.sstAmount ?? options.feeEstimate?.sstAmount ?? 0,
    approvalLog: existing?.approvalLog || [],
    formSnapshot: options.formSnapshot || null,
  }
  const enriched = enrichAddDropApplicationSchedule(app, studentAdrSeq)
  if (existingIndex >= 0) {
    addDropApprovalQueue.value[existingIndex] = enriched
  } else {
    addDropApprovalQueue.value.unshift(enriched)
  }
  return { ok: true, application: enriched }
}

export function submitStudentAddDropApplication(studentFields, items, options = {}) {
  if (!items?.length) return { ok: false, errorKey: 'courseRegistration.student.addDropEmpty' }

  const inferredType = inferAddDropTypeFromItems(items, options.type)

  const gate = canStudentSubmitAddDrop(studentFields.studentId, getActiveBatch(), inferredType)
  if (!gate.ok) return gate

  const seatResult = holdSeatsForAddDropItems(items)
  if (!seatResult.ok) return seatResult

  // 草稿转正：先移除草稿再写入待审批
  removeAddDropDraftById(options.draftId)

  const normalizedItems = items.map((item) => ({
    ...item,
    lineDecision: item.lineDecision || 'pending',
  }))

  studentAdrSeq += 1
  const dropChannel = options.dropChannel || null
  const autoApproveSelfDrop =
    dropChannel === 'self' &&
    normalizedItems.every((item) => item.action === 'Drop') &&
    Boolean(options.selfServiceNoApproval)

  const app = {
    id: `adr-stu-${studentAdrSeq}`,
    applicationNo: `ADR${new Date().getFullYear()}${String(studentAdrSeq).slice(-4)}`,
    studentId: studentFields.studentId,
    studentName: studentFields.studentName,
    programme: studentFields.programme || studentFields.programmeCode || '',
    programmeName: studentFields.programmeName || studentFields.programme || '',
    intake: studentFields.intake,
    type: inferredType,
    status: autoApproveSelfDrop ? 'Approved' : options.status || 'Pending',
    submittedAt: nowDateTimeWithSeconds(),
    academicSession: options.academicSession || '',
    currentCredits: options.currentCredits ?? 0,
    creditMax: options.creditMax ?? resolveTermCreditMax(options.academicSession),
    creditMaxBypass: Boolean(options.creditMaxBypass),
    termCreditOver: Boolean(options.termCreditOver),
    billStatus: 'none',
    billAmount: options.billAmount ?? options.feeEstimate?.total ?? 0,
    items: autoApproveSelfDrop
      ? normalizedItems.map((i) => ({ ...i, lineDecision: 'approved' }))
      : normalizedItems,
    schedule: options.schedule || [],
    dropChannel,
    reason: options.reason || '',
    feeWaiver: options.feeWaiver ?? null,
    attachments: options.attachments || [],
    teachingWeek: options.teachingWeek,
    contactPhone: options.contactPhone || '',
    primaryType: options.primaryType || '',
    needDrop: options.needDrop === 'yes' || options.needDrop === 'no' ? options.needDrop : '',
    needAdd: options.needAdd === 'yes' || options.needAdd === 'no' ? options.needAdd : '',
    needRetake:
      options.needRetake === 'yes' || options.needRetake === 'no' ? options.needRetake : '',
    addType: options.addType || '',
    addNotes: options.addNotes || '',
    retakeNotes: options.retakeNotes || '',
    dropReason: options.dropReason || options.reason || '',
    previouslyTakenCourse: options.previouslyTakenCourse || '',
    gradeEarned: options.gradeEarned || '',
    academicSessionTaken: options.academicSessionTaken || '',
    previousCourseGradesText: options.previousCourseGradesText || '',
    retakeType: options.retakeType || '',
    declarationAgreed: Boolean(options.declarationAgreed),
    courseSnapshots: options.courseSnapshots || null,
    sectionId: options.sectionId || '',
    sectionCode: options.sectionCode || '',
    classTime: options.classTime || '',
    venue: options.venue || '',
    lecturers: options.lecturers || '',
    weekRange: options.weekRange || '',
    dropSectionCode: options.dropSectionCode || '',
    dropClassTime: options.dropClassTime || '',
    dropVenue: options.dropVenue || '',
    dropLecturers: options.dropLecturers || '',
    dropWeekRange: options.dropWeekRange || '',
    addSectionCode: options.addSectionCode || '',
    addClassTime: options.addClassTime || '',
    addVenue: options.addVenue || '',
    addLecturers: options.addLecturers || '',
    addWeekRange: options.addWeekRange || '',
    transcriptId: options.transcriptId || '',
    eligibilitySource: options.eligibilitySource || '',
    feeEstimate: options.feeEstimate || null,
    billableCredits: options.billableCredits ?? options.feeEstimate?.billableCredits ?? 0,
    termCreditExcess: Math.max(0, Number(options.termCreditExcess) || 0),
    excessCredits:
      options.excessCredits ??
      Math.max(
        Number(options.termCreditExcess) || 0,
        Number(options.billableCredits ?? options.feeEstimate?.billableCredits) || 0,
      ),
    termCreditStrip: options.termCreditStrip || null,
    termCreditStripBaseline: options.termCreditStripBaseline || null,
    applicationCredits:
      options.applicationCredits || sumApplicationActionCredits(normalizedItems),
    seatHolds: seatResult.holds || [],
    paymentDueAt: '',
    /** @deprecated 增量 af 起改用 paymentGraceHours */
    paymentGraceDays: null,
    paymentGraceHours: getPaymentGraceHours(),
    paymentRemindCount: 0,
    sstAmount: options.sstAmount ?? options.feeEstimate?.sstAmount ?? 0,
    approvalLog: autoApproveSelfDrop
      ? [
          {
            at: new Date().toISOString().slice(0, 16).replace('T', ' '),
            actor: 'Self-service',
            action: 'Approved',
            comment: 'Self-service drop within deadline (no multi-level approval)',
          },
        ]
      : [],
  }
  const enriched = enrichAddDropApplicationSchedule(app, studentAdrSeq)
  addDropApprovalQueue.value.unshift(enriched)

  if (autoApproveSelfDrop) {
    for (const item of items) {
      if (item.action === 'Drop' && item.courseCode) {
        dropConfirmedCourseByCode(item.courseCode)
      }
    }
  }

  return { ok: true, application: enriched, autoApproved: autoApproveSelfDrop, via: gate.via }
}

/** 是否已有实质审批动作（自助通过也算已开始，不可再取消） */
export function hasAddDropApprovalStarted(app) {
  return (app?.approvalLog || []).some((log) =>
    ['Approved', 'Rejected', 'Update Required', 'PartiallyApproved'].includes(log.action),
  )
}

/** 审批开始前学生可取消（待审批且尚无实质审批记录） */
export function canCancelAddDropApplication(app) {
  if (!app) return false
  if (app.status !== 'Pending') return false
  return !hasAddDropApprovalStarted(app)
}

export function cancelStudentAddDropApplication(id, actor = 'Student') {
  const index = addDropApprovalQueue.value.findIndex((item) => item.id === id)
  if (index === -1) return { ok: false }
  const app = addDropApprovalQueue.value[index]
  if (!canCancelAddDropApplication(app)) {
    return { ok: false, errorKey: 'courseRegistration.student.cancelNotAllowed' }
  }
  releaseSeatsForApplication(app)
  const at = new Date().toISOString().slice(0, 16).replace('T', ' ')
  addDropApprovalQueue.value[index] = {
    ...app,
    status: 'Cancelled',
    seatHolds: [],
    approvalLog: [
      ...(app.approvalLog || []),
      {
        at,
        actor,
        action: 'Cancelled',
        comment: 'Cancelled by student before review',
      },
    ],
  }
  return { ok: true, application: addDropApprovalQueue.value[index] }
}

/**
 * 历史可终止：已通过/部分通过且待付款，或已驳回
 * 增量 bo：文案「终止申请」；驳回亦可关单
 * @param {object} app
 */
export function canAbortApprovedAddDropBill(app) {
  if (!app) return false
  if (app.status === 'Rejected') return true
  if (app.status !== 'Approved' && app.status !== 'PartiallyApproved') return false
  return normalizeBillStatus(app.billStatus) === 'pending'
}

/**
 * 终止申请（已通过待付取消账单；已驳回关闭重提）
 * @param {string} id
 * @param {string} [actor]
 */
export function abortApprovedAddDropApplication(id, actor = 'AC Demo') {
  const index = addDropApprovalQueue.value.findIndex((item) => item.id === id)
  if (index === -1) return { ok: false }
  const app = ensureApplicationItems(addDropApprovalQueue.value[index])
  if (!canAbortApprovedAddDropBill(app)) {
    return { ok: false, errorKey: 'courseRegistration.approval.abortNotAllowed' }
  }
  const at = nowDateTimeWithSeconds()
  const wasRejected = app.status === 'Rejected'
  const next = {
    ...app,
    status: 'Cancelled',
    billStatus: wasRejected
      ? app.billStatus || 'none'
      : 'cancelled',
    paymentDueAt: wasRejected ? app.paymentDueAt || '' : '',
    approvalLog: [
      ...(app.approvalLog || []),
      {
        at,
        actor,
        action: 'Aborted',
        comment: wasRejected
          ? 'Rejected application terminated by approver'
          : 'Application and pending bill aborted by approver',
        stage: 'Academic Coordinator',
      },
    ],
  }
  addDropApprovalQueue.value[index] = next
  if (!wasRejected) {
    try {
      cancelFeeRosterRowsForApplication(next)
    } catch {
      /* demo */
    }
  }
  return { ok: true, application: next, abortedRejected: wasRejected }
}

/**
 * 学生已驳回申请：以全部最新 items 整单重新提交为待审批
 * @param {string} id 原申请 id
 * @param {object[]} items 全部最新数据行（含已通过与已换课）
 * @param {object} [options]
 */
export function resubmitStudentAddDropApplication(id, items = [], options = {}) {
  const index = addDropApprovalQueue.value.findIndex((item) => item.id === id)
  if (index === -1) return { ok: false, errorKey: 'courseRegistration.student.addDropEmpty' }
  const app = addDropApprovalQueue.value[index]
  // 增量 aa：仅存在驳回行（update_required）的申请可重提；仅通过/不通过属已结束不可重提
  const hasUpdateRequired = (app.items || []).some(
    (item) => String(item?.lineDecision || '').trim() === 'update_required',
  )
  if (!hasUpdateRequired) {
    return { ok: false, errorKey: 'courseRegistration.student.resubmitNotAllowed' }
  }
  const allItems = Array.isArray(items) ? items : []
  // 增量 ce：cancelled 永久写回；占座仅非已取消行（旧 bf「剔除 cancelled」已废弃）
  const seatItems = allItems.filter(
    (item) => String(item?.lineDecision || '').trim() !== 'cancelled',
  )
  if (!seatItems.length) return { ok: false, errorKey: 'courseRegistration.student.addDropEmpty' }

  const seatResult = holdSeatsForAddDropItems(seatItems)
  if (!seatResult.ok) return seatResult

  // 增量 at/av/br/ce：通过/不通过/已取消原样；未改驳回保留 update_required；已换课→pending；意见保留
  const normalizedItems = allItems.map((item) => {
    const decision = String(item?.lineDecision || '').trim()
    const comment = String(item?.lineComment || '').trim()
    if (
      decision === 'approved' ||
      decision === 'rejected' ||
      decision === 'update_required' ||
      decision === 'cancelled'
    ) {
      return {
        ...item,
        lineDecision: decision,
        lineComment: comment,
        // 换课标记仅学生重提窗使用，提交后清掉
        resubmitLineModified: undefined,
      }
    }
    return {
      ...item,
      lineDecision: 'pending',
      lineComment: comment,
      resubmitLineModified: undefined,
    }
  })
  const at = nowDateTimeWithSeconds()
  // 增量 bf：附件随重提写回（未传则保留原附件）
  const nextAttachments = Array.isArray(options.attachments)
    ? options.attachments
        .filter((f) => f?.name)
        .map((f) => ({ name: f.name, size: Number(f.size) || 0 }))
    : app.attachments
  const next = {
    ...app,
    ...options,
    type: inferAddDropTypeFromItems(normalizedItems, options.type || app.type),
    status: 'Pending',
    submittedAt: at,
    updatedAt: at,
    items: normalizedItems,
    attachments: nextAttachments,
    seatHolds: seatResult.holds || [],
    billStatus: 'none',
    billAmount: options.billAmount ?? options.feeEstimate?.total ?? app.billAmount ?? 0,
    feeEstimate: options.feeEstimate || app.feeEstimate || null,
    applicationCredits:
      options.applicationCredits || sumApplicationActionCredits(normalizedItems),
    approvalLog: [
      ...(app.approvalLog || []),
      {
        at,
        actor: 'Student',
        action: 'Resubmitted',
        comment: 'Student adjusted rejected lines and resubmitted',
      },
    ],
  }
  const enriched = enrichAddDropApplicationSchedule(next, studentAdrSeq)
  addDropApprovalQueue.value[index] = enriched
  return { ok: true, application: enriched }
}

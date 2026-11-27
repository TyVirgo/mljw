/**
 * 退课「是否需要退费」共用判定（增量 dl / dm）
 * 口径：仅本学期已缴成功的重修课退课才退费
 * 增量 dm：只读 paymentLines，禁止在渲染路径调用 ensureStudentCoursePaymentSeeded（会写回卡死）
 */
import { paymentLines } from './studentCoursePaymentStore.js'
import { formatAmountRmb } from './addDropFeeRates.js'
import { DEFAULT_MOCK_CURRENT_STUDENT_ID } from '../mockCurrentStudent.js'
import { getStudentProfileFields } from './studentRegistrationStore.js'

/** @type {object[]|null} 上次建表时的 paymentLines 引用 */
let cachedPaymentLinesRef = null
/** @type {string} 学号|学期 */
let cachedLookupKey = ''
/** @type {Map<string, number>|null} 课号 → 退费金额 */
let cachedAmountByCourseCode = null

/**
 * 行是否视为「已缴本学期重修」
 * @param {object} line 缴费行
 * @param {string} session 申请学期（空则不过滤学期）
 * @returns {boolean}
 */
function isPaidRetakePaymentLine(line, session) {
  if (!line || line.status !== 'paid') return false
  const lineSession = String(line.academicSession || '').trim()
  if (session && lineSession && lineSession !== session) return false
  const action = String(line.action || line.priorAction || '').trim()
  if (action === 'Retake') return true
  if (line.isRetake === true) return true
  if (line.paidRetakeCurrentTerm === true) return true
  return false
}

/**
 * 按学号构建「已缴重修课号 → 金额」Map（同 paymentLines 引用内复用）
 * @param {string} studentId 学号
 * @param {string} [academicSession] 学年学期
 * @returns {Map<string, number>}
 */
export function buildPaidRetakeRefundAmountMap(studentId, academicSession = '') {
  const sid = String(studentId || '').trim()
  const session = String(academicSession || '').trim()
  const lines = paymentLines.value
  const lookupKey = `${sid}|${session}`
  if (
    cachedPaymentLinesRef === lines &&
    cachedLookupKey === lookupKey &&
    cachedAmountByCourseCode
  ) {
    return cachedAmountByCourseCode
  }
  /** @type {Map<string, number>} */
  const map = new Map()
  if (!sid) {
    cachedPaymentLinesRef = lines
    cachedLookupKey = lookupKey
    cachedAmountByCourseCode = map
    return map
  }
  for (const line of lines || []) {
    if (String(line.studentId || '') !== sid) continue
    if (!isPaidRetakePaymentLine(line, session)) continue
    const code = String(line.courseCode || '').trim()
    if (!code || map.has(code)) continue
    const fee = Number(line.feeAmount != null ? line.feeAmount : line.amount)
    if (Number.isFinite(fee) && fee > 0) map.set(code, Math.round(fee))
  }
  cachedPaymentLinesRef = lines
  cachedLookupKey = lookupKey
  cachedAmountByCourseCode = map
  return map
}

/**
 * 是否为本学期已缴费的重修课（只读，不写 paymentLines）
 * @param {string} studentId 学号
 * @param {string} courseCode 课程代码
 * @param {string} [academicSession] 学年学期
 * @returns {boolean}
 */
export function isPaidCurrentTermRetakeCourse(studentId, courseCode, academicSession = '') {
  const code = String(courseCode || '').trim()
  const sid = String(studentId || '').trim()
  if (!sid || !code) return false
  return buildPaidRetakeRefundAmountMap(sid, academicSession).has(code)
}

/**
 * 解析已缴重修退费金额
 * @param {string} studentId 学号
 * @param {string} courseCode 课程代码
 * @param {string} [academicSession] 学年学期
 * @returns {number} 退费金额；不符合则 0
 */
export function resolvePaidRetakeRefundAmount(studentId, courseCode, academicSession = '') {
  const code = String(courseCode || '').trim()
  const sid = String(studentId || '').trim()
  if (!sid || !code) return 0
  return buildPaidRetakeRefundAmountMap(sid, academicSession).get(code) || 0
}

/**
 * 退课行「是否需要退费」展示文案
 * @param {{ studentId?: string, courseCode?: string, academicSession?: string }} opts
 * @param {(key: string) => string} [translate] i18n t；缺省时无退费用「否」
 * @returns {string} 金额如 550 RMB，或「否」
 */
export function resolveDropRefundNeedText(opts = {}, translate) {
  const studentId =
    String(opts.studentId || '').trim() ||
    getStudentProfileFields().studentId ||
    DEFAULT_MOCK_CURRENT_STUDENT_ID
  const courseCode = String(opts.courseCode || '').trim()
  const academicSession = String(opts.academicSession || '').trim()
  const amount = resolvePaidRetakeRefundAmount(studentId, courseCode, academicSession)
  if (amount > 0) return formatAmountRmb(amount)
  if (typeof translate === 'function') {
    return translate('courseRegistration.student.dropRefundNeedNo')
  }
  return '否'
}

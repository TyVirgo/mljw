/**
 * 白名单先修豁免：同修约束 / 延后补修（增量 br/ds）
 * - concurrent：豁免清单内进阶课本学期须覆盖尚未通过的先修（在读−拟退+拟加）
 * - deferred：不额外约束（仅放行先修未通过）
 * 仅加课申请路径；在线选课不走本模块
 */
import { getCourseByCode } from './selectableCourses.js'
import { listMyResultCoursesByType } from './studentMyResultCourses.js'
import { getStudentPassedCourseCodes } from './studentEligibility.js'
import {
  hasWhitelistPrerequisiteBypass,
  getWhitelistPrereqWaiverMode,
  PREREQ_WAIVER_MODE_CONCURRENT,
} from './supplementListQueue.js'

/**
 * 课号规范化
 * @param {object|string|null|undefined} item
 * @returns {string}
 */
function courseCodeOf(item) {
  if (typeof item === 'string') return String(item).trim().toUpperCase()
  return String(item?.courseCode || item?.code || '')
    .trim()
    .toUpperCase()
}

/**
 * 本学期在读课号集合（扣拟退 + 加拟加）
 * @param {string} studentId
 * @param {object[]} [dropLines]
 * @param {object[]} [addLines]
 * @returns {Set<string>}
 */
function buildProjectedTermCourseCodes(studentId, dropLines = [], addLines = []) {
  const dropCodes = new Set((dropLines || []).map((line) => courseCodeOf(line)).filter(Boolean))
  const codes = new Set()
  for (const course of listMyResultCoursesByType('all', studentId) || []) {
    const code = courseCodeOf(course)
    if (code && !dropCodes.has(code)) codes.add(code)
  }
  for (const line of addLines || []) {
    const code = courseCodeOf(line)
    if (code) codes.add(code)
  }
  return codes
}

/**
 * 进阶课尚未通过、须同修的先修课号
 * @param {string} advancedCode
 * @param {Set<string>} passedCodes
 * @returns {string[]}
 */
function listUnmetPrerequisites(advancedCode, passedCodes) {
  const catalog = getCourseByCode(advancedCode)
  const required = Array.isArray(catalog?.prerequisites) ? catalog.prerequisites : []
  return required
    .map((c) => courseCodeOf(c))
    .filter((c) => c && !passedCodes.has(c))
}

/**
 * 校验加课（及同单退课投影）相对先修豁免同修约束
 * @param {object} opts
 * @param {string} opts.studentId
 * @param {object[]} [opts.addLines] 拟加行
 * @param {object[]} [opts.dropLines] 同单拟退行
 * @returns {{ ok: boolean, errorKey?: string, errorParams?: object }}
 */
export function validatePrereqWaiverRulesForAddDrop(opts = {}) {
  const studentId = opts.studentId || ''
  const addLines = Array.isArray(opts.addLines) ? opts.addLines : []
  const dropLines = Array.isArray(opts.dropLines) ? opts.dropLines : []
  if (!studentId) return { ok: true }
  if (!hasWhitelistPrerequisiteBypass(studentId)) return { ok: true }
  if (getWhitelistPrereqWaiverMode(studentId) !== PREREQ_WAIVER_MODE_CONCURRENT) {
    return { ok: true }
  }

  const passedRaw = getStudentPassedCourseCodes(studentId)
  const passedCodes = new Set(
    [...(passedRaw || [])].map((c) => String(c).trim().toUpperCase()).filter(Boolean),
  )
  const termCodes = buildProjectedTermCourseCodes(studentId, dropLines, addLines)

  // 投影后仍持有的、且在豁免清单内的进阶课
  const advancedInTerm = [...termCodes].filter((code) =>
    hasWhitelistPrerequisiteBypass(studentId, code),
  )
  if (!advancedInTerm.length) return { ok: true }

  for (const advancedCode of advancedInTerm) {
    const unmet = listUnmetPrerequisites(advancedCode, passedCodes)
    const missing = unmet.filter((prereq) => !termCodes.has(prereq))
    if (missing.length) {
      return {
        ok: false,
        errorKey: 'courseRegistration.student.prereqWaiverConcurrentRequired',
        errorParams: {
          course: advancedCode,
          prereqs: missing.join(', '),
        },
      }
    }
  }

  return { ok: true }
}

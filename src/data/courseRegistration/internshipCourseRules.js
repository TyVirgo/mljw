/**
 * 实习课与加退课/重修互斥规则（增量 dr）
 * - 持有实习：默认禁加/重修其他非实习课；白名单 allowInternshipConcurrentCourses 清单例外
 * - 加/重修实习：本学期仍有其他非实习课（含无排课）须先退掉
 * 仅加退课/重修申请路径使用；在线选课不走本模块
 */
import { listMyResultCoursesByType } from './studentMyResultCourses.js'
import {
  hasWhitelistAllowInternshipConcurrent,
  getWhitelistInternshipConcurrentSections,
} from './supplementListQueue.js'

/**
 * 是否为实习课（显式标记或 INT 课号前缀 demo）
 * @param {object|null|undefined} item 课程行 / 选课行
 * @returns {boolean}
 */
export function isInternshipCourse(item) {
  if (!item) return false
  if (item.isInternship === true) return true
  const code = String(item.courseCode || item.code || '')
    .trim()
    .toUpperCase()
  if (!code) return false
  return code.startsWith('INT')
}

/**
 * 课号规范化
 * @param {object|null|undefined} item
 * @returns {string}
 */
function courseCodeOf(item) {
  return String(item?.courseCode || item?.code || '')
    .trim()
    .toUpperCase()
}

/**
 * 分组号规范化
 * @param {object|null|undefined} item
 * @returns {string}
 */
function sectionCodeOf(item) {
  return String(item?.sectionCode || item?.section?.code || '')
    .trim()
    .toUpperCase()
}

/**
 * 本学期在读课程列表（我的选课 all）
 * @param {string} studentId
 * @returns {object[]}
 */
export function listTermCoursesForInternshipRules(studentId) {
  return listMyResultCoursesByType('all', studentId) || []
}

/**
 * 本学期是否持有实习课（未计入同单退课）
 * @param {string} studentId
 * @param {object[]} [dropLines] 同单拟退行
 * @returns {boolean}
 */
export function studentHasActiveInternship(studentId, dropLines = []) {
  const dropCodes = new Set(
    (dropLines || []).map((line) => courseCodeOf(line)).filter(Boolean),
  )
  return listTermCoursesForInternshipRules(studentId).some((course) => {
    if (!isInternshipCourse(course)) return false
    const code = courseCodeOf(course)
    return code && !dropCodes.has(code)
  })
}

/**
 * 本学期非实习课（含无排课；排除同单拟退）
 * @param {string} studentId
 * @param {object[]} [dropLines]
 * @returns {object[]}
 */
export function listActiveNonInternshipCourses(studentId, dropLines = []) {
  const dropCodes = new Set(
    (dropLines || []).map((line) => courseCodeOf(line)).filter(Boolean),
  )
  return listTermCoursesForInternshipRules(studentId).filter((course) => {
    if (isInternshipCourse(course)) return false
    const code = courseCodeOf(course)
    if (!code) return false
    return !dropCodes.has(code)
  })
}

/**
 * 目标课是否在白名单实习并发允许清单（课号+分组；无分组时仅比对课号）
 * @param {string} studentId
 * @param {object} line
 * @returns {boolean}
 */
export function isCourseAllowedDuringInternship(studentId, line) {
  if (!hasWhitelistAllowInternshipConcurrent(studentId)) return false
  const sections = getWhitelistInternshipConcurrentSections(studentId)
  if (!sections.length) return false
  const code = courseCodeOf(line)
  const section = sectionCodeOf(line)
  return sections.some((ref) => {
    const refCode = String(ref.courseCode || '')
      .trim()
      .toUpperCase()
    if (refCode !== code) return false
    const refSec = String(ref.sectionCode || '')
      .trim()
      .toUpperCase()
    if (!refSec) return true
    if (!section) return true
    return refSec === section
  })
}

/**
 * 校验加课/重修行相对实习规则
 * @param {object} opts
 * @param {string} opts.studentId
 * @param {'Add'|'Retake'} opts.action
 * @param {object[]} opts.lines 拟加/重修行
 * @param {object[]} [opts.dropLines] 同单退课
 * @returns {{ ok: boolean, errorKey?: string, errorParams?: object }}
 */
export function validateInternshipRulesForAddOrRetake(opts = {}) {
  const studentId = opts.studentId || ''
  const action = opts.action === 'Retake' ? 'Retake' : 'Add'
  const lines = Array.isArray(opts.lines) ? opts.lines : []
  const dropLines = Array.isArray(opts.dropLines) ? opts.dropLines : []
  if (!studentId || !lines.length) return { ok: true }

  const hasInternship = studentHasActiveInternship(studentId, dropLines)
  const otherCourses = listActiveNonInternshipCourses(studentId, dropLines)

  for (const line of lines) {
    const addingInternship = isInternshipCourse(line)

    // 加/重修实习：须先无其他非实习课
    if (addingInternship) {
      if (otherCourses.length) {
        const codes = otherCourses.map((c) => courseCodeOf(c)).filter(Boolean)
        return {
          ok: false,
          errorKey: 'courseRegistration.student.internshipMustDropOthersFirst',
          errorParams: { courses: codes.join(', ') },
        }
      }
      continue
    }

    // 加/重修非实习：持有实习时须白名单命中
    if (hasInternship) {
      if (!isCourseAllowedDuringInternship(studentId, line)) {
        return {
          ok: false,
          errorKey:
            action === 'Retake'
              ? 'courseRegistration.student.internshipBlocksRetake'
              : 'courseRegistration.student.internshipBlocksAdd',
          errorParams: { course: courseCodeOf(line) || '—' },
        }
      }
    }
  }

  return { ok: true }
}

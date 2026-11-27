## 背景

学生白名单 相关需求曾拆成大量增量包。本设计只描述当前应然行为。

## 目标 / 非目标

**目标：**

- 白名单权限与展示
- 增量 bm：延期开门与窗口内例外权限语义分离；已选学生信息对齐选人表；主表生效列绑定延期

**非目标：**

- 不重做整页信息架构

## 决策

1. 以当前代码与最近已落地变更为真源
2. 文档全中文
3. 历史包名见 SOURCES.md
4. **增量 bm/bn — 延期 vs 窗口内权限：**
   - `supplement`（及其下 canAdd/canDrop/canRetake）= 学期申请窗口关闭后的延期开门；小时数 = 通知起算的延期申请时长；**新增默认不勾选**
   - 换组 / 先修豁免 / 超毕业选修付费 / 低于最低学分 / 未来必修·选修 = 窗口期内例外能力，不配延期小时
   - **bn 列序：** 左列=只读申请窗口时段 + 窗口内例外（紧行距）；右列=延期块（宽行距）
5. **已选学生：** 主行姓名 + 副行六字段（学号·性别·学院·专业·入学），与选人弹框同源
6. **主表生效剩余时间：** `row.supplement === true` 才走邀请门倒计时/已逾期；否则文案 `NA`
7. **增量 bn — 操作矩阵：**
   - 有延期：发送通知起算/刷新延期门；已逾期可「再次开放」
   - 无延期（NA）：可发送告知通知（`infoNotifyAttempt`，不起算 `deadlineAt`）；禁止「再次开放」
   - 筛选「生效状态」仍含「不适用」
8. **增量 bo — 超毕业选修付费：**
   - 新权限键 `allowGradExcessPaidElective`：`geCredits` / `meCredits` / `meCategoryKeys`（类别复用未来学期 ME 四类）
   - 表单替换原学期超分勾选项位；`bypassCreditMax` 标弃用（旧行仍可读，新 UI 不写）
   - 加课计费：`billable = min(白名单剩余付费额度, max(0, 课学分 - 毕业剩余))`；ME 须命中已选课程组类别
9. **增量 bp — 实习期间可修其他课：**
   - 权限键 `allowInternshipConcurrentCourses`，`sections` 为允许课号+分组（与未来学期必修选组同模式）
   - 勾选=开通例外清单；未勾选则加退侧对「持有实习」学生禁加/重修非实习课（规则在 student）
   - 表单左列新增勾选+选课；保存须至少一门分组
10. **增量 bq — 选课标签展示名：**
    - `formatWhitelistSectionTag(ref, t)`：课库反查课程名 + `formatCourseSectionName` 分组全程，空格拼接
    - 存盘仍 `normalizeWhitelistSectionRefs` → `{ courseCode, sectionCode }`
    - chip `title` 保留 `课号 · 分组号`；查不到课名时回退课号
11. **增量 br / bu — 先修豁免同修/延后：**
    - 权限 `bypassPrerequisite` 增字段 `prereqWaiverMode`：`concurrent` | `deferred`
    - 表单：勾选后单选「同修约束 / 延后补修」；新增默认 `concurrent`；读旧行缺省 `deferred`
    - 文案（bu）：同修=「本学期同时选择未通过的先修课和进阶课」；延后=「本学期先选进阶课，后续再选未通过的先修课」
    - 目标课仍为 `courseCodes`（豁免先修的进阶课）；同修所需先修不另配置，加退侧按课库推导

## 风险

- [文档漂移] → 以代码为准并回改本包
- [旧演示数据几乎全有 supplement] → 补至少一行无延期样例便于验收 NA

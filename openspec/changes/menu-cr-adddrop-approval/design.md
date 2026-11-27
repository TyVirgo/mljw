## 背景

整合历史增量，仅保留当前应然行为。

## 目标 / 非目标

**目标：**

审批工作台

**非目标：**

不推进已废弃半成品

## 决策

1. 以当前代码为真源
2. 全中文
3. 历史包见 SOURCES.md
4. 行决策初始化：无既有 `lineDecision` 时默认 `approved`（非 pending）
5. 学分条：沿用 `buildApprovalDecisionTermCreditStrip`；`rejected`/`update_required` 不计
6. 确认门控：GE/ME 学期是否超限按「已选 > 学期要求 + 因修未修」判定（与学生 `wouldExceedAddDropElectiveTermCap` / `sumGeMeTermStripExcess` 同源）；`summarizeApprovalStripCreditViolations(strip, catchUp)` 传入申请固定落下 tip。条上 `tone===is-over`（相对学期要求）仅着色，MUST NOT 单独阻断确认
7. 学分条 `position: sticky` 钉在审批弹框可滚区域顶部
8. 课程表勾选后加序号列；收窄 `min-width` + 折行，避免横滑
9. 行决策 / 行意见 map 与学分条投影共用 `addDropApprovalLineKey(item, idx)`（`{action}::{courseId}::{sectionId}`），避免退/加同课同组撞 key 且保证 strip 能读到弹框决策
10. 历史/终态详情操作列：有非空 `lineComment` 才出「意见详情」；否则展示「—」
11. 审批列表（待审/历史）学分区列序：`excessCredits`（加课毕业超出计费）→ `retakeCredits`（重修全额计费学分）；增量 cj 起主表不再展示 `fee`/`bill`/`paymentRemaining`（历史仍可有 `paymentRemindCount`）。
12. **学分流水线：** 详情/列表回显统一走 `buildApprovalDecisionTermCreditStrip`（基线 ⊕ 计入行）。待审无决策=全量计入；审批中随行决策变；审结后仅 `approved` 计入。`ensureApplicationDetailCredits` 不得再用「全量 items」覆盖审结投影。
13. **审批写回：** `approve`/`reject` 持久化决策后的 `termCreditStrip`；通过/部分通过时用 `approvedItems` 重建 `feeEstimate` 与 `billAmount`/`excessCredits`/`retakeCredits`。
14. **部分通过账单：** 缴费名单与课程缴费仅含通过且应付的加/重修；不通过/驳回课不进 `feeEstimate.items` 与账单。
15. **账单金额真源：** 审批后 `feeEstimate`（及 `billAmount`/`sstAmount`）为唯一真源。历史「账单明细」按本单 `feeEstimate.items`（amount>0）生成课行，不得把同学号其它待缴/demo 行并进该单。学生缴费 `mergeLiveUnpaidFromApproval` 对本单待缴行做 reconcile（增/改/删），使整单课目与合计与预估一致。
16. **禁止渲染路径写缴费：** `getApplicationBillDetail` / 历史列剩余时间 MUST NOT 调用 `ensureStudentCoursePaymentSeeded` 或 `mergeLiveUnpaidFromApproval`。merge 仅在审批成功、进入课程缴费、显式打开账单等命令式入口调用；课目签名未变则 MUST NOT 赋值 `paymentLines`。
17. **账单合计三口径：** 明细待缴/已缴合计与学生结算同源：课程合计、SST合计、应付合计；SST 与学生课程缴费 demo 计税口径一致（含 SST=0 也写出）。
18. **有应付则缴完才落课：** `approve` 生成待缴账单时不 `confirm`/`drop` 课表；缴费成功（`billStatus=paid`）后再落课。无应付则审批结束立即落课。`scheduleApplied` 防重复。
19. **历史操作列：** 操作入口单行横排、文案不换行。列表按钮文案缩短：`发送邮件提醒`→「发送邮件」、`重新生成订单`→「生成订单」（英 Send email / Generate order）；弹窗标题等长文案键不变。`.action-links` / 按钮保持 `nowrap`，冻结列随短文案收缩，主表多露列。
19b. **缴费延期（增量 bp，修订 19 短文案）：** 列表「生成订单」改为「缴费延期」（英 Extend payment）。`canRegeneratePaymentOrder`：`Approved` 或 `PartiallyApproved` + `billStatus=pending` + 剩余信息 `overdue`。弹窗标题/说明改为缴费时间延期口径（选新截止，对齐白名单再次开放）；确认仍走 `regenerateApplicationPaymentOrder` 写 `paymentDueAt`。未逾期 MUST NOT 展示该按钮。
20. **审批学分条冻结：** `modal-body` 改为上钉下滚（pin 学分条+蓝 tip，scroll 批量钮与课程表），禁止再用 body 内 sticky 导致操作钮透出。
21. **审批任课教师列：** 与详情一致加宽左移、少 ellipsis。
22. **审批取消存草稿：** 打开时对行决策/行意见做 baseline；取消仅当有改动才提示（文案对齐申请侧存草稿）；确认则 `saveAddDropApprovalDraft` 写回 items 的 `lineDecision`/`lineComment`（状态仍待审），再次打开 `initLineDecisions` 回显；不保存则丢弃本次改动关窗。
23. **落课与我的课表：** 无应付→审批结束即 `applyApprovedAddDropScheduleEffects`（仅通过行）；有应付→待缴不落课，缴费成功后再落课。落课须同步退必修池/确认池；「我的课表」仅在课表已生效（`scheduleApplied` / 已缴 / 无待缴）后反映通过的加/退/重修，样式为实线（不带申请预览虚线）。整页刷新 seed 恢复申请前默认课表。
24. **历史缴费剩余时间：** 单元格单行不换行。
25. **审批行决策实时学分 + 依赖门控（B）：** 点选通过/不通过/驳回时学分条 MUST 即时重算；若将退课改为不通过/驳回会导致仍通过的加课/重修超过「学期要求+因修未修」，则 MUST 禁止该次点选并提示老师（先处理加/重修行）。确认门控同口径拦终态超限。
26. **审批日志：** 加退详情时间线不展示行意见汇总 comment（如 `MATH101: aaa;…`）及蓝底；徽章按列表四态——已驳回用「已驳回」、已结束用「已结束」，不再用「已拒绝」。
27. **详情操作列胶囊：** 与学生详情同源，通过/不通过/驳回彩色胶囊。
28. **学分投影跟手（修复）：** 行 `type`/`sourceType`/学分 MUST 与课库合并后再投影（禁止「有脏 type 就跳过课库」导致退/加不计入学分）；`action` 大小写归一；提交行保留 `sourceType`。门控 B MUST 仅在相对上一决策**新引入或加重** GE/ME 超限时拦截，且拦截后 MUST 强制回滚 radio 与 map 一致，避免「点了不通过但条不动」。
29. **一行一列同步：** 学分分桶 MUST 与表头统一类别同源（`required`→必修，`GE*`→公共选修，`ME*`→专业选修）。点选一行 MUST 只影响该桶学期/毕业已选（及合计推导）；蓝 tip 仍固定。合理点选（含否必修退课、否加课/重修）MUST 直接变数无提示；仅「否退课导致仍通过的加/重修超学期要求+因修未修」为不合理并提示。
30. **门控 B 纯退课放行：** `validateApprovalLineDecisionsMap` 在「退课行由计入→不计入」且投影超限时，MUST 先判断拟议决策下是否仍存在计入学分条的加课/重修行；若无（纯退课单或加/重修均已否/驳），则 MUST 放行，学分矩阵按对应列回升。仅当仍有计入的加/重修时，才按「新引入/加重」超「学期+因修未修」拦截并回滚 radio。确认提交门控同口径拦终态。
31. **评价意见选填：** 行级评价意见入口保留；确认提交 MUST NOT 因不通过/驳回行意见为空而失败。有填写则照常写回 `lineComment` / 意见详情。
32. **确认门控因修未修（增量 an）：** 打开审批时学生已用因修未修顶满（如 GE 7/6 且落下 GE=1）属合理，MUST 可确定；仅老师否/驳等调整后学分未释放、终态仍超有效上限时才提示并置灰确定
33. **点选学分条跟手（增量 ap）：** 行决策 radio 用受控 `@click` 写 `lineDecisionsMap`（勿仅依赖易丢的原生 change）；成功应用后递增同步键；`liveTermCreditStrip` 显式依赖 map 各键值后 `buildApprovalDecisionTermCreditStrip`。退课否/驳→已选回升；加/重修否/驳→已选不加；通过→计入投影
34. **基线覆盖拟退（增量 aq）：** `buildApprovalDecisionTermCreditStrip` 在投影前对基线做 `ensureBaselineCoversDropItems`：必修/GE/ME（及毕业同源）已选 `max(原基线, Σ本单该桶全部退课学分)`，保证否/驳任一门退课时对应列已选必回升该课学分，不被触底吞掉
35. **否退超因修提示（增量 ar/as）：** 存在否/驳退课且任一桶已选 > 学期要求+因修未修时，footer 左下角提示影响加课/重修；行级 MUST NOT 禁选；条上可显示超限已选；蓝 tip 因修固定；要求分母仍为学期要求；提示出现时确认 MUST 置灰（as）
36. **操作/评价意见拆列（增量 ar/as）：** 审批弹窗、详情 body、重提弹窗：决策列仅 radio/胶囊；右侧独立「评价意见」列；保留两列并拉开间距；审批 radio 单行不折
37. **再审锁定（增量 ay，修订 av）：** `initLineDecisions` 时若行已有 `approved`/`rejected`，记入锁定集：radio/勾选批量/评价意见入口均禁用并置灰；`pending` 或无终态历史可改。审结写待缴时补 `billGeneratedAt`，live 缴费行同源携带
38. **锁定仅学生重提后（增量 az）：** 仅当 `approvalLog` 含学生 `Resubmitted` 时才对通过/不通过行上锁；老师草稿再开（无 Resubmitted）MUST 全可改
39. **再审 pending 默认上次驳回（增量 bb）：** 学生换课后行 `pending` 打开审批时 MUST 默认 `update_required`（上次老师驳回），MUST NOT 默认 `approved`；通过/不通过锁定规则不变
40. **不同意退课课表冲突（增量 bd）：** 仅 `rejected` 退课；用退课行时段 vs 仍计入学分条的加/重修（approved/pending）做 `getSectionMeetingsConflictInfo`；冲突 → footer 左下提示 + `confirmBlocked`；`update_required` 不触发
41. **审批弹窗附件材料（增量 bf）：** `AddDropApprovalModal` 滚动区课程表下增加只读「附件材料」节（对齐详情：预览/下载；无附件显示无）
42. **附件标题纯文案 + 课程预览（增量 bg）：** 附件节标题仅「附件材料」。底栏左「课程预览」：`buildAddDropApplicationSchedulePreview`，行投影与 `approvalDecisionCountsTowardCreditStrip` / 当前 `lineDecisionsMap` 同源
43. **预览置顶 + 冲突跟手（增量 bh）：** Drawer `elevate`/`overlayZIndex` ≥ 审批 overlay（≥1500）。`resolveLineDecisionFromMap` 在已有 decisions map 时 MUST NOT 回落 `item.lineDecision`；审批侧按 `itemKey` 快照决策再算冲突
44. **申请类型三色胶囊（增量 bi）：** 审批表 `申请类型` 列用 `type-tag` + `type-add`/`type-drop`/`type-retake`（蓝/红/黄），与详情同源
45. **已驳回文案 + 冲突话术侧（增量 bj）：** `lineUpdateRequired` / `approvalModal.action.updateRequired` →「已驳回」。`summarizeApprovalDropRejectScheduleConflicts` 传入锁定行：退课已锁则用加课/重修为问题点的 hint
46. **历史终止申请（增量 bo）：** 文案「终止申请」。`canAbort` 扩至 `Rejected`；终止后 `Cancelled`（关闭重提）。已通过待付终止逻辑不变
47. **重提取消行只读（增量 bq）：** `initLineDecisions` 对 `cancelled` 回显并锁定（任意打开即锁，不必仅 Resubmitted）。操作列对 cancelled 展示灰胶囊「已取消」替代 radio。`resolvePayloadFromLines` 保留 cancelled、终态统计忽略 cancelled。详情共用 `AddDropApplicationDetailBody` 已支持 cancelled
48. **学分条 GE/ME 细化（增量 br）：** 共用 student cf 的 `AddDropTermCreditStrip` / `categoryDetail`；审批投影仍走 `buildApprovalDecisionTermCreditStrip`
49. **表下两行布局（增量 bs）：** 对齐 student cg，组件布局变更自动带到审批/详情
50. **学期毕业分区（增量 bt）：** 对齐 student ch
51. **图示2两大行（增量 bu）：** 对齐 student ci
52. **紧凑样式（增量 bv）：** 对齐 student cj
53. **小结居中与胶囊对齐（增量 bw）：** 对齐 student ck
54. **胶囊并进矩阵格（增量 bx）：** 对齐 student cl
55. **格内分割线与胶囊对齐（增量 by）：** 对齐 student cm
56. **ME 空格与列宽（增量 bz）：** 对齐 student cn
57. **默认左栏加宽（增量 ca）：** 对齐 student co（学分条 min-width 共用；分栏仅学生申请表）
58. **胶囊自适应字号（增量 cb）：** 对齐 student cp
59. **整窗加宽防重叠（增量 cc）：** 对齐 student cq（学分条防盖字共用；整窗加宽在学生申请弹窗）
60. **审批弹窗左右分栏（增量 cd）：** 单条审批（有行表）`AddDropApprovalModal` 对齐学生申请：左栏学分条+内嵌 `StudentSchedulePreviewPanel`（投影与原课程预览同源、随 `lineDecisionsMap`）；右栏批量+课程表+附件+意见。中间课程信息列仅：课号、课名、学分、分组、修读方式（加/退课=正常；重修按 `resolveRetakeStudyModeKey`）。保留勾选/序号/申请类型与名额/操作/评价意见。底栏「课程预览」抽屉下线（函数标弃用，预览改左栏）。整窗可再加宽以容纳分栏。
61. **蓝 tip 收起 + 防横滑（增量 ce）：** 审批左栏 `AddDropTermCreditStrip` 传 `collapsibleSituationTip`（默认收起）。默认左栏比例对齐学生（约 56%）；左栏学分矩阵与右栏审批表取消硬 `min-width` 撑破分栏，`overflow-x: hidden`，列宽自适应，避免左右横向滚动条。
62. **弹窗加宽 + demo 无冲突（增量 cf）：** `AddDropApprovalModal` `--wide` 对齐学生 `min(1920px, calc(100vw - 16px))`。`enrichAddDropScheduleItem`：行已有 `time`（或显式 meetings）时 MUST 只用单段/显式 meetings，MUST NOT 用样本池多段 meetings 覆盖；样本缺省亦收敛为主时段单段，避免预览与基线课表冲突。
63. **demo 避 XMUM 基线 + 操作三行（增量 cg）：** 审批预览基线实为当前登录演示生课表（HUM/BUS/COMP/SE/CST/CYS/MPU/MATH/PHYS 等）。`addDropApprovalQueue` 中所有 Add/Retake 的 `time`/`meetings` MUST 避开该基线已占格（如勿 Mon14–16、Wed14–16、Tue10–12、Thu09–12）。操作列 `.line-op-radios` 改为 `flex-direction: column` 三小行。
64. **审批课表紧凑对齐申请（增量 ch）：** 左栏 `StudentSchedulePreviewPanel` 补标题「课程预览」。`WeekScheduleGrid` compact+stretch 时行高上限压至约 40（勿再用 72 撑疏）。审批课表容器/`tip` 对齐学生 `adddrop-form-schedule` 与申请 footer tip 样式。
65. **右表课程信息列间距（增量 ci）：** `.lines-table--split` 下课名宽约 10%、分组约 10–11%，修读方式保持可读 `em` 宽；单元格 `padding` 左右约 8–10px。仅调课程信息五列观感；红框列（勾选/序号/申请类型；名额/操作/评价意见）MUST NOT 改宽或改交互。
66. **审批列表隐藏费用列（增量 cj）：** `getAddDropApprovalListColumns` 费用块：待审仅 `excessCredits`→`retakeCredits`；历史为 `excessCredits`→`retakeCredits`→`paymentRemindCount`（不再含 `fee`/`bill`/`paymentRemaining`）。数据字段与筛区/操作入口保留；仅主表不渲染上述列。
67. **缴费延期入口迁入账单明细（增量 ck）：** 历史列表操作列去掉「缴费延期」。`AddDropBillDetailDrawer` 底栏在「关闭」左侧按需展示「缴费延期」（父页传入 `showPaymentExtend`，同源 `canRegeneratePaymentOrder`）；点击仍打开既有 `AddDropOrderRegenModal`。
68. **审批分栏重排（增量 cl，方案 A）：** 左栏：上 `StudentSchedulePreviewPanel` + tip，下只读六列表（序号/课号/课名/学分/分组/修读方式）。右栏：顶 `AddDropTermCreditStrip`，下批量钮 + 图示2全列审批表 + 附件等。右表恢复课程类型、起止周、上课时间地点、任课教师；修读方式仅左表。行勾选/决策/评价意见仅右表。
69. **分栏去横滑（增量 cm）：** 默认左栏约 48%；去掉右表 `min-width:1100px`；左右表 `width:100%` + `table-layout:fixed`，wrap `overflow-x:hidden`。课名/时间地点/教师等可 ellipsis；操作与评价意见列保留固定宽且默认可见。
70. **左表层叠修复 + 右栏加宽（增量 cn）：** `.lines-table.lines-table--left-info` / `.lines-table-wrap.lines-table-wrap--left-info` 写在通用规则之后并提高选择器权重，强制 `min-width:0`、`overflow-x:hidden`。默认左栏约 41%。
71. **右表列宽重分配（增量 co）：** `.lines-table--full` 各列显式百分比（约满 100%），课名/时间/教师吃弹性宽；操作与评价意见固定偏紧，避免 fixed 表剩余宽堆在名额前把末列顶到贴边。
72. **名额列防遮挡（增量 cp）：** `.lines-table--full .col-seats` 加宽至约 9%；操作列 `overflow:hidden`，避免 radio 画进名额格。课名/时间略让宽。
73. **账单明细底栏主次互换（增量 cq）：** `AddDropBillDetailDrawer` 底栏「缴费延期」用 `btn-primary`，「关闭」用 `btn-outline`。
74. **合并 tip + 课表自然高度（增量 cr）：** 左栏 tip 用 `buildSchedulePreviewFooterCombinedTip(application.studentId)` 单条（对齐 student cr）。`StudentSchedulePreviewPanel` 传 `stretch=false`；`.approval-split__schedule` / 内嵌 panel 改为 `flex: 0 0 auto`，课表完整自然高度、无 `.week-grid-body` 内部竖滑；课程信息表在 tip 下随高度下移；仅左栏 `approval-split__left-scroll` 竖滚。
75. **tip 框内序号分条（增量 cs）：** 左栏改用 `listSchedulePreviewFooterTipItems(application.studentId)`；有两条渲染 `1.`/`2.`，仅免责无序号（对齐 student cs）。
76. **右栏图示1上钉（增量 ct）：** `approval-credit-strip` 移出 `approval-split__right-scroll`，加 `--pin`（对齐重提 `resubmit-credit-strip--pin`）；scroll 内仅批量钮+课程表+附件/意见。恢复分栏后丢失的「上钉下滚」，不用 body sticky。
77. **附件预览盖过审批（增量 cu）：** 根因：预览 `z-index:1100` < 审批 `1400`。`AttachmentPreviewModal` 默认抬至 `1800`（高于审批/行意见/确认框常用档），可选 `overlayZIndex`；`AttachmentPreviewTrigger` 透传。重提等宿主弹窗一并受益。
78. **待缴明细常显缴费延期（增量 cw）：** `canRegeneratePaymentOrder` 去掉「已逾期」门槛；已通过/部分通过且 `billStatus=pending` 即可在账单明细底栏显示「缴费延期」（含新生成未逾期单）。
79. **左栏课程信息置顶 + 课程类别（增量 cx）：** `approval-split__left-scroll` DOM 顺序改为：课程信息表 → 课表 → tip（tip 仍跟课表）。左表在修读方式后追加「课程类别」列，表头 `courseRegistration.courses.category`，单元格复用已有 `itemCourseTypeLabel`（与右表课程类型列同源格式化，仅表头用「课程类别」）。列宽百分比微调仍禁止横滑。
80. **预览未确定浅黄（增量 cz）：** 对齐 student cz；审批左栏/`addDropPreview` 共用网格样式，无需审批侧单独配色。
81. **黄/红虚线加强（增量 db）：** 对齐 student/register db；共用 `WeekScheduleGrid`，审批无单独样式。
82. **账单明细行级截止与退费（增量 dc）：** `AddDropBillDetailDrawer` 页眉仅学生+申请单号；单表「账单明细」含加课/重修收费行与退课退费行；列含申请类型、缴费剩余时间、操作（立即关闭/缴费延期）。去掉已缴费节与底栏按钮。行级 `billLinePaymentDueAt` 覆盖；`extendBillLinePaymentDue` / `closeBillLinePaymentWindow`；延期弹窗可带单课上下文。退费行 `isRefund`：费用列正数 +「退费」标签。整单 `regenerateApplicationPaymentOrder` 标弃用说明，改由行级入口优先。
83. **立即关闭确认 + 退费窄口径（增量 dd）：** 点「立即关闭」先 `window.confirm`（文案含课号），确认后再 `closeBillLinePaymentWindow`。`isRefund` 仅当退课对象为**当前学期已缴重修**；未缴退课行 `hideFee`，费用列「—」、无退费标签，仍入账单明细表。demo：hist-01 保留已缴重修退费行 + 一条未缴退课对比行。
84. **账单明细合并财务列（增量 df）：** `enrichBillLineFinanceFields` 为课行补 `billNo`/`invoiceNo`/学期/`dueAt`/金额拆分/`lineBillStatus`（demo 可推导）。`AddDropBillDetailDrawer` 列序：申请类型→课号→课名→课程类型→应收学分→账单编号→电子发票号→学期→到期日→账单金额→减免/奖助→余额抵扣→应付→已支付→待支付→账单状态→缴费剩余时间→操作。去掉原「费用」列（由金额组替代）；不加「费用项」。面板 `min(1360px,96vw)`；表头可换行；操作列 sticky right。退费标签挂在账单金额旁；`hideFee` 时金额列「—」。
85. **账单明细无横滑再加宽（增量 dg，修订 df）：** 面板改为 `min(1760px, 98vw)`；`.bill-table-wrap` 去掉横滑（`overflow-x: hidden`）；表 `width:100%` + `table-layout:fixed`；th/td 允许换行，去掉 `width:max-content` 撑破。操作列仍 sticky。
86. **账单 demo 六行 + 退费抵扣（增量 dh）：** `adr-hist-01` 的 `feeEstimate`/`items` 含 2 Add + 2 Retake；`appendDemoDropBillLines` 固定 2 条 `isRefund` 退费（COMP110/CHEM101），去掉 MPU3183 无金额行。`applyRefundBalanceOffsets`：退费总额按收费行金额比例写入 `balanceOffset`；`enrichBillLineFinanceFields` 后退费行 `unpaidAmount=0`、`lineBillStatus=offset`。`courseFeeUnpaid` = max(0, 收费合计−退费合计)。
87. **退费行口径与底栏（增量 di）：** `resolveBillFeeEstimate` 对 `adr-hist-01` 直接用种子 `feeEstimate`（避免重建把加课算成 0）。退费行：`dueAt` 空；减免/抵扣/应付/已支付/待支付皆 0；UI 到期日与剩余时间为 —；`.refund-tag` nowrap。底栏文案含退费合计；`courseFeeCharge`/`courseFeeRefund` 回传；应付=净值课程+SST。
88. **hist-01 加课可见 + 3 天倒计时 + 退费无操作（增量 dj）：** 审结 enrich 与排课 `rebuildDemoFeeEstimate` 均跳过 `adr-hist-01` 的计划重算（否则加课 GE=0）。`ensureHist01ChargeDueDemo`：收费课（加课/重修）行级截止固定 now+3d（可微错开）。退费行操作列不渲染按钮，显示 —。
89. **hist-01 初始到期日统一（增量 dk）：** 修订 dj 错开：`ensureHist01ChargeDueDemo` 四门收费课写入**同一** `dueStr`（now+3d），整单 `paymentDueAt` 与之相同；打开账单前刷新队列最新对象。仅「立即关闭/缴费延期」后允许单行不同。
90. **审批退课「是否需要退费」列（增量 dl）：** 审批右表任课教师后、操作前增列；Drop 行用 `resolveDropRefundNeedText`（与 student 同源）；Add/Retake 行「—」。详情退课表见 student dl（共用 `AddDropApplicationDetailBody`）。
91. **退费列渲染性能（增量 dm）：** 与 student dm 共用只读 Map 缓存，禁止渲染路径灌种写回。
92. **退费列可见性（增量 dn）：** 审批右表 `.lines-table--full` 为 `.col-refund-need` 预留约 7% 宽，略收 time/lecturer；右表 wrap 仍可 `overflow-x:hidden` 但列宽合计须让退费列可读。详情见 student dn。左栏课程信息短表不加该列（非完整退课详情）。
93. **详情退费/操作不重叠（增量 do）：** 老师打开申请详情与 student do 共用 DetailBody；审批右表退费列与操作列之间 MUST 分隔清晰、禁止内容外溢互压。
94. **左栏收放 + 课表黄虚/红虚（增量 dp）：** 审批分栏左栏（课程信息+课表）可收起/展开，页签样式与 student 申请同源。课表格子/图例与 student dp 共用 `WeekScheduleGrid` addDropPreview。
95. **待定仅黄底 + 收放不遮挡（增量 dq）：** 与 student dq 同源修订。
92. **未确认统一黄底（增量 de）：** 对齐 register/student：共用 `WeekScheduleGrid` 未确认黄底；有费用仅红虚线边框（勿浅红底）。

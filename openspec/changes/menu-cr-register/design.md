## 背景

整合历史增量，仅保留当前应然行为。

## 目标 / 非目标

**目标：**

在线选课主路径

**非目标：**

不含加退课申请

## 决策

1. 以当前代码为真源
2. 全中文
3. 历史包见 SOURCES.md
4. 先修筛选哨兵值：空串=全部、`none`=无先修、`has`=有先修；过滤在课程列表筛选函数中处理；下拉不再枚举具体先修课号
5. **入口学分行序（2026-11-23）：** `StudentRegisterView` 类型入口卡 `.cr-type-entry-credit-block` DOM 顺序改为先学期（`creditBar` + `categoryBars`）后毕业（`graduationCreditBar` + `graduationCategoryBars`），grid 仍 6 列共享对齐。
6. **入口学分对齐 R1 分栏且去最大学分（增量 cx）：** 入口卡「学分要求」改为复用 `.cr-r1-credit-panel` 四段结构（学期卡 | 学期胶囊格 | 毕业卡 | 毕业胶囊格），小结文案用 `r1Credit.termSelectedRequired*` / `gradSelectedRequired*`。轮次顶栏 `showR1SubmitMaxColumn` 展示弃用为常 false（保留计算与注释说明原因）；`termCreditValueOver` 按学期已选/要求标红。
7. **入口学分无横滑（增量 cy）：** `.cr-type-entry-credit-panel` 去掉 `overflow-x: auto`；`grid-template-columns` 改为可收缩（小结 `max-content`、胶囊 `minmax(0,1fr)`）；表头/数字/胶囊字号与 padding 略减（约 10/12–13/10px），保证双卡半宽内一屏可读、无横滑、无遮挡。
8. **本轮选择浅黄（增量 cz）：** `WeekScheduleGrid` 中 `is-preview` 未确定格改为浅黄底 + 黄虚线；图例 swatch 同步。已确认必修/选修实心色不变。
9. **GE 开课避冲突（增量 da）：** `buildActiveBatchDemoCourses` 在 `type==='GE'` 时使用避开基线占用的时段池（并集：必修 MATH101/PHYS101 + R1 HUM201/COMP201/SE201 + R2 CST201/BUS301 + R3 CYS201/MPU401）。手写 GE 课（如 AI101、BUS201、HUM110、FIN110、MPU3183、ENGL201 等）同步改 `time`/`meetings`。ME 演示时段与申请 seed 不动。
10. **黄/红虚线加强（增量 db）：** `WeekScheduleGrid`：无费用 preview/add 为浅黄底 `#fef9c3` + `3px` 琥珀虚线 `#d97706`；fee/retake 为浅红底 `#fee2e2` + `3px` 红虚线 `#ef4444`；字色随底。图例 swatch 同源。
11. **未确认统一黄底（增量 de，修订 db）：** 未确认一律 `#fef9c3` 黄底；无费用边框琥珀虚线；有费用/重修边框加深红虚线（底仍黄，MUST NOT `#fee2e2`）。已确认必修/选修深蓝/浅蓝实心。图例同步。
12. **轮次内恢复最大学分（增量 df，修订 cx）：** `showR1SubmitMaxColumn` 在轮次顶栏且 R1（`preselect`）时为 true，展示 `r1CreditStats.submitMax`（GE/ME）；入口卡学分面板仍不含该列。R2/R3 不展示。
13. **内页对齐图示1/2（增量 dg）：** `.cr-r1-credit-panel` 改为 `grid-auto-flow: column` + `grid-auto-columns: max-content`，R1 五卡单行；勿 `repeat(4,…)`。视觉：蓝框、学期蓝卡、毕业橙/绿态、2×2 胶囊，与图示一致。入口 `.cr-type-entry-credit-panel` 仍强制四列。
14. **学分要求双区表（增量 dh）：** 新组件 `StudentRegisterCreditMatrix.vue`：大表头左「本学期要求」右「毕业要求」+ 总分；下行分类码；再下行数值。`showSubmitMax` 时在学期区首分类右侧插入最大学分列。色态：`is-met` 绿底；`is-short` 仅数字红、底中性。入口/轮次共用；旧 `.cr-r1-credit-panel` 卡片条标弃用保留样式以免残留引用。
15. **最大学分列位（增量 di，修订 dh）：** `showSubmitMax` 时列序为学期全部分类 → 允许提交最大学分 → 毕业分类（即 GE-04 / ME选课 右侧），勿插在首分类后。
16. **子页学分表靠右可收放（增量 dj）：** `StudentRegisterCreditMatrix` 增加 `collapsible`；轮次子页 `true`、入口 `false`。收起只渲染大表头总分行 + 展开控件；展开再渲染分类行与数值行。子页容器：表宽 `max-content`、`margin-left: auto`，去掉撑满剩余宽的 `min-width:100%`（仅 collapsible/round 场景）。默认 `expanded=false`；本页会话内切换，不写 localStorage。
17. **去收放 + 压矮（增量 dk，修订 dj）：** 收放能力弃用：`collapsible`/`defaultExpanded` 保留但忽略，始终渲染完整表、不渲染收放按钮。子页仍 `margin-left:auto` + 表宽随内容。组件内统一缩小大表头/分类/数值行 padding 与总分字号，入口与子页同步变矮。
18. **入口同宽 + 子页列松（增量 dl）：** `variant`：`entry` 表 `width:100%` 与批次条同框；`round` 加大 td/th/`submitMax` 的 min-width，`width:max-content`，父级靠右，去掉挤压用的 `min-width:0`。两场景宽度独立。
19. **修复 grid 撞车（增量 dm）：** `StudentRegisterView` 中裸 `.cr-credit-matrix { display:grid }` 因 Vue scoped 作用于子组件根，把双区表打成空条；收窄为仅 `.cr-list-context-progress.cr-credit-matrix`（旧胶囊）并标弃用。组件根显式 `display:block`；入口大表头文案允许换行。

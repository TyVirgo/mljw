## 1. 文档整合

- [x] 1.1 按叶菜单合并
- [x] 1.2 全文中文
- [x] 1.3 旧包归档

## 2. 功能状态

- [x] 2.1 已落地（本包仅规格整理）

## 3. 先修筛选三值（增量）

- [x] 3.1 下拉仅全部/无先修/有先修；过滤支持 has
- [x] 3.2 中英文案「有先修」

## 4. 入口学分要求行序（增量）

- [x] 4.1 更新 proposal/design/spec
- [x] 4.2 入口卡模板：学期行在上、毕业行在下

## 5. 入口学分 R1 排版 + 去最大学分（增量 cx）

- [x] 5.1 更新 proposal/design/spec
- [x] 5.2 入口卡学分要求改为四段 R1 面板（无 submitMax）
- [x] 5.3 轮次顶栏隐藏「允许提交最大学分」；学期超限按要求帽标红

## 6. 入口学分无横滑 + 略缩字号（增量 cy）

- [x] 6.1 更新 proposal/design/spec
- [x] 6.2 `.cr-type-entry-credit-panel` 去横滑、可收缩列、略缩字号/内边距

## 7. 本轮选择浅黄虚线（增量 cz）

- [x] 7.1 更新 proposal/design/spec
- [x] 7.2 `WeekScheduleGrid` preview 格/图例：浅绿绿虚线 → 浅黄黄虚线

## 8. GE 三轮开课避冲突基线（增量 da）

- [x] 8.1 更新 proposal/design/spec
- [x] 8.2 GE `buildActiveBatchDemoCourses` 使用避冲突时段池
- [x] 8.3 手写 GE 课 time/meetings 同步避开；不改申请 seed

## 9. 黄/红虚线加强可辨（增量 db）

- [x] 9.1 更新 proposal/design/spec
- [x] 9.2 `WeekScheduleGrid` 格与图例：浅黄粗琥珀 vs 浅红粗红

## 10. 未确认统一黄底（增量 de）

- [x] 10.1 更新 proposal/design/spec（修订 db 浅红底）
- [x] 10.2 `WeekScheduleGrid`：有费用/重修改为黄底+红虚线；图例同步

## 11. 轮次内 R1 恢复最大学分（增量 df）

- [x] 11.1 更新 proposal/design/spec（修订 cx）
- [x] 11.2 `showR1SubmitMaxColumn` 仅轮次 R1 为 true；入口不加列

## 12. 内页学分条对齐图示1/2（增量 dg）

- [x] 12.1 更新 proposal/design/spec
- [x] 12.2 `.cr-r1-credit-panel` 改为按子项自动列，R1 五段单行

## 13. 学分要求双区表 + 克制配色（增量 dh）

- [x] 13.1 更新 proposal/design/spec
- [x] 13.2 新增 `StudentRegisterCreditMatrix`（表布局、绿底/红字、可选最大学分列）
- [x] 13.3 入口与轮次接线；i18n；旧卡片条弃用说明

## 14. 最大学分列移到末分类右侧（增量 di）

- [x] 14.1 更新 proposal/design/spec（修订 dh）
- [x] 14.2 `StudentRegisterCreditMatrix`：学期分类全部渲染后再渲染最大学分列

## 15. 子页学分表靠右 + 收起留总分（增量 dj）

- [x] 15.1 更新 proposal/design/spec
- [x] 15.2 `StudentRegisterCreditMatrix`：`collapsible` 收起仅总分、展开完整表；表宽随内容
- [x] 15.3 轮次子页开启 collapsible 并靠右；入口不开启；i18n

## 16. 去收放 + 压矮行高（增量 dk）

- [x] 16.1 更新 proposal/design/spec（修订 dj）
- [x] 16.2 弃用收放：始终完整表；子页去 collapsible 接线；保留靠右
- [x] 16.3 组件统一缩小上下 padding / 总分字号（入口+子页）

## 17. 入口同宽 + 子页列更松（增量 dl）

- [x] 17.1 更新 proposal/design/spec
- [x] 17.2 `variant=entry|round`：入口 100% 同批次宽；子页加大 min-width 靠右

## 18. 修复学分表 grid 撞车（增量 dm）

- [x] 18.1 更新 proposal/design/spec
- [x] 18.2 收窄/弃用父页裸 `.cr-credit-matrix` grid；组件根 `display:block`；入口表头可换行

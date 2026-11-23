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

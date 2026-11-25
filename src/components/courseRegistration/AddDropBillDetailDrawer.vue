<script setup>
/**
 * 审批历史：学生缴费账单明细
 * 增量 dc：单表「账单明细」；行级剩余时间/立即关闭/缴费延期；退费正数+标签；去掉页眉截止与底栏
 * 增量 df：合并财务图示1字段；去「费用」列；抽屉加宽、操作列 sticky
 * 增量 dg：再加宽；表铺满 + 换行；去掉左右横滑
 * 增量 di：退费标识不换行；退费行支付列全 0、到期/剩余 —；底栏退费合计
 * 增量 dj：退费行操作列为 —（无立即关闭/缴费延期）
 */
import { computed } from 'vue'
import { useAppI18n } from '../../composables/useAppI18n.js'
import { formatAmountRmb } from '../../data/courseRegistration/addDropFeeRates.js'
import { formatUnifiedCourseCategoryLabel } from '../../data/courseRegistration/unifiedCourseCategory.js'
import { addDropLineActionTagClass } from '../../data/courseRegistration/addDropTypeDisplay.js'
import {
  getApplicationBillDetail,
  getBillLinePaymentRemainingInfo,
  formatRemainingDuration,
  resolveBillLineCourseFee,
  closeBillLinePaymentWindow,
  canRegeneratePaymentOrder,
} from '../../data/courseRegistration/adminAddDropPaymentInsight.js'

/** 合并后表列数（空行 colspan） */
const BILL_TABLE_COLUMN_COUNT = 18

const props = defineProps({
  visible: Boolean,
  application: { type: Object, default: null },
  /**
   * @deprecated 增量 dc：延期入口改到课行操作列；保留 prop 以免父页报错，不再驱动底栏
   */
  showPaymentExtend: { type: Boolean, default: false },
  /** 用于剩余时间跟手刷新 */
  nowTick: { type: Number, default: () => Date.now() },
})

const emit = defineEmits(['close', 'extend', 'line-updated'])

const { t } = useAppI18n()

const detail = computed(() => getApplicationBillDetail(props.application))

/** 账单明细表行（待缴收费 + 退费；已 enrich 财务字段） */
const billLines = computed(() => detail.value.billLines || detail.value.unpaid || [])

/** 是否可对课行做立即关闭/延期 */
const canOperateLines = computed(
  () => !!props.application && canRegeneratePaymentOrder(props.application, props.nowTick),
)

/**
 * 待缴合计：课程合计 / 退费合计 / SST / 应付（增量 di：应付已扣退费）
 */
const unpaidSumText = computed(() => {
  const d = detail.value
  const charge = d.courseFeeCharge != null ? d.courseFeeCharge : d.courseFeeUnpaid
  const refund = Number(d.courseFeeRefund) || 0
  return t('courseRegistration.approval.billUnpaidTotalWithRefund', {
    fee: formatAmountRmb(charge),
    refund: formatAmountRmb(refund),
    sst: formatAmountRmb(d.sstUnpaid),
    payable: formatAmountRmb(d.payableUnpaid),
  })
})

/**
 * 课程类型（统一类别）
 * @param {object} row
 */
function courseTypeLabel(row) {
  return formatUnifiedCourseCategoryLabel(row, t)
}

/**
 * 申请类型文案（加课/退课/重修）
 * @param {object} row
 */
function lineActionLabel(row) {
  const action = String(row?.action || '').trim()
  if (action === 'Drop') return t('courseRegistration.approval.typeFlag.Drop')
  if (action === 'Retake') return t('courseRegistration.approval.typeFlag.Retake')
  if (action === 'Add') return t('courseRegistration.approval.typeFlag.Add')
  return '—'
}

/**
 * @deprecated 增量 df：原「费用」列已由账单金额/应付/待支付替代；保留以免外部引用断裂
 * @param {object} row
 */
function lineFeeText(row) {
  // 增量 dd：退未缴费课不展示金额
  if (row.hideFee || (row.action === 'Drop' && !row.isRefund)) return '—'
  const fee = Math.abs(row.displayFee != null ? row.displayFee : resolveBillLineCourseFee(row))
  return formatAmountRmb(fee)
}

/**
 * 金额单元格：hideFee 为 —；否则 RMB
 * @param {object} row
 * @param {number} amount
 */
function moneyCellText(row, amount) {
  if (row?.hideFee) return '—'
  return formatAmountRmb(Math.abs(Number(amount) || 0))
}

/**
 * 到期日文案（行级 paymentDueAt / dueAt）
 * 增量 di：退费行无截止，固定 —
 * @param {object} row
 */
function dueAtText(row) {
  if (row?.isRefund && !row?.hideFee) return '—'
  const raw = String(row?.dueAt || row?.paymentDueAt || '').trim()
  if (!raw) return '—'
  // 展示到分钟即可
  return raw.length >= 16 ? raw.slice(0, 16) : raw
}

/**
 * 账单状态文案
 * @param {object} row
 */
function lineBillStatusText(row) {
  const status = String(row?.lineBillStatus || row?.status || '').trim()
  if (status === 'paid') return t('courseRegistration.approval.billLineStatusPaid')
  if (status === 'offset') return t('courseRegistration.approval.billLineStatusOffset')
  if (status === 'locked') return t('courseRegistration.approval.billLineStatusLocked')
  if (status === 'none') return t('courseRegistration.approval.billLineStatusNone')
  if (status === 'unpaid' || status === 'pending') {
    return t('courseRegistration.approval.billLineStatusUnpaid')
  }
  return '—'
}

/**
 * 课行剩余时间文案
 * 增量 di：退费行无缴费窗，固定 —
 * @param {object} row
 */
function lineRemainingText(row) {
  if (row?.isRefund && !row?.hideFee) return '—'
  const info = getBillLinePaymentRemainingInfo(props.application, row, props.nowTick)
  if (info.kind === 'settled') return t('courseRegistration.approval.paymentRemainingPaid')
  if (info.kind === 'overdue') return t('courseRegistration.approval.paymentOverdue')
  if (info.kind === 'remaining') return formatRemainingDuration(info.remainingMs, t)
  return '—'
}

/**
 * 课行剩余时间样式
 * @param {object} row
 */
function lineRemainingClass(row) {
  if (row?.isRefund && !row?.hideFee) return {}
  const info = getBillLinePaymentRemainingInfo(props.application, row, props.nowTick)
  return {
    'is-warn': info.warn,
    'is-urgent': info.urgent || info.kind === 'overdue',
  }
}

/**
 * 立即关闭该课缴费窗（增量 dd：先确认）
 * @param {object} row
 */
function handleCloseLine(row) {
  const code = row?.courseCode || '—'
  const ok = window.confirm(
    t('courseRegistration.approval.billCloseImmediatelyConfirm', { code }),
  )
  if (!ok) return
  const result = closeBillLinePaymentWindow(props.application?.id, row?.courseCode)
  if (result.ok) emit('line-updated', { application: props.application, courseCode: row.courseCode })
}

/**
 * 打开该课缴费延期
 * @param {object} row
 */
function handleExtendLine(row) {
  emit('extend', { application: props.application, billLine: row })
}

function handleOverlayClick(event) {
  if (event.target === event.currentTarget) emit('close')
}
</script>

<template>
  <Teleport to="body">
    <div v-if="visible && application" class="bill-overlay" @click="handleOverlayClick">
      <div class="bill-panel" role="dialog" aria-modal="true">
        <div class="bill-header">
          <h2 class="bill-title">{{ t('courseRegistration.approval.billDetailTitle') }}</h2>
          <button type="button" class="bill-close" :aria-label="t('common.close')" @click="emit('close')">
            ×
          </button>
        </div>

        <div class="bill-body">
          <!-- 增量 dc：页眉仅学生 + 申请单号（去掉缴费截止 / 缴费剩余时间） -->
          <div class="bill-meta">
            <div>
              <span class="bill-meta-label">{{ t('courseRegistration.monitor.student') }}</span>
              <strong>{{ application.studentName }}（{{ application.studentId }}）</strong>
            </div>
            <div>
              <span class="bill-meta-label">{{ t('courseRegistration.approval.applicationNo') }}</span>
              <strong>{{ application.applicationNo }}</strong>
            </div>
          </div>

          <h3 class="bill-section-title">
            {{ t('courseRegistration.approval.billDetail') }}
            <span class="bill-count">({{ billLines.length }})</span>
          </h3>
          <div class="bill-table-wrap">
            <!--
              增量 df：课务列 + 财务列合并（去费用/不加费用项）
              列序：申请类型…应收学分 | 账单编号…到期日 | 金额组 | 状态 | 剩余时间 | 操作
            -->
            <table class="bill-table">
              <thead>
                <tr>
                  <th>{{ t('courseRegistration.approval.typeLabel') }}</th>
                  <th>{{ t('courseRegistration.courses.code') }}</th>
                  <th>{{ t('courseRegistration.courses.name') }}</th>
                  <th>{{ t('courseRegistration.courses.type') }}</th>
                  <th>{{ t('courseRegistration.studentPayment.billableCredits') }}</th>
                  <th>{{ t('courseRegistration.approval.billNo') }}</th>
                  <th>{{ t('courseRegistration.approval.invoiceNo') }}</th>
                  <th>{{ t('courseRegistration.approval.billTerm') }}</th>
                  <th>{{ t('courseRegistration.approval.billDueDate') }}</th>
                  <th>{{ t('courseRegistration.approval.billAmount') }}</th>
                  <th>{{ t('courseRegistration.approval.billWaiver') }}</th>
                  <th>{{ t('courseRegistration.approval.billBalanceOffset') }}</th>
                  <th>{{ t('courseRegistration.approval.billPayable') }}</th>
                  <th>{{ t('courseRegistration.approval.billPaidAmount') }}</th>
                  <th class="th-unpaid-amount">{{ t('courseRegistration.approval.billUnpaidAmount') }}</th>
                  <th>{{ t('courseRegistration.approval.billLineStatus') }}</th>
                  <th>{{ t('courseRegistration.approval.paymentRemainingLabel') }}</th>
                  <th class="th-ops">{{ t('courseRegistration.approval.action') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in billLines" :key="row.id">
                  <td>
                    <span
                      class="type-tag"
                      :class="addDropLineActionTagClass(row.action)"
                    >
                      {{ lineActionLabel(row) }}
                    </span>
                  </td>
                  <td>{{ row.courseCode || '—' }}</td>
                  <td class="td-course-name">{{ row.courseName || '—' }}</td>
                  <td>{{ courseTypeLabel(row) }}</td>
                  <td>{{ row.billableCredits || row.credits || '—' }}</td>
                  <td>{{ row.billNo || '—' }}</td>
                  <td>{{ row.invoiceNo || '—' }}</td>
                  <td>{{ row.termLabel || '—' }}</td>
                  <td>{{ dueAtText(row) }}</td>
                  <td>
                    <span class="fee-cell">
                      {{ moneyCellText(row, row.billAmount) }}
                      <!-- 增量 dd/df：退费标签挂在账单金额旁 -->
                      <span v-if="row.isRefund && !row.hideFee" class="refund-tag">
                        {{ t('courseRegistration.approval.refundTag') }}
                      </span>
                    </span>
                  </td>
                  <td>{{ moneyCellText(row, row.waiverAmount) }}</td>
                  <td>{{ moneyCellText(row, row.balanceOffset) }}</td>
                  <td>{{ moneyCellText(row, row.payableAmount) }}</td>
                  <td>{{ moneyCellText(row, row.paidAmount) }}</td>
                  <td class="td-unpaid-amount">
                    <strong>{{ moneyCellText(row, row.unpaidAmount) }}</strong>
                  </td>
                  <td>{{ lineBillStatusText(row) }}</td>
                  <td>
                    <strong :class="lineRemainingClass(row)">{{ lineRemainingText(row) }}</strong>
                  </td>
                  <td class="td-ops">
                    <!-- 增量 dj：退费行无操作；收费行在可操作时展示立即关闭/缴费延期 -->
                    <div v-if="canOperateLines && !(row.isRefund && !row.hideFee)" class="bill-ops">
                      <button type="button" class="link-btn" @click="handleCloseLine(row)">
                        {{ t('courseRegistration.approval.billCloseImmediately') }}
                      </button>
                      <button type="button" class="link-btn link-btn--primary" @click="handleExtendLine(row)">
                        {{ t('courseRegistration.approval.regenOrder') }}
                      </button>
                    </div>
                    <span v-else>—</span>
                  </td>
                </tr>
                <tr v-if="!billLines.length">
                  <td :colspan="BILL_TABLE_COLUMN_COUNT" class="bill-empty">
                    {{ t('courseRegistration.approval.billLinesEmpty') }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="bill-sum">{{ unpaidSumText }}</p>

          <!--
            @deprecated 增量 dc：已缴费整节去掉（原 tabPaid 表 + paidSumText）
            原因：账单明细改为单表展示待缴/退费行，已缴不再在此抽屉分节展示
          -->
        </div>

        <!--
          @deprecated 增量 dc：底栏「缴费延期」「关闭」去掉
          原因：延期/立即关闭下沉到课行操作列；关窗用右上角 ×
          showPaymentExtend 仍可由父页传入但不再渲染底栏
        -->
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.bill-overlay {
  position: fixed;
  inset: 0;
  z-index: 1200;
  background: rgba(15, 23, 42, 0.45);
  display: flex;
  justify-content: flex-end;
}

/* 增量 dg：抽屉再加宽，表区目标无左右横滑 */
.bill-panel {
  width: min(1760px, 98vw);
  height: 100%;
  background: #fff;
  display: flex;
  flex-direction: column;
  box-shadow: -8px 0 24px rgba(15, 23, 42, 0.12);
}

.bill-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 20px;
  border-bottom: 1px solid #e5e7eb;
}

.bill-title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
}

.bill-close {
  border: none;
  background: transparent;
  font-size: 22px;
  line-height: 1;
  color: #6b7280;
  cursor: pointer;
}

.bill-body {
  flex: 1;
  overflow-x: hidden;
  overflow-y: auto;
  padding: 16px 20px 24px;
}

.bill-meta {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px 16px;
  margin-bottom: 18px;
  font-size: 13px;
}

.bill-meta-label {
  display: block;
  color: #6b7280;
  font-size: 12px;
  margin-bottom: 2px;
}

.is-warn {
  color: #b45309;
}

.is-urgent {
  color: #dc2626;
}

.bill-section-title {
  margin: 16px 0 8px;
  font-size: 14px;
  font-weight: 600;
}

.bill-count {
  font-weight: 400;
  color: #9ca3af;
}

.bill-table-wrap {
  /* 增量 dg：禁止左右横滑条 */
  overflow-x: hidden;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
}

.bill-table {
  width: 100%;
  table-layout: fixed;
  border-collapse: separate;
  border-spacing: 0;
  font-size: 12px;
}

.bill-table th,
.bill-table td {
  padding: 6px 6px;
  text-align: left;
  border-bottom: 1px solid #f3f4f6;
  /* 增量 dg：允许换行，避免撑破出横滑 */
  white-space: normal;
  word-break: break-word;
  overflow-wrap: anywhere;
  vertical-align: middle;
  line-height: 1.3;
}

.bill-table th {
  background: #f9fafb;
  font-weight: 600;
  color: #374151;
  vertical-align: bottom;
}

.td-course-name {
  word-break: break-word;
}

.th-unpaid-amount,
.td-unpaid-amount {
  background: #fef2f2;
  color: #991b1b;
}

.th-ops,
.td-ops {
  position: sticky;
  right: 0;
  z-index: 1;
  background: #fff;
  box-shadow: -4px 0 8px rgba(15, 23, 42, 0.06);
  width: 5.5rem;
}

.bill-table thead .th-ops {
  background: #f9fafb;
  z-index: 2;
}

.bill-table tbody tr:last-child td {
  border-bottom: none;
}

.bill-empty {
  text-align: center;
  color: #9ca3af;
  padding: 16px !important;
}

.bill-sum {
  margin: 8px 0 0;
  text-align: right;
  font-size: 13px;
  font-weight: 600;
  color: #111827;
}

.fee-cell {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: nowrap;
  white-space: nowrap;
}

/* 增量 di：退费标识强制单行，避免 fixed 表把「退费」拆开 */
.refund-tag {
  display: inline-block;
  flex-shrink: 0;
  padding: 0 6px;
  height: 20px;
  line-height: 20px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 600;
  color: #b45309;
  background: #fffbeb;
  border: 1px solid #fcd34d;
  white-space: nowrap;
  word-break: keep-all;
}

.type-tag {
  display: inline-block;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.4;
  background: #f3f4f6;
  color: #374151;
}

.type-tag.type-add {
  background: #dbeafe;
  color: #1d4ed8;
}

.type-tag.type-drop {
  background: #fee2e2;
  color: #b91c1c;
}

.type-tag.type-retake {
  background: #fef3c7;
  color: #b45309;
}

.bill-ops {
  display: inline-flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
}

.link-btn {
  border: none;
  background: transparent;
  padding: 0;
  font-size: 12px;
  color: #64748b;
  cursor: pointer;
  text-decoration: underline;
}

.link-btn--primary {
  color: #2563eb;
  font-weight: 600;
}
</style>

// admin/pages/admin-auto-batches/admin-auto-batches.js
const wxs_status = {
  pending_review: '待审核',
  parsed: '已解析',
  approved: '已通过',
  imported: '已入库',
  rejected: '已驳回',
  rolled_back: '已回滚',
  failed: '失败'
};

Page({
  data: {
    tab: 'pending',
    batches: [],
    counts: { pending: 0, imported: 0, rejected: 0, failed: 0 },
    detail: null,
    rows: [],
    editingRowId: '',
    editRow: {},
    overridePeriod: '',
    actionReason: ''
  },

  onShow() {
    this.refreshCounts();
    this.load();
  },

  async load() {
    const tab = this.data.tab;
    const statusMap = {
      pending: ['pending_review'],
      imported: ['imported', 'approved', 'rolled_back'],
      rejected: ['rejected'],
      failed: ['failed', 'parsed'] // parsed 视为可修复的半成品
    };
    const statuses = statusMap[tab] || [];
    const r = await wx.cloud.callFunction({
      name: 'adminListBatches',
      data: { admin_token: getAdminToken(), statuses, limit: 50 }
    });
    if (isOk(r)) {
      this.setData({ batches: (r.result.data || []).map(normalizeBatch) });
    }
  },

  async refreshCounts() {
    const tabs = [
      { key: 'pending', statuses: ['pending_review'] },
      { key: 'imported', statuses: ['imported', 'approved', 'rolled_back'] },
      { key: 'rejected', statuses: ['rejected'] },
      { key: 'failed', statuses: ['failed', 'parsed'] }
    ];
    const counts = {};
    for (const t of tabs) {
      const r = await wx.cloud.callFunction({
        name: 'adminCountBatches',
        data: { admin_token: getAdminToken(), statuses: t.statuses }
      });
      counts[t.key] = (r && r.result && r.result.data && r.result.data.count) || 0;
    }
    this.setData({ counts });
  },

  onTab(e) {
    this.setData({ tab: e.currentTarget.dataset.tab }, () => this.load());
  },

  async onOpen(e) {
    const id = e.currentTarget.dataset.id;
    const r = await wx.cloud.callFunction({
      name: 'adminGetBatch',
      data: { admin_token: getAdminToken(), batch_id: id }
    });
    if (isOk(r)) {
      const detail = normalizeBatch(r.result.data.batch || {});
      const rows = (r.result.data.rows || []).map(normalizeRow);
      this.setData({
        detail,
        rows,
        overridePeriod: detail.detected_period || detail.period || '',
        actionReason: '',
        editingRowId: '',
        editRow: {}
      });
    }
  },

  onCloseDetail() {
    this.setData({ detail: null, rows: [], editingRowId: '' });
  },

  onRowAction(e) {
    const { id, action } = e.currentTarget.dataset;
    if (action === 'edit') {
      const r = this.data.rows.find(x => x._id === id);
      if (r) {
        this.setData({
          editingRowId: id,
          editRow: {
            prize_level: r.prize_level || '',
            prize_amount: r.prize_amount != null ? String(r.prize_amount) : ''
          }
        });
      }
    } else if (action === 'delete') {
      const newRows = this.data.rows.filter(x => x._id !== id);
      this.setData({ rows: newRows });
    }
  },

  onEditRowInput(e) {
    const k = e.currentTarget.dataset.key;
    this.setData({ ['editRow.' + k]: e.detail.value });
  },

  onSaveRow() {
    const newRows = this.data.rows.map(r => {
      if (r._id !== this.data.editingRowId) return r;
      const edit = this.data.editRow;
      return {
        ...r,
        prize_level: edit.prize_level,
        prize_amount: edit.prize_amount ? parseFloat(edit.prize_amount) : null,
        editor_overrides: edit
      };
    });
    this.setData({ rows: newRows, editingRowId: '', editRow: {} });
  },

  onCancelRow() {
    this.setData({ editingRowId: '', editRow: {} });
  },

  onOverridePeriodInput(e) {
    this.setData({ overridePeriod: e.detail.value });
  },

  onActionReasonInput(e) {
    this.setData({ actionReason: e.detail.value });
  },

  async review(action) {
    if (!this.data.detail) return;
    const id = this.data.detail._id;
    const edits = {};
    for (const r of this.data.rows) {
      if (r.editor_overrides) edits[r._id] = r.editor_overrides;
    }
    const deleteRowIds = this.data.rows
      .filter(r => r.__deleted)
      .map(r => r._id);
    const payload = {
      action,
      admin_token: getAdminToken(),
      batch_id: id,
      reason: this.data.actionReason || '',
      new_period: this.data.overridePeriod || this.data.detail.detected_period,
      edits,
      delete_row_ids: deleteRowIds
    };
    wx.showLoading({ title: '处理中' });
    const r = await wx.cloud.callFunction({ name: 'adminReviewAutoBatch', data: payload });
    wx.hideLoading();
    if (isOk(r)) {
      wx.showToast({ title: '完成', icon: 'success' });
      this.onCloseDetail();
      this.refreshCounts();
      this.load();
    } else {
      wx.showToast({ title: r.result && r.result.error && r.result.error.message || '失败', icon: 'none' });
    }
  },

  onApprove() { this.review('approve'); },
  onEditApprove() { this.review('edit_approve'); },
  onReject() { this.review('reject'); },
  onRetry() { this.review('retry'); },
  onRollback() { this.review('rollback'); },

  onCopyUrl() {
    if (this.data.detail && this.data.detail.source_url) {
      wx.setClipboardData({ data: this.data.detail.source_url });
    }
  },

  onPreviewSource() {
    if (this.data.detail && this.data.detail.source_url) {
      wx.setClipboardData({ data: this.data.detail.source_url });
      wx.showToast({ title: '源链接已复制' });
    }
  }
});

function getAdminToken() {
  return wx.getStorageSync('admin_token') || wx.getStorageSync('adminToken') || '';
}

function isOk(r) {
  return Boolean(r && r.result && (r.result.errcode === 'OK' || r.result.ok === true));
}

function normalizeBatch(x) {
  const confidence = Number(x.confidence != null ? x.confidence : x.auto_score || 0);
  const periodText = x.detected_period_name || x.detected_period || x.period || '未识别';
  return {
    ...x,
    notice_title_text: x.notice_title || x.title || '(无标题)',
    status_text: wxs_status[x.status] || x.status || '未知',
    period_text: periodText,
    region_code_text: x.region_code || '-',
    result_count_text: numberText(x.result_count != null ? x.result_count : x.candidate_count),
    result_count_after_dedup_text: numberText(x.result_count_after_dedup != null ? x.result_count_after_dedup : x.candidate_count),
    confidence_percent: percentText(confidence),
    low_confidence_row_count_text: numberText(x.low_confidence_row_count),
    parser_text: [x.parser_type || x.parser_module || '-', x.parser_version || ''].filter(Boolean).join(' '),
    created_at_text: timeText(x.created_at),
    detected_draw_date_text: x.detected_draw_date || x.draw_date || '-',
    detected_claim_deadline_text: x.detected_claim_deadline || x.claim_deadline || '-'
  };
}

function normalizeRow(x, index) {
  const confidence = Number(x.confidence != null ? x.confidence : x.auto_score || 0);
  return {
    ...x,
    row_index_text: x.row_index != null ? x.row_index : index + 1,
    prize_level_text: x.prize_level || '-',
    prize_amount_text: x.prize_amount != null && x.prize_amount !== '' ? String(x.prize_amount) : '',
    confidence_class: confidence < 0.6 ? 'low' : '',
    confidence_percent: percentText(confidence),
    invoice_number_text: x.invoice_number_masked || x.raw_invoice_number || '-',
    invoice_amount_text: x.invoice_amount != null && x.invoice_amount !== '' ? String(x.invoice_amount) : ''
  };
}

function numberText(value) {
  if (value === null || value === undefined || value === '') return '0';
  return String(value);
}

function percentText(value) {
  const n = Number(value || 0);
  return String(Math.round(n * 100));
}

function timeText(value) {
  if (!value) return '-';
  if (typeof value === 'string') return value;
  try {
    return new Date(value).toISOString().slice(0, 19).replace('T', ' ');
  } catch (e) {
    return String(value);
  }
}

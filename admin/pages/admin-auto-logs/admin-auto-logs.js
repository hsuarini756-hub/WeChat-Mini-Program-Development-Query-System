// admin/pages/admin-auto-logs/admin-auto-logs.js
Page({
  data: {
    fnOptions: ['全部', 'scheduledCheckSources', 'fetchOfficialSource', 'detectNoticeType', 'parseNoticeContent', 'adminReviewAutoBatch', 'autoMatchPendingInvoices'],
    fnIndex: 0,
    statusOptions: ['全部', 'success', 'failed'],
    statusIndex: 0,
    logs: []
  },

  onShow() {
    this.load();
  },

  onFnChange(e) {
    this.setData({ fnIndex: parseInt(e.detail.value, 10) }, () => this.load());
  },

  onStatusChange(e) {
    this.setData({ statusIndex: parseInt(e.detail.value, 10) }, () => this.load());
  },

  onRefresh() {
    this.load();
  },

  async load() {
    const data = { admin_token: getAdminToken() };
    if (this.data.fnIndex > 0) data.function = this.data.fnOptions[this.data.fnIndex];
    if (this.data.statusIndex > 0) data.status = this.data.statusOptions[this.data.statusIndex];
    const r = await wx.cloud.callFunction({
      name: 'adminListRunLogs',
      data: Object.assign({ limit: 50 }, data)
    });
    if (isOk(r)) {
      this.setData({ logs: (r.result.data || []).map(normalizeLog) });
    }
  }
});

function getAdminToken() {
  return wx.getStorageSync('admin_token') || wx.getStorageSync('adminToken') || '';
}

function isOk(r) {
  return Boolean(r && r.result && (r.result.errcode === 'OK' || r.result.ok === true));
}

function normalizeLog(x) {
  return {
    ...x,
    run_id: x.run_id || x._id || '-',
    function: x.function || '-',
    status: x.status || '-',
    started_at: timeText(x.started_at || x.created_at),
    finished_at: x.finished_at ? timeText(x.finished_at) : '',
    duration_ms_text: String(x.duration_ms || 0),
    stats: x.stats || {}
  };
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

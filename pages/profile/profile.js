const app = getApp();

Page({
  data: {
    disclaimerText: '',
    stats: { total_prize_amount: '0.00', record_count: 0 },
    regionTotals: [],
    records: [],
    hasRegionTotals: false,
    hasPrizeRecords: false,
    hasLedgerRecords: false,
    ledgerSummary: { expense_amount: '0.00', prize_amount: '0.00', profit_amount: '0.00', ticket_count: 0, record_count: 0 },
    ledgerRecords: [],
    savingLedger: false,
    ledgerDateText: '',
    ledgerDateClass: 'date-value',
    ledgerProfitPreview: '0.00',
    ledgerProfitClass: 'profit-preview neutral',
    ledgerForm: {
      record_date: '',
      expense_amount: '',
      prize_amount: '',
      ticket_count: '',
      note: ''
    }
  },

  onLoad() {
    const today = getToday();
    this.setData({
      disclaimerText: app.globalData.disclaimerText,
      ledgerDateText: today,
      'ledgerForm.record_date': today
    });
    this.loadAll();
  },

  async loadAll() {
    await Promise.all([this.loadPrizeStats(), this.loadLedger()]);
  },

  async loadPrizeStats() {
    const local = buildPrizeStatsFromLocal();
    this.applyPrizeStats(local);
    try {
      const res = await wx.cloud.callFunction({ name: 'getUserPrizeStats', data: { pageSize: 50 } });
      const data = res.result && res.result.data;
      if (!data) return;
      this.applyPrizeStats(mergePrizeStats(data, local));
    } catch (e) {
      this.applyPrizeStats(local);
    }
  },

  applyPrizeStats(data) {
    const regionTotals = (data.region_totals || []).map(x => ({
      ...x,
      region_text: x.region_name || x.region_code || '未知地区',
      prize_amount: money(x.prize_amount)
    }));
    const records = (data.records || []).map(x => ({
      ...x,
      title_text: `${x.region_name || x.region_code || '未知地区'} ${x.period || ''}`.trim(),
      sub_text: `${x.prize_level || '未注明'} · ¥${money(x.prize_amount)} · ${x.prize_date || '未知'}`,
      prize_amount: money(x.prize_amount)
    }));
    this.setData({
      stats: {
        total_prize_amount: money(data.total_prize_amount),
        record_count: data.record_count || 0
      },
      regionTotals,
      records,
      hasRegionTotals: regionTotals.length > 0,
      hasPrizeRecords: records.length > 0
    });
  },

  async loadLedger() {
    this.applyLedger(buildLedgerStatsFromLocal());
    try {
      const res = await wx.cloud.callFunction({ name: 'getProfitLedger', data: { pageSize: 50 } });
      const data = res.result && res.result.data;
      if (!data) return;
      this.applyLedger(mergeLedgerStats(data, buildLedgerStatsFromLocal()));
    } catch (e) {
      this.applyLedger(buildLedgerStatsFromLocal());
    }
  },

  applyLedger(data) {
    const summary = data.summary || {};
    const ledgerRecords = (data.records || []).map(x => {
      const profit = Number(x.profit_amount || 0);
      return {
        ...x,
        expense_amount: money(x.expense_amount),
        prize_amount: money(x.prize_amount),
        profit_amount: money(x.profit_amount),
        profit_class: profit >= 0 ? 'record-profit profit' : 'record-profit loss'
      };
    });
    this.setData({
      ledgerSummary: {
        expense_amount: money(summary.expense_amount),
        prize_amount: money(summary.prize_amount),
        profit_amount: money(summary.profit_amount),
        ticket_count: summary.ticket_count || 0,
        record_count: summary.record_count || 0
      },
      ledgerRecords,
      hasLedgerRecords: ledgerRecords.length > 0
    });
  },

  onLedgerInput(e) {
    const key = e.currentTarget.dataset.key;
    this.setData({ [`ledgerForm.${key}`]: e.detail.value });
    setTimeout(() => this.updateLedgerPreview(), 0);
  },

  onLedgerDateChange(e) {
    const value = e.detail.value || getToday();
    this.setData({
      'ledgerForm.record_date': value,
      ledgerDateText: value,
      ledgerDateClass: value ? 'date-value' : 'date-placeholder'
    });
  },

  updateLedgerPreview() {
    const form = this.data.ledgerForm;
    const expense = Number(form.expense_amount || 0);
    const prize = Number(form.prize_amount || 0);
    const profit = prize - expense;
    this.setData({
      ledgerProfitPreview: money(profit),
      ledgerProfitClass: profit > 0 ? 'profit-preview profit' : profit < 0 ? 'profit-preview loss' : 'profit-preview neutral'
    });
  },

  async saveLedger() {
    const form = this.data.ledgerForm;
    if (!form.record_date || form.expense_amount === '' || form.prize_amount === '') {
      wx.showToast({ title: '请选择日期并填写金额', icon: 'none' });
      return;
    }
    const selected = wx.getStorageSync('selected_region') || {};
    this.setData({ savingLedger: true });
    try {
      const payload = {
        ...form,
        region_code: selected.region_code || '',
        region_name: selected.region_name || ''
      };
      const res = await wx.cloud.callFunction({
        name: 'saveProfitLedger',
        data: payload
      });
      const result = res && res.result ? res.result : {};
      if (result.errcode && result.errcode !== 'OK') throw new Error(result.errmsg || result.errcode);
      wx.showToast({ title: '已添加', icon: 'success' });
      const today = getToday();
      this.setData({
        ledgerDateText: today,
        ledgerProfitPreview: '0.00',
        ledgerProfitClass: 'profit-preview neutral',
        ledgerForm: {
          record_date: today,
          expense_amount: '',
          prize_amount: '',
          ticket_count: '',
          note: ''
        }
      });
      this.loadLedger();
    } catch (e) {
      saveLocalLedger({
        ...form,
        region_code: selected.region_code || '',
        region_name: selected.region_name || ''
      });
      wx.showToast({ title: '已保存到本地台账', icon: 'success' });
      const today = getToday();
      this.setData({
        ledgerDateText: today,
        ledgerProfitPreview: '0.00',
        ledgerProfitClass: 'profit-preview neutral',
        ledgerForm: {
          record_date: today,
          expense_amount: '',
          prize_amount: '',
          ticket_count: '',
          note: ''
        }
      });
      this.loadLedger();
    } finally {
      this.setData({ savingLedger: false });
    }
  },

  async deletePrize(e) {
    const id = e.currentTarget.dataset.id;
    const ok = await confirm('删除这条中奖记录？');
    if (!ok) return;
    try {
      if (String(id || '').indexOf('local_') === 0) {
        deleteLocalPrize(id);
      } else {
        const res = await wx.cloud.callFunction({ name: 'deletePrizeRecord', data: { id } });
        const result = res && res.result ? res.result : {};
        if (result.errcode && result.errcode !== 'OK') throw new Error(result.errmsg || result.errcode);
      }
      wx.showToast({ title: '已删除', icon: 'success' });
      this.loadPrizeStats();
    } catch (err) {
      deleteLocalPrize(id);
      wx.showToast({ title: '已从本地删除', icon: 'success' });
      this.loadPrizeStats();
    }
  },

  async deleteLedger(e) {
    const id = e.currentTarget.dataset.id;
    const ok = await confirm('删除这条利润记录？');
    if (!ok) return;
    try {
      if (String(id || '').indexOf('local_') === 0) {
        deleteLocalLedger(id);
      } else {
        const res = await wx.cloud.callFunction({ name: 'deleteProfitLedger', data: { id } });
        const result = res && res.result ? res.result : {};
        if (result.errcode && result.errcode !== 'OK') throw new Error(result.errmsg || result.errcode);
      }
      wx.showToast({ title: '已删除', icon: 'success' });
      this.loadLedger();
    } catch (err) {
      deleteLocalLedger(id);
      wx.showToast({ title: '已从本地删除', icon: 'success' });
      this.loadLedger();
    }
  }
});

function money(value) {
  const n = Number(value || 0);
  return Number.isFinite(n) ? n.toFixed(2) : '0.00';
}

function getToday() {
  return new Date().toISOString().slice(0, 10);
}

function confirm(content) {
  return new Promise(resolve => {
    wx.showModal({
      title: '确认操作',
      content,
      success: res => resolve(Boolean(res.confirm)),
      fail: () => resolve(false)
    });
  });
}

function localPrizeList() {
  return (wx.getStorageSync('local_prize_records') || []).filter(item => !item.deleted);
}

function localLedgerList() {
  return (wx.getStorageSync('local_profit_ledger_records') || []).filter(item => !item.deleted);
}

function saveLocalLedger(form) {
  const expense = Number(form.expense_amount || 0);
  const prize = Number(form.prize_amount || 0);
  const list = localLedgerList();
  list.unshift({
    id: `local_${Date.now()}_${Math.random().toString(16).slice(2)}`,
    record_date: form.record_date || getToday(),
    expense_amount: round2(expense),
    prize_amount: round2(prize),
    profit_amount: round2(prize - expense),
    ticket_count: Math.max(0, parseInt(form.ticket_count, 10) || 0),
    region_code: form.region_code || '',
    region_name: form.region_name || '',
    note: String(form.note || '').slice(0, 200),
    created_at: Date.now(),
    local_only: true
  });
  wx.setStorageSync('local_profit_ledger_records', list);
}

function deleteLocalLedger(id) {
  const list = localLedgerList().filter(item => item.id !== id);
  wx.setStorageSync('local_profit_ledger_records', list);
}

function deleteLocalPrize(id) {
  const list = localPrizeList().filter(item => item.id !== id);
  wx.setStorageSync('local_prize_records', list);
}

function buildPrizeStatsFromLocal() {
  const records = localPrizeList();
  const regionMap = {};
  records.forEach(item => {
    const code = item.region_code || 'local';
    if (!regionMap[code]) {
      regionMap[code] = {
        region_code: code,
        region_name: item.region_name || '本地记录',
        prize_amount: 0,
        record_count: 0
      };
    }
    regionMap[code].prize_amount += Number(item.prize_amount || 0);
    regionMap[code].record_count += 1;
  });
  return {
    total_prize_amount: round2(records.reduce((sum, item) => sum + Number(item.prize_amount || 0), 0)),
    record_count: records.length,
    region_totals: Object.keys(regionMap).map(key => ({
      ...regionMap[key],
      prize_amount: round2(regionMap[key].prize_amount)
    })),
    records: records.slice(0, 50)
  };
}

function buildLedgerStatsFromLocal() {
  const records = localLedgerList();
  const summary = records.reduce((acc, item) => {
    acc.expense_amount += Number(item.expense_amount || 0);
    acc.prize_amount += Number(item.prize_amount || 0);
    acc.profit_amount += Number(item.profit_amount || 0);
    acc.ticket_count += Number(item.ticket_count || 0);
    return acc;
  }, { expense_amount: 0, prize_amount: 0, profit_amount: 0, ticket_count: 0 });
  return {
    summary: {
      expense_amount: round2(summary.expense_amount),
      prize_amount: round2(summary.prize_amount),
      profit_amount: round2(summary.profit_amount),
      ticket_count: summary.ticket_count,
      record_count: records.length
    },
    records: records.slice(0, 50)
  };
}

function mergePrizeStats(remote, local) {
  const remoteRecords = remote.records || [];
  const localRecords = local.records || [];
  const records = remoteRecords.concat(localRecords);
  return {
    total_prize_amount: round2(Number(remote.total_prize_amount || 0) + Number(local.total_prize_amount || 0)),
    record_count: Number(remote.record_count || 0) + Number(local.record_count || 0),
    region_totals: mergeRegionTotals(remote.region_totals || [], local.region_totals || []),
    records
  };
}

function mergeLedgerStats(remote, local) {
  const rs = remote.summary || {};
  const ls = local.summary || {};
  return {
    summary: {
      expense_amount: round2(Number(rs.expense_amount || 0) + Number(ls.expense_amount || 0)),
      prize_amount: round2(Number(rs.prize_amount || 0) + Number(ls.prize_amount || 0)),
      profit_amount: round2(Number(rs.profit_amount || 0) + Number(ls.profit_amount || 0)),
      ticket_count: Number(rs.ticket_count || 0) + Number(ls.ticket_count || 0),
      record_count: Number(rs.record_count || 0) + Number(ls.record_count || 0)
    },
    records: (remote.records || []).concat(local.records || [])
  };
}

function mergeRegionTotals(a, b) {
  const map = {};
  a.concat(b).forEach(item => {
    const code = item.region_code || 'local';
    if (!map[code]) {
      map[code] = {
        region_code: code,
        region_name: item.region_name || '',
        prize_amount: 0,
        record_count: 0
      };
    }
    map[code].prize_amount += Number(item.prize_amount || 0);
    map[code].record_count += Number(item.record_count || 0);
    if (!map[code].region_name && item.region_name) map[code].region_name = item.region_name;
  });
  return Object.keys(map).map(key => ({
    ...map[key],
    prize_amount: round2(map[key].prize_amount)
  }));
}

function round2(value) {
  return Math.round(Number(value || 0) * 100) / 100;
}

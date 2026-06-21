const app = getApp();

const DRAW_MODE_TEXT = {
  instant: '即时开奖',
  scheduled: '定期开奖',
  hybrid: '即时 + 定期'
};

Page({
  data: {
    raw: null,
    isBatch: false,
    showSingleResult: true,
    canSavePrize: false,
    isWin: false,
    resultPanelClass: 'panel result-panel',
    resultBadge: '🧾',
    saving: false,
    savedPrize: false,
    saveButtonText: '🎉 保存到记录与台账',
    title: '查询结果',
    message: '暂无结果',
    prizeAmountText: '未知',
    drawModeText: '未知',
    periodName: '未知',
    drawDate: '未知',
    dateFrom: '未知',
    dateTo: '未知',
    invoiceDateRange: '未知',
    batchSummaryText: '',
    batchQueriedText: '',
    batchTotalPrizeText: '0.00 元',
    batchWinCount: 0,
    batchTotalPrize: 0,
    batchItems: [],
    disclaimerText: '',
    dataSourceNote: ''
  },

  onLoad() {
    const raw = wx.getStorageSync('last_query_result') || {};
    const data = raw.data || {};
    const isBatch = Boolean(data.batch);
    const batchItems = isBatch ? dedupeBatchItems(data.items || []).map(formatBatchResultItem) : [];
    const batchWinCount = batchItems.filter(item => item.is_win).length;
    const batchPendingCount = batchItems.filter(item => item.is_pending).length;
    const batchTotalPrize = batchItems.reduce((sum, item) => sum + Number(item.prize_amount || 0), 0);
    const isWin = !isBatch && raw.errcode === 'MATCH_FOUND';
    const dateFrom = data.invoice_date_from || '未知';
    const dateTo = data.invoice_date_to || '未知';
    this.setData({
      raw,
      isBatch,
      showSingleResult: !isBatch,
      canSavePrize: isWin || batchWinCount > 0,
      isWin,
      resultPanelClass: (isWin || batchWinCount > 0) ? 'panel result-panel win' : 'panel result-panel',
      resultBadge: isBatch ? '📋' : (isWin ? '🎉' : '🧾'),
      title: isBatch ? `共查询 ${batchItems.length} 条` : (data.display_title || (isWin ? '🎉 恭喜中奖！' : raw.errmsg || '🧾 查询结果')),
      message: isBatch ? batchMessage(batchWinCount, batchPendingCount, data.deduped_count) : (data.display_message || raw.errmsg || '查询结果仅供参考'),
      prizeAmountText: data.prize_amount_text || (data.prize_amount != null ? `${Number(data.prize_amount).toFixed(2)} 元` : '未知'),
      drawModeText: DRAW_MODE_TEXT[data.draw_mode] || '未知',
      periodName: data.period_name || data.period || '未知',
      drawDate: data.draw_date || '未知',
      dateFrom,
      dateTo,
      invoiceDateRange: `${dateFrom} 至 ${dateTo}`,
      batchSummaryText: isBatch ? `命中 ${batchWinCount} 条，待核对 ${batchPendingCount} 条` : '',
      batchQueriedText: isBatch ? `共查询 ${batchItems.length} 条` : '',
      batchTotalPrizeText: formatCurrency(batchTotalPrize),
      batchWinCount,
      batchTotalPrize,
      saveButtonText: isBatch ? `🎉 保存 ${batchWinCount} 条中奖到台账` : '🎉 保存到记录与台账',
      batchItems,
      disclaimerText: data.disclaimer_text || app.globalData.disclaimerText,
      dataSourceNote: data.data_source_note || app.globalData.dataSourceNote
    });
  },

  async savePrize() {
    const data = this.data.raw && this.data.raw.data;
    if (!data || this.data.savedPrize) return;
    this.setData({ saving: true });
    try {
      if (this.data.isBatch) {
        await this.saveBatchPrizeRecords();
      } else {
        await this.saveSinglePrizeRecord(data);
      }
      this.setData({
        savedPrize: true,
        canSavePrize: false,
        saveButtonText: '✅ 已保存'
      });
      wx.showToast({ title: '已保存到台账', icon: 'success' });
    } catch (e) {
      wx.showToast({ title: (e && e.message) || '保存失败', icon: 'none' });
    } finally {
      this.setData({ saving: false });
    }
  },

  async saveSinglePrizeRecord(data) {
    const prizeDate = new Date().toISOString().slice(0, 10);
    const prizePayload = {
      region_code: data.region_code,
      region_name: data.region_name,
      period: data.period,
      invoice_number: data.queried_invoice_number || '',
      prize_level: data.prize_level,
      prize_amount: data.prize_amount,
      prize_date: prizeDate,
      source_type: 'manual_save'
    };
    const ledgerPayload = {
      record_date: prizeDate,
      expense_amount: 0,
      prize_amount: Number(data.prize_amount || 0),
      ticket_count: 1,
      region_code: data.region_code,
      region_name: data.region_name,
      note: '中奖结果自动记入'
    };
    await savePrizeRecordWithFallback(prizePayload);
    await saveLedgerWithFallback(ledgerPayload);
  },

  async saveBatchPrizeRecords() {
    const prizeDate = new Date().toISOString().slice(0, 10);
    const wins = this.data.batchItems.filter(item => item.is_win);
    for (const item of wins) {
      const rawData = item.raw && item.raw.data ? item.raw.data : {};
      await savePrizeRecordWithFallback({
        region_code: rawData.region_code,
        region_name: rawData.region_name,
        period: rawData.period,
        invoice_number: item.invoice_number || '',
        prize_level: rawData.prize_level,
        prize_amount: rawData.prize_amount,
        prize_date: prizeDate,
        source_type: 'manual_batch_save'
      });
    }
    await saveLedgerWithFallback({
      record_date: prizeDate,
      expense_amount: 0,
      prize_amount: this.data.batchTotalPrize,
      ticket_count: this.data.batchItems.length,
      region_code: (wins[0] && wins[0].raw && wins[0].raw.data && wins[0].raw.data.region_code) || '',
      region_name: (wins[0] && wins[0].raw && wins[0].raw.data && wins[0].raw.data.region_name) || '',
      note: `批量查询命中 ${wins.length} 条，自动记入`
    });
  },

  goHome() {
    const pages = getCurrentPages();
    if (pages.length > 1) {
      wx.navigateBack({ delta: 1 });
    } else {
      wx.redirectTo({ url: '/pages/index/index' });
    }
  },

  goProfile() {
    wx.redirectTo({ url: '/pages/profile/profile' });
  }
});

function batchMessage(winCount, pendingCount, dedupedCount) {
  const parts = ['查询结果已按发票号码去重'];
  if (winCount > 0) parts.push(`命中 ${winCount} 条`);
  if (pendingCount > 0) parts.push(`待核对 ${pendingCount} 条`);
  if (dedupedCount > 0) parts.push(`去除重复 ${dedupedCount} 条`);
  return parts.join('，');
}

function formatBatchResultItem(item, index) {
  const isWin = Boolean(item.is_win);
  const isPending = Boolean(item.is_pending);
  const rawData = item.raw && item.raw.data ? item.raw.data : {};
  const prizeAmount = isWin ? Number(rawData.prize_amount || 0) : 0;
  return {
    ...item,
    row_number: index + 1,
    status_text: isWin ? '恭喜中奖' : (isPending ? '待核对' : '未命中'),
    prize_amount: prizeAmount,
    prize_text: isWin ? formatCurrency(prizeAmount) : (isPending ? '待核对' : '没中奖'),
    status_class: isWin ? 'batch-status win' : (isPending ? 'batch-status pending' : 'batch-status normal')
  };
}

function formatCurrency(amount) {
  const n = Number(amount || 0);
  if (!Number.isFinite(n)) return '0.00 元';
  return `${n.toFixed(2)} 元`;
}

function dedupeBatchItems(items) {
  const seen = {};
  const out = [];
  (items || []).forEach(item => {
    const key = item.result_key || normalizeInvoiceKey(item.invoice_number);
    if (!key || seen[key]) return;
    seen[key] = true;
    out.push(item);
  });
  return out;
}

async function callRequired(options) {
  const res = await wx.cloud.callFunction(options);
  const result = res && res.result ? res.result : {};
  if (result.errcode && result.errcode !== 'OK') {
    throw new Error(result.errmsg || result.errcode || '保存失败');
  }
  return result;
}

async function savePrizeRecordWithFallback(data) {
  try {
    return await callRequired({ name: 'savePrizeRecord', data });
  } catch (e) {
    saveLocalPrizeRecord(data);
    return { errcode: 'OK', local_only: true };
  }
}

async function saveLedgerWithFallback(data) {
  try {
    return await callRequired({ name: 'saveProfitLedger', data });
  } catch (e) {
    saveLocalLedgerRecord(data);
    return { errcode: 'OK', local_only: true };
  }
}

function saveLocalPrizeRecord(data) {
  const list = (wx.getStorageSync('local_prize_records') || []).filter(item => !item.deleted);
  list.unshift({
    id: `local_${Date.now()}_${Math.random().toString(16).slice(2)}`,
    region_code: data.region_code || '',
    region_name: data.region_name || '',
    period: data.period || '',
    invoice_number_masked: maskInvoiceNumber(data.invoice_number || ''),
    prize_level: data.prize_level || '未注明',
    prize_amount: Number(data.prize_amount || 0),
    prize_date: data.prize_date || new Date().toISOString().slice(0, 10),
    source_type: data.source_type || 'local',
    local_only: true,
    created_at: Date.now()
  });
  wx.setStorageSync('local_prize_records', list);
}

function saveLocalLedgerRecord(data) {
  const expense = Number(data.expense_amount || 0);
  const prize = Number(data.prize_amount || 0);
  const list = (wx.getStorageSync('local_profit_ledger_records') || []).filter(item => !item.deleted);
  list.unshift({
    id: `local_${Date.now()}_${Math.random().toString(16).slice(2)}`,
    record_date: data.record_date || new Date().toISOString().slice(0, 10),
    expense_amount: round2(expense),
    prize_amount: round2(prize),
    profit_amount: round2(prize - expense),
    ticket_count: Math.max(0, parseInt(data.ticket_count, 10) || 0),
    region_code: data.region_code || '',
    region_name: data.region_name || '',
    note: data.note || '',
    local_only: true,
    created_at: Date.now()
  });
  wx.setStorageSync('local_profit_ledger_records', list);
}

function round2(value) {
  return Math.round(Number(value || 0) * 100) / 100;
}

function normalizeInvoiceKey(value) {
  return String(value || '')
    .trim()
    .toUpperCase()
    .replace(/[\s\-–—，,、_]+/g, '');
}

function maskInvoiceNumber(value) {
  const text = String(value || '').trim();
  if (!text) return '';
  if (text.length <= 4) return text;
  if (text.length <= 8) return `${text.slice(0, 2)}****${text.slice(-2)}`;
  return `${text.slice(0, 2)}****${text.slice(-4)}`;
}

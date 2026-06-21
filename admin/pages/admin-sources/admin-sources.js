// admin/pages/admin-sources/admin-sources.js
const CLOUD_NAME = 'invoiceDb';

const COLLECTION = 'official_sources';

const DEFAULT_PARSERS = [
  'generic_html',
  'generic_pdf',
  'generic_excel',
  'generic_csv',
  'generic_word',
  'custom_region_parser',
  'manual_only'
];
const DEFAULT_FREQS = ['daily', 'weekly_1', 'weekly_3', 'monthly_1', 'quarterly_1'];
const VERIFY_STATUSES = ['pending', 'verified', 'rejected', 'unstable', 'captcha_required', 'login_required'];

Page({
  data: {
    sources: [],
    filteredSources: [],
    filterRegion: '',
    editing: null,
    parserOptions: DEFAULT_PARSERS,
    parserIndex: 0,
    freqOptions: DEFAULT_FREQS,
    freqIndex: 0,
    verifyOptions: VERIFY_STATUSES,
    verifyIndex: 0,
    currentParser: DEFAULT_PARSERS[0],
    currentFreq: DEFAULT_FREQS[0],
    currentVerify: VERIFY_STATUSES[0],
    editingTitle: ''
  },

  onShow() {
    this.load();
  },

  async load() {
    wx.cloud.callFunction({
      name: 'adminListSources',
      data: { admin_token: getAdminToken() }
    }).then(r => {
      if (isOk(r)) {
        this.setData({ sources: (r.result.data || []).map(normalizeSource) }, () => this.applyFilter());
      } else {
        wx.showToast({ title: '加载失败', icon: 'none' });
      }
    });
  },

  onRefresh() {
    this.load();
  },

  onFilterRegion(e) {
    this.setData({ filterRegion: e.currentTarget.dataset.region }, () => this.applyFilter());
  },

  applyFilter() {
    const { sources, filterRegion } = this.data;
    const filtered = filterRegion
      ? sources.filter(s => s.region_code === filterRegion)
      : sources;
    this.setData({ filteredSources: filtered });
  },

  onCreate() {
    this.setData({
      editing: {
        _id: '',
        name: '',
        region_code: '',
        source_url: '',
        list_url: '',
        parser_type: 'generic_html',
        check_frequency: 'daily',
        verify_status: 'pending',
        keywordsStr: '有奖发票,开奖',
        exclude_keywordsStr: '暂停,停止'
      },
      parserIndex: 0,
      freqIndex: 0,
      verifyIndex: 0,
      currentParser: DEFAULT_PARSERS[0],
      currentFreq: DEFAULT_FREQS[0],
      currentVerify: VERIFY_STATUSES[0],
      editingTitle: '新建来源'
    });
  },

  onEditInput(e) {
    const key = e.currentTarget.dataset.key;
    this.setData({ ['editing.' + key]: e.detail.value });
  },

  onParserChange(e) {
    const idx = parseInt(e.detail.value, 10);
    this.setData({
      parserIndex: idx,
      currentParser: DEFAULT_PARSERS[idx],
      ['editing.parser_type']: DEFAULT_PARSERS[idx]
    });
  },

  onFreqChange(e) {
    const idx = parseInt(e.detail.value, 10);
    this.setData({
      freqIndex: idx,
      currentFreq: DEFAULT_FREQS[idx],
      ['editing.check_frequency']: DEFAULT_FREQS[idx]
    });
  },

  onVerifyChange(e) {
    const idx = parseInt(e.detail.value, 10);
    this.setData({
      verifyIndex: idx,
      currentVerify: VERIFY_STATUSES[idx],
      ['editing.verify_status']: VERIFY_STATUSES[idx]
    });
  },

  async onSave() {
    const e = this.data.editing;
    const sourceName = e.name || e.source_name;
    const sourceUrl = e.source_url || e.url;
    if (!sourceName || !e.region_code || !sourceUrl) {
      wx.showToast({ title: '请填写名称/地区/来源 URL', icon: 'none' });
      return;
    }
    const payload = {
      admin_token: getAdminToken(),
      source_id: e._id || undefined,
      source_name: sourceName,
      region_code: e.region_code,
      url: sourceUrl,
      parser_module: e.parser_type || e.parser_module,
      check_frequency: e.check_frequency,
      verify_status: e.verify_status || 'pending',
      enabled: e.enabled === true,
      auto_import_enabled: false, // 管理员手动开
      keywords: (e.keywordsStr || '').split(/[,，]/).map(s => s.trim()).filter(Boolean),
      exclude_keywords: (e.exclude_keywordsStr || '').split(/[,，]/).map(s => s.trim()).filter(Boolean)
    };
    try {
      const r = await wx.cloud.callFunction({
        name: 'adminUpdateSource',
        data: payload
      });
      if (isOk(r)) {
        wx.showToast({ title: '已保存', icon: 'success' });
        this.setData({ editing: null }, () => this.load());
      } else {
        wx.showToast({ title: r.result && r.result.errmsg || '保存失败', icon: 'none' });
      }
    } catch (err) {
      wx.showToast({ title: err.message || '保存失败', icon: 'none' });
    }
  },

  onCancelEdit() {
    this.setData({ editing: null });
  },

  async onAction(e) {
    const { id, action } = e.currentTarget.dataset;
    if (action === 'toggle') {
      const item = this.data.sources.find(s => s._id === id);
      if (!item) return;
      if (!item.enabled && item.verify_status !== 'verified') {
        wx.showToast({ title: '启用前请先复核来源', icon: 'none' });
        return;
      }
      await wx.cloud.callFunction({
        name: 'adminUpdateSource',
        data: { admin_token: getAdminToken(), source_id: id, enabled: !item.enabled }
      });
      this.load();
    } else if (action === 'trigger') {
      wx.showLoading({ title: '巡检中' });
      const r = await wx.cloud.callFunction({ name: 'fetchOfficialSource', data: { admin_token: getAdminToken(), source_id: id } });
      wx.hideLoading();
      const ok = r && r.result && r.result.ok;
      wx.showToast({ title: ok ? '已完成' : '失败', icon: 'none' });
      this.load();
    } else if (action === 'edit') {
      const item = this.data.sources.find(s => s._id === id);
      if (item) {
        const keywordsStr = (item.keywords || []).join(',');
        const exclude_keywordsStr = (item.exclude_keywords || []).join(',');
        this.setData({
          editing: { ...item, keywordsStr, exclude_keywordsStr },
          parserIndex: Math.max(0, DEFAULT_PARSERS.indexOf(item.parser_type || item.parser_module)),
          freqIndex: Math.max(0, DEFAULT_FREQS.indexOf(item.check_frequency)),
          verifyIndex: Math.max(0, VERIFY_STATUSES.indexOf(item.verify_status || 'pending')),
          currentParser: DEFAULT_PARSERS[Math.max(0, DEFAULT_PARSERS.indexOf(item.parser_type || item.parser_module))],
          currentFreq: DEFAULT_FREQS[Math.max(0, DEFAULT_FREQS.indexOf(item.check_frequency))],
          currentVerify: VERIFY_STATUSES[Math.max(0, VERIFY_STATUSES.indexOf(item.verify_status || 'pending'))],
          editingTitle: '编辑来源'
        });
      }
    } else if (action === 'delete') {
      const ok2 = await new Promise(r => wx.showModal({ title: '确认删除', content: '该来源将停用并归档', success: r })).then(m => m.confirm);
      if (!ok2) return;
      await wx.cloud.callFunction({ name: 'adminDeleteSource', data: { admin_token: getAdminToken(), source_id: id } });
      this.load();
    }
  }
});

function getAdminToken() {
  return wx.getStorageSync('admin_token') || wx.getStorageSync('adminToken') || '';
}

function isOk(r) {
  return Boolean(r && r.result && (r.result.errcode === 'OK' || r.result.ok === true));
}

function normalizeSource(x) {
  const enabled = x.enabled === true;
  return {
    ...x,
    name: x.name || x.source_name || '未命名来源',
    parser_type: x.parser_type || x.parser_module || 'generic_html',
    source_url: x.source_url || x.url || '',
    region_code_text: x.region_code || '-',
    parser_type_text: x.parser_type || x.parser_module || 'generic_html',
    check_frequency_text: x.check_frequency || 'daily',
    last_success_at_text: x.last_success_at ? timeText(x.last_success_at) : '从未',
    enabled_class: enabled ? 'ok' : 'off',
    enabled_text: enabled ? '启用' : '停用',
    toggle_text: enabled ? '停用' : '启用'
  };
}

function timeText(value) {
  if (!value) return '从未';
  if (typeof value === 'string') return value;
  try {
    return new Date(value).toISOString().slice(0, 19).replace('T', ' ');
  } catch (e) {
    return String(value);
  }
}

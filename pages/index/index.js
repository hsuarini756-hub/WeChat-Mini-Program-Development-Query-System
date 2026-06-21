const app = getApp();
const { parseInvoice } = require('../../utils/invoiceParser');
const { DRAW_NOTICE_TEMPLATE_ID } = require('../../utils/subscriptionConfig');
const { SCHEDULED_FALLBACK, LOCAL_PERIODS_BY_REGION } = require('./scheduledData.generated');

const CACHE_TTL = 10 * 60 * 1000;
const LINK_QUERY_CONFIG = {
  '530100': {
    region_name: '昆明市',
    short_name: '昆明',
    title: '昆明有奖发票开奖查询',
    support_text: '支持第1期到第2期历史数据查询',
    query_url: 'http://app.kmgxgz.cn/nexus-cs/winning-invoice/term2/',
    helper_text: '复制后在微信或浏览器打开，按页面提示查询开奖结果。',
    periods: [
      {
        period: 'kunming-2026-term2',
        period_name: '第2期（6月5日）',
        date_from: '4月1日',
        date_to: '5月31日',
        draw_date: '6月5日',
        range_text: '4月1日-5月31日',
        picker_text: '第2期（6月5日）｜4月1日-5月31日',
        query_url: 'http://app.kmgxgz.cn/nexus-cs/winning-invoice/term2/'
      },
      {
        period: 'kunming-2026-term1',
        period_name: '第1期',
        date_from: '未知',
        date_to: '未知',
        draw_date: '未知',
        range_text: '未知',
        picker_text: '第1期｜日期未知',
        query_url: 'http://app.kmgxgz.cn/nexus-cs/winning-invoice/term1/'
      }
    ]
  },
  '630100': {
    region_name: '西宁市',
    short_name: '西宁',
    title: '西宁有奖发票开奖查询',
    support_text: '使用已整理的西宁查询入口',
    query_url: 'http://m.xn.bendibao.com/mtools/search/?id=1356',
    helper_text: '复制后在微信或浏览器打开，按页面提示查询开奖结果。',
    periods: [
      {
        period: 'xining-latest',
        period_name: '最新查询入口',
        date_from: '未知',
        date_to: '未知',
        draw_date: '未知',
        range_text: '未知',
        picker_text: '最新查询入口｜日期未知',
        query_url: 'http://m.xn.bendibao.com/mtools/search/?id=1356'
      }
    ]
  },
  '650100': {
    region_name: '乌鲁木齐市',
    short_name: '乌鲁木齐',
    title: '乌鲁木齐有奖发票开奖查询',
    support_text: '使用已整理的乌鲁木齐查询入口',
    query_url: 'https://www.kdocs.cn/etapps/query/q/Qh1JQen2',
    helper_text: '复制后在微信或浏览器打开，按页面提示查询开奖结果。',
    periods: [
      {
        period: 'urumqi-latest',
        period_name: '最新查询入口',
        date_from: '未知',
        date_to: '未知',
        draw_date: '未知',
        range_text: '未知',
        picker_text: '最新查询入口｜日期未知',
        query_url: 'https://www.kdocs.cn/etapps/query/q/Qh1JQen2'
      }
    ]
  }
};

Page({
  data: {
    loading: false,
    showAssist: false,
    assistToggleText: '展开',
    disclaimerText: '',
    dataSourceNote: '',
    selectedRegionName: '请选择地区',
    selectedRegionHint: '可搜索城市或省份名称',
    selectedRegionAction: '选择',
    selectedRegionClass: 'region-picker',
    queryPanelTitle: '🔎 发票号码查询',
    queryPanelSub: '选地区后直接输入号码，未选期次时默认最新整理期次',
    querySafeBadge: '本地辅助',
    periodLoading: false,
    periodPickerDisabled: true,
    periodPickerClass: 'period-picker disabled',
    periodPickerRange: [],
    periodIndex: 0,
    periods: [],
    selectedPeriodText: '选择地区后自动加载',
    selectedPeriodHint: '默认使用最新期次',
    showSubscribeCard: false,
    subscribeLoading: false,
    subscribeTitle: '🔔 开奖提醒',
    subscribeHint: '选择地区和期次后，可订阅名单更新提醒。',
    subscribeButtonText: '提醒我',
    queryMode: 'invoice',
    showInvoiceQuery: true,
    showPhoneQuery: false,
    showLinkQuery: false,
    showNameField: true,
    nameInitialRequired: false,
    phonePrefixLength: 3,
    phoneSuffixLength: 4,
    phonePrefixLabel: '手机号前三位',
    phoneSuffixLabel: '手机号后四位',
    cityQueryClass: 'city-query-card invoice',
    invoicePlaceholder: '发票号码',
    invoiceTextareaClass: 'input invoice-number-input',
    invoiceInputHintClass: 'invoice-input-hint',
    invoiceInputHint: '多条发票号码请用换行隔开。',
    hasDuplicateInvoices: false,
    duplicateInvoiceText: '',
    submitText: '🔎 查询结果',
    linkQueryTitle: '',
    linkQuerySupportText: '',
    linkNoticeTitle: '',
    linkNoticeDesc: '',
    linkPeriodDateText: '',
    linkDrawDateText: '',
    linkUrl: '',
    linkCopyText: '🔗 复制查询链接',
    linkHelperText: '',
    scheduledLoading: false,
    scheduledTab: 'upcoming',
    scheduledUpcomingTabClass: 'scheduled-tab active',
    scheduledDrawnTabClass: 'scheduled-tab',
    scheduledTotalText: '正在整理定期开奖城市',
    scheduledRemainingText: '剩余 0 期',
    scheduledUpcomingCountText: '0 期待开奖',
    scheduledDrawnCountText: '0 期已开奖',
    scheduledEmptyText: '正在整理定期开奖城市',
    scheduledHasList: false,
    scheduledShowEmpty: false,
    scheduledShowList: false,
    scheduledUpcoming: [],
    scheduledDrawn: [],
    scheduledCurrentList: [],
    scheduledCurrentGroups: [],
    scheduledGroupCollapse: {
      upcoming: {},
      drawn: {}
    },
    form: {
      region_code: '',
      period: '',
      invoice_code: '',
      invoice_number: '',
      invoice_date: '',
      invoice_amount: '',
      check_code_last6: '',
      phone_prefix3: '',
      phone_suffix4: '',
      name_initial: ''
    }
  },

  onLoad(options) {
    this.applyRouteSelection(options || {});
    this.setData({
      disclaimerText: app.globalData.disclaimerText,
      dataSourceNote: app.globalData.dataSourceNote
    });
    this.loadScheduledCities();
  },

  applyRouteSelection(options) {
    const regionCode = String(options.region_code || '').replace(/\D/g, '').slice(0, 6);
    if (!/^\d{6}$/.test(regionCode)) return;
    const period = safeDecodeURIComponent(options.period || '');
    const region = findRegionByCode(regionCode) || {};
    wx.setStorageSync('selected_region', {
      region_code: regionCode,
      region_name: region.region_name || region.short_name || '已订阅地区',
      short_name: region.short_name || region.region_name || '',
      query_method: region.query_method || '',
      draw_mode: region.draw_mode || '',
      preferred_period: period
    });
  },

  onShow() {
    this.loadSelectedRegion();
  },

  loadSelectedRegion() {
    const selected = wx.getStorageSync('selected_region') || {};
    if (!selected.region_code) {
      this.setData({
        selectedRegionName: '请选择地区',
        selectedRegionHint: '可搜索城市或省份名称',
        selectedRegionAction: '选择',
        selectedRegionClass: 'region-picker',
        'form.region_code': '',
        'form.period': '',
        periodPickerDisabled: true,
        periodPickerClass: 'period-picker disabled',
        periodPickerRange: [],
        periods: [],
        periodIndex: 0,
        selectedPeriodText: '选择地区后自动加载',
        selectedPeriodHint: '默认使用最新期次',
        ...subscribeStateFromSelection(null, null),
        ...queryModeState('', {})
      });
      return;
    }

    const changed = selected.region_code !== this.data.form.region_code;
    this.setData({
      selectedRegionName: selected.region_name || selected.short_name || '已选择地区',
      selectedRegionHint: '点击可更换地区',
      selectedRegionAction: '更换',
      selectedRegionClass: 'region-picker selected',
      'form.region_code': selected.region_code,
      ...subscribeStateFromSelection(selected, this.data.periods[this.data.periodIndex])
    });
    if (changed) {
      this.setData(queryModeState(selected.region_name || selected.short_name, selected));
      this.loadPeriods(selected.region_code, selected.preferred_period || selected.period || '');
      this.loadRegionQueryRule(selected.region_code);
    }
  },

  onInput(e) {
    const key = e.currentTarget.dataset.key;
    let value = e.detail.value;
    if (key === 'invoice_number') {
      const parsed = parseInvoiceNumbers(value);
      const numbers = parsed.unique;
      const hasDuplicates = parsed.duplicates.length > 0;
      this.setData({
        [`form.${key}`]: value,
        invoiceTextareaClass: value ? 'input invoice-number-input expanded' : 'input invoice-number-input',
        invoiceInputHintClass: hasDuplicates ? 'invoice-input-hint error' : 'invoice-input-hint',
        invoiceInputHint: hasDuplicates ? `有重复：${parsed.duplicates.join('、')}，查询时会自动去重。` : (numbers.length > 1 ? `已识别 ${numbers.length} 条发票号码，将逐条查询。` : '多条发票号码请用换行隔开。'),
        hasDuplicateInvoices: hasDuplicates,
        duplicateInvoiceText: parsed.duplicates.join('、')
      });
      return;
    }
    if (key === 'phone_prefix3' || key === 'phone_suffix4') {
      value = digits(value);
    }
    if (key === 'name_initial') {
      value = normalizeNameInput(value);
    }
    this.setData({ [`form.${key}`]: value });
  },

  onNameInitialInput(e) {
    this.setData({ 'form.name_initial': normalizeNameInput(e.detail.value) });
  },

  onPeriodChange(e) {
    const index = Number(e.detail.value || 0);
    const period = this.data.periods[index];
    if (!period) return;
    this.setData({
      periodIndex: index,
      'form.period': period.period,
      selectedPeriodText: period.period_name,
      selectedPeriodHint: period.hint_text,
      ...subscribeStateFromSelection({
        region_code: this.data.form.region_code,
        region_name: this.data.selectedRegionName
      }, period),
      ...periodQueryModeState(this.data.selectedRegionName, period),
      ...linkQueryStateFromPeriod(this.data.form.region_code, period)
    });
  },

  async loadPeriods(regionCode, preferredPeriod) {
    if (!regionCode) return;
    const localPeriods = localPeriodList(regionCode);
    const cachedPeriods = getFreshCache(`periods_cache_${regionCode}`);
    const instantPeriods = Array.isArray(cachedPeriods && cachedPeriods.list) && cachedPeriods.list.length
      ? cachedPeriods.list
      : localPeriods;
    this.setData({
      periodLoading: true,
      ...(instantPeriods.length
        ? periodStateFromList(instantPeriods, preferredPeriod, regionCode)
        : {
            periodPickerDisabled: true,
            periodPickerClass: 'period-picker disabled',
            selectedPeriodText: '正在加载期次',
            selectedPeriodHint: '请稍候'
          })
    });

    let subscribed = false;
    try {
      const res = await wx.cloud.callFunction({
        name: 'getRegionPeriods',
        data: { region_code: regionCode }
      });
      const list = res && res.result && res.result.data && res.result.data.list;
      const periods = Array.isArray(list) ? list.map(formatPeriodForPage) : [];
      if (!periods.length) {
        this.setData(instantPeriods.length
          ? { periodLoading: false, ...periodStateFromList(instantPeriods, preferredPeriod, regionCode) }
          : {
              periodLoading: false,
              periodPickerDisabled: true,
              periodPickerClass: 'period-picker disabled',
              periodPickerRange: [],
              periods: [],
              periodIndex: 0,
              'form.period': '',
              selectedPeriodText: '默认最新期次',
              selectedPeriodHint: '暂未获取到可选期次'
            });
        return;
      }
      setCache(`periods_cache_${regionCode}`, { list: periods });

      this.setData({
        periodLoading: false,
        ...periodStateFromList(periods, preferredPeriod, regionCode)
      });
    } catch (e) {
      this.setData(instantPeriods.length
        ? { periodLoading: false, ...periodStateFromList(instantPeriods, preferredPeriod, regionCode) }
        : {
            periodLoading: false,
            periodPickerDisabled: true,
            periodPickerClass: 'period-picker disabled',
            periodPickerRange: [],
            periods: [],
            periodIndex: 0,
            'form.period': '',
            selectedPeriodText: '默认最新期次',
            selectedPeriodHint: '期次列表暂不可用'
          });
    }
  },

  toggleAssist() {
    const showAssist = !this.data.showAssist;
    this.setData({
      showAssist,
      assistToggleText: showAssist ? '收起' : '展开'
    });
  },

  goRegions() {
    wx.navigateTo({ url: '/pages/regions/regions' });
  },

  async loadRegionQueryRule(regionCode, localRule) {
    if (!regionCode) {
      this.setData(queryModeState('', {}));
      return;
    }

    if (localRule) {
      this.setData({
        ...queryModeState(this.data.selectedRegionName, localRule),
        ...currentPeriodQueryModeState(this.data)
      });
      return;
    }

    const cached = getFreshCache(`region_detail_cache_${regionCode}`);
    if (cached && cached.rule) {
      this.setData({
        ...queryModeState(cached.region_name || this.data.selectedRegionName, { region_code: regionCode, ...cached.rule }),
        ...currentPeriodQueryModeState(this.data)
      });
    }

    try {
      const res = await wx.cloud.callFunction({
        name: 'getRegionDetail',
        data: { region_code: regionCode }
      });
      const data = res && res.result && res.result.data ? res.result.data : {};
      if (data && data.rule) setCache(`region_detail_cache_${regionCode}`, data);
      this.setData({
        ...queryModeState(data.region_name || this.data.selectedRegionName, { region_code: regionCode, ...(data.rule || {}) }),
        ...currentPeriodQueryModeState(this.data)
      });
    } catch (e) {
      if (!cached) {
        this.setData({
          ...queryModeState(this.data.selectedRegionName, {}),
          ...currentPeriodQueryModeState(this.data)
        });
      }
    }
  },

  async loadScheduledCities() {
    const localScheduled = localScheduledPayload();
    const cachedScheduled = getFreshCache('scheduled_cities_cache');
    const instantScheduled = cachedScheduled && hasScheduledList(cachedScheduled)
      ? mergeScheduledPayload(localScheduled, cachedScheduled)
      : localScheduled;
    this.setData({
      scheduledLoading: true,
      ...scheduledStateFromPayload(instantScheduled, this.data.scheduledTab, this.data.scheduledGroupCollapse),
      scheduledEmptyText: '正在整理定期开奖城市'
    });

    try {
      const res = await wx.cloud.callFunction({
        name: 'getScheduledCities',
        data: { limit: 30 }
      });
      const data = res && res.result && res.result.data ? res.result.data : {};
      const payload = hasScheduledList(data)
        ? mergeScheduledPayload(localScheduled, data)
        : localScheduled;
      setCache('scheduled_cities_cache', payload);
      this.setData({ scheduledLoading: false, ...scheduledStateFromPayload(payload, this.data.scheduledTab, this.data.scheduledGroupCollapse) });
    } catch (e) {
      this.setData({
        scheduledLoading: false,
        ...scheduledStateFromPayload(localScheduled, this.data.scheduledTab, this.data.scheduledGroupCollapse)
      });
    }
  },

  switchScheduledTab(e) {
    const tab = e.currentTarget.dataset.tab === 'drawn' ? 'drawn' : 'upcoming';
    const currentList = tab === 'drawn' ? this.data.scheduledDrawn : this.data.scheduledUpcoming;
    const collapsed = (this.data.scheduledGroupCollapse && this.data.scheduledGroupCollapse[tab]) || {};
    this.setData({
      scheduledTab: tab,
      scheduledUpcomingTabClass: tab === 'upcoming' ? 'scheduled-tab active' : 'scheduled-tab',
      scheduledDrawnTabClass: tab === 'drawn' ? 'scheduled-tab active' : 'scheduled-tab',
      scheduledCurrentList: currentList,
      scheduledCurrentGroups: buildScheduledGroups(currentList, collapsed),
      scheduledHasList: currentList.length > 0,
      scheduledShowEmpty: currentList.length === 0,
      scheduledShowList: currentList.length > 0,
      scheduledEmptyText: emptyScheduledText(tab)
    });
  },

  toggleScheduledGroup(e) {
    const key = String((e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.key) || '');
    if (!key) return;
    const tab = this.data.scheduledTab === 'drawn' ? 'drawn' : 'upcoming';
    const groupCollapse = this.data.scheduledGroupCollapse || { upcoming: {}, drawn: {} };
    const tabCollapse = { ...(groupCollapse[tab] || {}) };
    tabCollapse[key] = !tabCollapse[key];
    const nextCollapse = {
      ...groupCollapse,
      [tab]: tabCollapse
    };
    this.setData({
      scheduledGroupCollapse: nextCollapse,
      scheduledCurrentGroups: buildScheduledGroups(this.data.scheduledCurrentList, tabCollapse)
    });
  },

  chooseScheduledCity(e) {
    const code = e.currentTarget.dataset.code;
    const period = e.currentTarget.dataset.period || '';
    const item = this.findScheduledItem(code, period);
    if (!item) return;

    wx.setStorageSync('selected_region', {
      region_code: item.region_code,
      region_name: item.region_name,
      short_name: item.short_name,
      draw_mode: item.draw_mode || '',
      query_method: item.query_method || '',
      special_match_enabled: Boolean(item.special_match_enabled),
      requires_phone_fragment: Boolean(item.requires_phone_fragment),
      requires_name_initial: Boolean(item.requires_name_initial),
      phone_prefix_length: item.phone_prefix_length || 3,
      phone_suffix_length: item.phone_suffix_length || 4,
      preferred_period: item.period || ''
    });

    this.setData({
      selectedRegionName: item.region_name || item.short_name || '已选择地区',
      selectedRegionHint: '已从定期开奖城市带入',
      selectedRegionAction: '更换',
      selectedRegionClass: 'region-picker selected',
      'form.region_code': item.region_code,
      'form.period': item.period || '',
      ...subscribeStateFromSelection(item, item),
      ...queryModeState(item.region_name || item.short_name, item)
    });
    this.loadPeriods(item.region_code, item.period);
    wx.pageScrollTo({ scrollTop: 0, duration: 240 });
    wx.showToast({ title: '已带入查询区', icon: 'none' });
  },

  findScheduledItem(code, period) {
    return this.data.scheduledUpcoming
      .concat(this.data.scheduledDrawn)
      .find(item => item.region_code === code && (!period || item.period === period));
  },

  onScheduledAction(e) {
    const code = e.currentTarget.dataset.code;
    const period = e.currentTarget.dataset.period || '';
    const item = this.findScheduledItem(code, period);
    if (!item) return;
    if (item.is_upcoming) {
      this.subscribeDrawNotice(item);
      return;
    }
    this.chooseScheduledCity(e);
  },

  onSubscribeCurrentPeriod() {
    const period = this.data.periods[this.data.periodIndex] || {};
    this.subscribeDrawNotice({
      region_code: this.data.form.region_code,
      region_name: this.data.selectedRegionName,
      short_name: this.data.selectedRegionName,
      period: this.data.form.period || period.period || '',
      period_name: period.period_name || this.data.selectedPeriodText,
      draw_date: period.draw_date || ''
    });
  },

  async subscribeDrawNotice(item) {
    if (this.data.subscribeLoading) return;
    const regionCode = item && item.region_code;
    if (!regionCode) {
      wx.showToast({ title: '请先选择地区', icon: 'none' });
      return;
    }
    if (hasSubscribedNotice(regionCode, item.period || '')) {
      wx.showToast({ title: '已开启提醒', icon: 'none' });
      return;
    }
    const templateId = String(DRAW_NOTICE_TEMPLATE_ID || '').trim();
    if (!templateId) {
      wx.showModal({
        title: '先配置提醒模板',
        content: '请先在微信公众平台添加订阅消息模板，再把模板 ID 填到 utils/subscriptionConfig.js。',
        showCancel: false
      });
      return;
    }

    this.setData({ subscribeLoading: true, subscribeButtonText: '处理中' });
    try {
      const auth = await requestDrawSubscribe(templateId);
      if (auth !== 'accept') {
        wx.showToast({ title: '未开启提醒授权', icon: 'none' });
        return;
      }
      const res = await wx.cloud.callFunction({
        name: 'subscribeDrawNotice',
        data: {
          region_code: regionCode,
          region_name: item.region_name || item.short_name || this.data.selectedRegionName,
          period: item.period || '',
          period_name: item.period_name || '',
          draw_date: item.draw_date || '',
          template_id: templateId,
          enabled: true
        }
      });
      const result = res && res.result ? res.result : {};
      if (result.errcode === 'OK') {
        subscribed = true;
        rememberSubscribedNotice(regionCode, item.period || '');
        wx.showToast({ title: '提醒已开启', icon: 'success' });
        this.setData({
          subscribeButtonText: '已提醒',
          ...markScheduledSubscribed(this.data.scheduledUpcoming, this.data.scheduledDrawn, regionCode, item.period || '', this.data.scheduledTab, this.data.scheduledGroupCollapse)
        });
      } else {
        wx.showToast({ title: result.errmsg || '开启失败', icon: 'none' });
      }
    } catch (e) {
      wx.showToast({ title: '开启失败，请稍后再试', icon: 'none' });
    } finally {
      this.setData(subscribed
        ? { subscribeLoading: false }
        : { subscribeLoading: false, subscribeButtonText: '提醒我' });
    }
  },

  async onScan() {
    return this.scanInvoiceCode(true);
  },

  async onScanPhoto() {
    return this.scanInvoiceCode(false);
  },

  async scanInvoiceCode(onlyFromCamera) {
    try {
      const scan = await wx.scanCode({
        onlyFromCamera,
        scanType: ['qrCode', 'barCode', 'datamatrix', 'pdf417']
      });
      const raw = scan && scan.result;
      if (!raw) return;
      const parsed = parseInvoice(raw);
      const invoice = parsed && parsed.success && parsed.invoice;
      if (!invoice) {
        const invoiceNumber = extractInvoiceNumberFromScan(raw);
        if (invoiceNumber) {
          this.fillInvoice({ invoice_number: invoiceNumber });
          wx.showToast({ title: '已识别号码', icon: 'success' });
          return;
        }
        wx.showToast({ title: '未识别到号码', icon: 'none' });
        return;
      }
      this.fillInvoice(invoice);
      wx.showToast({ title: '已填入号码', icon: 'success' });
    } catch (e) {
      if (onlyFromCamera) {
        wx.showToast({ title: '扫码取消或失败', icon: 'none' });
      } else {
        wx.showModal({
          title: '未识别到票面码',
          content: '请尽量裁剪到二维码区域后再试，保持图片清晰、无反光；也可以复制二维码内容或发票号码后粘贴到输入框。',
          showCancel: false
        });
      }
    }
  },

  fillInvoice(invoice) {
    const invoiceDate = invoice.invoice_date || '';
    const invoiceNumber = invoice.invoice_number || '';
    const mergedInvoiceNumber = appendInvoiceNumber(this.data.form.invoice_number, invoiceNumber);
    const parsed = parseInvoiceNumbers(mergedInvoiceNumber);
    const hasDuplicates = parsed.duplicates.length > 0;
    this.setData({
      form: {
        ...this.data.form,
        invoice_code: invoice.invoice_code || '',
        invoice_number: mergedInvoiceNumber,
        invoice_date: invoiceDate,
        invoice_amount: invoice.invoice_amount ? String(invoice.invoice_amount) : '',
        check_code_last6: invoice.check_code_last6 || ''
      },
      invoiceTextareaClass: mergedInvoiceNumber ? 'input invoice-number-input expanded' : 'input invoice-number-input',
      invoiceInputHintClass: hasDuplicates ? 'invoice-input-hint error' : 'invoice-input-hint',
      invoiceInputHint: hasDuplicates
        ? `有重复：${parsed.duplicates.join('、')}，查询时会自动去重。`
        : (parsed.unique.length > 1 ? `已识别 ${parsed.unique.length} 条发票号码，将逐条查询。` : '已从扫码内容填入，可直接查询。'),
      hasDuplicateInvoices: hasDuplicates,
      duplicateInvoiceText: parsed.duplicates.join('、')
    });
  },

  copyLinkQueryUrl() {
    const url = this.data.linkUrl || '';
    if (!url) {
      wx.showToast({ title: '暂无可复制链接', icon: 'none' });
      return;
    }
    wx.setClipboardData({
      data: url,
      success: () => wx.showToast({ title: '链接已复制', icon: 'success' }),
      fail: () => wx.showToast({ title: '复制失败，请稍后再试', icon: 'none' })
    });
  },

  async onQuery() {
    let form = this.data.form;
    if (this.data.showPhoneQuery) {
      form = normalizeIdentityForm(form);
      this.setData({
        'form.phone_prefix3': form.phone_prefix3,
        'form.phone_suffix4': form.phone_suffix4,
        'form.name_initial': form.name_initial
      });
    }
    if (!form.region_code) {
      wx.showToast({ title: '请先选择地区', icon: 'none' });
      return;
    }
    if (this.data.showLinkQuery) {
      this.copyLinkQueryUrl();
      return;
    }
    if (this.data.showInvoiceQuery && !form.invoice_number) {
      wx.showToast({ title: '请填写发票号码', icon: 'none' });
      return;
    }
    const invoiceParsed = this.data.showInvoiceQuery ? parseInvoiceNumbers(form.invoice_number) : { unique: [], duplicates: [] };
    const invoiceNumbers = invoiceParsed.unique;
    if (this.data.showInvoiceQuery && !invoiceNumbers.length) {
      wx.showToast({ title: '请填写发票号码', icon: 'none' });
      return;
    }
    if (this.data.showInvoiceQuery && invoiceParsed.duplicates.length) {
      this.setData({
        invoiceInputHintClass: 'invoice-input-hint error',
        invoiceInputHint: `有重复：${invoiceParsed.duplicates.join('、')}，查询时会自动去重。`,
        hasDuplicateInvoices: true,
        duplicateInvoiceText: invoiceParsed.duplicates.join('、')
      });
    }
    if (invoiceNumbers.length > 20) {
      wx.showToast({ title: '最多一次查询20条', icon: 'none' });
      return;
    }
    if (this.data.showPhoneQuery && (!form.phone_prefix3 || !form.phone_suffix4)) {
      wx.showToast({ title: '请填写手机号片段', icon: 'none' });
      return;
    }
    if (this.data.showPhoneQuery && (/^\d{11}$/.test(form.phone_prefix3) || /^\d{11}$/.test(form.phone_suffix4))) {
      wx.showToast({ title: '只填写手机号片段', icon: 'none' });
      return;
    }
    if (this.data.showPhoneQuery && (digits(form.phone_prefix3).length !== this.data.phonePrefixLength || digits(form.phone_suffix4).length !== this.data.phoneSuffixLength)) {
      wx.showToast({ title: '请按提示填写位数', icon: 'none' });
      return;
    }
    if (this.data.showPhoneQuery && this.data.nameInitialRequired && !form.name_initial) {
      wx.showToast({ title: '请填写姓名首字', icon: 'none' });
      return;
    }

    this.setData({ loading: true });
    try {
      const selected = wx.getStorageSync('selected_region') || {};
      if (this.data.showInvoiceQuery && invoiceNumbers.length > 1) {
        const batch = await this.queryInvoiceBatch(invoiceNumbers, selected, invoiceParsed.total);
        wx.setStorageSync('last_query_result', batch);
      } else {
        const res = await wx.cloud.callFunction({
          name: 'queryLottery',
          data: {
            ...form,
            invoice_number: invoiceNumbers[0] || form.invoice_number,
            region_name: selected.region_name || '',
            save_prize_record: true
          }
        });
        const result = res.result || {};
        if (result.data) {
          result.data.queried_invoice_number = invoiceNumbers[0] || form.invoice_number || '';
        }
        wx.setStorageSync('last_query_result', result);
      }
      wx.navigateTo({ url: '/pages/result/result' });
    } catch (e) {
      wx.showToast({ title: '查询失败，请稍后再试', icon: 'none' });
    } finally {
      this.setData({ loading: false });
    }
  },

  async queryInvoiceBatch(invoiceNumbers, selected, originalCount) {
    const form = this.data.form;
    const items = [];
    const concurrency = 4;
    for (let i = 0; i < invoiceNumbers.length; i += concurrency) {
      const chunk = invoiceNumbers.slice(i, i + concurrency);
      const chunkResults = await Promise.all(chunk.map(async invoiceNumber => {
        try {
          const res = await wx.cloud.callFunction({
            name: 'queryLottery',
            data: {
              ...form,
              invoice_number: invoiceNumber,
              region_name: selected.region_name || '',
              save_prize_record: true
            }
          });
          return formatBatchItem(invoiceNumber, res && res.result);
        } catch (e) {
          return formatBatchItem(invoiceNumber, {
            errcode: 'INTERNAL',
            errmsg: '查询失败',
            data: {}
          });
        }
      }));
      items.push(...chunkResults);
    }

    const uniqueItems = dedupeBatchItems(items);
    const winCount = uniqueItems.filter(item => item.is_win).length;
    const pendingCount = uniqueItems.filter(item => item.is_pending).length;
    const firstData = uniqueItems[0] && uniqueItems[0].raw && uniqueItems[0].raw.data ? uniqueItems[0].raw.data : {};
    return {
      errcode: 'BATCH_QUERY_DONE',
      errmsg: `已完成 ${uniqueItems.length} 条查询`,
      data: {
        batch: true,
        total_count: uniqueItems.length,
        original_count: originalCount || invoiceNumbers.length,
        deduped_count: Math.max(0, (originalCount || invoiceNumbers.length) - uniqueItems.length),
        win_count: winCount,
        pending_count: pendingCount,
        items: uniqueItems,
        draw_mode: firstData.draw_mode || '',
        period_name: firstData.period_name || '',
        period: firstData.period || '',
        draw_date: firstData.draw_date || '',
        invoice_date_from: firstData.invoice_date_from || '',
        invoice_date_to: firstData.invoice_date_to || '',
        disclaimer_text: firstData.disclaimer_text || app.globalData.disclaimerText,
        data_source_note: firstData.data_source_note || app.globalData.dataSourceNote
      }
    };
  },

  goProfile() {
    wx.navigateTo({ url: '/pages/profile/profile' });
  },

  goSettings() {
    wx.navigateTo({ url: '/pages/settings/settings' });
  }
});

function formatPeriodForPage(item) {
  const periodName = item.period_name || item.period || '未知期次';
  const range = resolvePeriodRange(item, periodName);
  const rangeText = range.text;
  const drawDate = item.draw_date || '未知';
  const pickerText = item.picker_text && !isUnknownRangeText(item.picker_text)
    ? item.picker_text
    : `${periodName}｜${rangeText}`;
  return {
    ...item,
    period_name: periodName,
    date_from: range.from,
    date_to: range.to,
    range_text: rangeText,
    date_range_text: rangeText,
    picker_text: pickerText,
    hint_text: `${rangeText}｜开奖 ${drawDate}`
  };
}

function resolvePeriodRange(item, periodName) {
  const from = cleanDateValue(item && (item.date_from || item.invoice_date_from || item.start_date));
  const to = cleanDateValue(item && (item.date_to || item.invoice_date_to || item.end_date));
  if (from && to) return buildRange(from, to);

  const rangeText = String((item && (item.range_text || item.date_range_text)) || '');
  if (isKnownRangeText(rangeText)) {
    const parsedRange = parseRangeText(rangeText);
    if (parsedRange) return parsedRange;
    return { from: rangeText, to: '', text: rangeText };
  }

  const inferred = inferPeriodRange(item || {}, periodName);
  return inferred || buildRange('未知', '未知');
}

function inferPeriodRange(item, periodName) {
  const haystack = [
    item.period,
    periodName,
    item.status_note,
    item.source_file,
    item.date_range_text,
    item.range_text
  ].filter(Boolean).join(' ');

  const explicit = parseRangeText(haystack);
  if (explicit) return explicit;

  const draw = parseDateParts(item.draw_date);
  if (!draw) return null;

  if (isWeeklyPeriod(item, periodName, haystack)) {
    return buildRange(formatDate(addDays(draw.date, -6)), formatDate(draw.date));
  }
  if (isHalfMonthPeriod(item, periodName, haystack)) {
    return halfMonthRange(draw.date);
  }
  return previousMonthRange(draw.date);
}

function isWeeklyPeriod(item, periodName, text) {
  const region = `${item.region_name || ''}${item.short_name || ''}`;
  return /南宁|湖州/.test(region) ||
    /week|每周|第\s*\d+\s*周/.test(`${item.period || ''} ${periodName || ''} ${text || ''}`);
}

function isHalfMonthPeriod(item, periodName, text) {
  const region = `${item.region_name || ''}${item.short_name || ''}`;
  return /郑州|绍兴|开封|沈阳|银川/.test(region) ||
    /biweek|双周|半月|上半月|下半月/.test(`${item.period || ''} ${periodName || ''} ${text || ''}`);
}

function parseRangeText(text) {
  const compact = String(text || '').replace(/\s+/g, '');
  if (!compact || /未知至未知/.test(compact)) return null;

  let match = compact.match(/(20\d{2})[-年./](\d{1,2})[-月./](\d{1,2})日?[~至到—-]+(20\d{2})[-年./](\d{1,2})[-月./](\d{1,2})日?/);
  if (match) return buildRangeFromParts(match[1], match[2], match[3], match[4], match[5], match[6]);

  match = compact.match(/(?:20\d{2}年)?(\d{1,2})月(\d{1,2})日?[~至到—-]+(\d{1,2})月(\d{1,2})日/);
  if (match) return buildRangeFromParts('2026', match[1], match[2], '2026', match[3], match[4]);

  match = compact.match(/(?:20\d{2}年)?(\d{1,2})月(\d{1,2})日?[~至到—-]+(\d{1,2})日/);
  if (match) return buildRangeFromParts('2026', match[1], match[2], '2026', match[1], match[3]);

  match = compact.match(/(\d{1,2})月数据/);
  if (match) return monthRange(2026, Number(match[1]));

  match = compact.match(/(\d{1,2})月(上半月|下半月)/);
  if (match) {
    const month = Number(match[1]);
    if (match[2] === '上半月') return buildRange(formatDateParts(2026, month, 1), formatDateParts(2026, month, 15));
    return buildRange(formatDateParts(2026, month, 16), formatDateParts(2026, month, daysInMonth(2026, month)));
  }
  return null;
}

function buildRangeFromParts(startYear, startMonth, startDay, endYear, endMonth, endDay) {
  const start = formatDateParts(Number(startYear), Number(startMonth), Number(startDay));
  const end = formatDateParts(Number(endYear), Number(endMonth), Number(endDay));
  return start && end ? buildRange(start, end) : null;
}

function parseDateParts(value) {
  const match = String(value || '').match(/^(20\d{2})-(\d{1,2})(?:-(\d{1,2}))?$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3] || 1);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return { year, month, day, date };
}

function previousMonthRange(dateObj) {
  let year = dateObj.getFullYear();
  let month = dateObj.getMonth();
  if (month === 0) {
    year -= 1;
    month = 12;
  }
  return monthRange(year, month);
}

function halfMonthRange(dateObj) {
  const year = dateObj.getFullYear();
  const month = dateObj.getMonth() + 1;
  const day = dateObj.getDate();
  if (day <= 10) {
    const previous = previousMonthRange(dateObj);
    return buildRange(previous.from.replace(/-\d{2}$/, '-16'), previous.to);
  }
  if (day <= 20) return buildRange(formatDateParts(year, month, 1), formatDateParts(year, month, 15));
  return buildRange(formatDateParts(year, month, 16), formatDateParts(year, month, daysInMonth(year, month)));
}

function monthRange(year, month) {
  return buildRange(formatDateParts(year, month, 1), formatDateParts(year, month, daysInMonth(year, month)));
}

function addDays(dateObj, days) {
  const next = new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate());
  next.setDate(next.getDate() + days);
  return next;
}

function daysInMonth(year, month) {
  return new Date(year, month, 0).getDate();
}

function formatDate(dateObj) {
  return formatDateParts(dateObj.getFullYear(), dateObj.getMonth() + 1, dateObj.getDate());
}

function formatDateParts(year, month, day) {
  if (!year || !month || !day) return '';
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

function cleanDateValue(value) {
  const text = String(value || '').trim();
  if (!text || text === '未知' || text.toLowerCase() === 'unknown') return '';
  return text;
}

function buildRange(from, to) {
  const safeFrom = from || '未知';
  const safeTo = to || '未知';
  return { from: safeFrom, to: safeTo, text: `${safeFrom} 至 ${safeTo}` };
}

function isUnknownRangeText(text) {
  return /未知\s*至\s*未知|unknown\s*to\s*unknown|日期未知/.test(String(text || '').toLowerCase());
}

function isKnownRangeText(text) {
  const value = String(text || '').trim();
  return Boolean(value && !isUnknownRangeText(value) && value !== '未知');
}

function getFreshCache(key) {
  try {
    const cached = wx.getStorageSync(key) || null;
    if (!cached || !cached.cached_at) return null;
    if (Date.now() - cached.cached_at > CACHE_TTL) return null;
    return cached.data || null;
  } catch (e) {
    return null;
  }
}

function setCache(key, data) {
  try {
    wx.setStorageSync(key, { data, cached_at: Date.now() });
  } catch (e) {
    // 缓存失败不影响查询。
  }
}

function requestDrawSubscribe(templateId) {
  return new Promise((resolve, reject) => {
    if (!wx.requestSubscribeMessage) {
      reject(new Error('requestSubscribeMessage unavailable'));
      return;
    }
    wx.requestSubscribeMessage({
      tmplIds: [templateId],
      success(res) {
        resolve(res && res[templateId]);
      },
      fail(err) {
        reject(err || new Error('requestSubscribeMessage failed'));
      }
    });
  });
}

function subscribedNoticeKey(regionCode, period) {
  return `${regionCode || ''}:${period || 'latest'}`;
}

function getSubscribedNoticeMap() {
  try {
    return wx.getStorageSync('subscribed_draw_notices') || {};
  } catch (e) {
    return {};
  }
}

function rememberSubscribedNotice(regionCode, period) {
  try {
    const map = getSubscribedNoticeMap();
    map[subscribedNoticeKey(regionCode, period)] = Date.now();
    wx.setStorageSync('subscribed_draw_notices', map);
  } catch (e) {
    // 本地状态失败不影响云端订阅。
  }
}

function hasSubscribedNotice(regionCode, period) {
  const map = getSubscribedNoticeMap();
  return Boolean(map[subscribedNoticeKey(regionCode, period)]);
}

function subscribeStateFromSelection(region, period) {
  const regionCode = region && region.region_code;
  if (!regionCode) {
    return {
      showSubscribeCard: false,
      subscribeTitle: '🔔 开奖提醒',
      subscribeHint: '选择地区和期次后，可订阅名单更新提醒。',
      subscribeButtonText: '提醒我'
    };
  }
  const periodName = (period && (period.period_name || period.period)) || '最新期次';
  const drawDate = (period && period.draw_date) || '';
  const subscribed = hasSubscribedNotice(regionCode, period && period.period);
  return {
    showSubscribeCard: true,
    subscribeTitle: '🔔 开奖提醒',
    subscribeHint: drawDate
      ? `${periodName} 预计 ${drawDate} 更新后提醒`
      : `${periodName} 更新后提醒`,
    subscribeButtonText: subscribed ? '已提醒' : '提醒我'
  };
}

function markScheduledSubscribed(upcoming, drawn, regionCode, period, tab, collapseState) {
  const patchList = list => (list || []).map(item => {
    if (item.region_code === regionCode && (item.period || '') === (period || '')) {
      return {
        ...item,
        subscribed: true,
        action_text: '已提醒'
      };
    }
    return item;
  });
  const nextUpcoming = patchList(upcoming);
  const nextDrawn = patchList(drawn);
  const currentList = tab === 'drawn' ? nextDrawn : nextUpcoming;
  const collapsed = (collapseState && collapseState[tab]) || {};
  return {
    scheduledUpcoming: nextUpcoming,
    scheduledDrawn: nextDrawn,
    scheduledCurrentList: currentList,
    scheduledCurrentGroups: buildScheduledGroups(currentList, collapsed)
  };
}

function hasScheduledList(data) {
  return Boolean(data && (
    (Array.isArray(data.upcoming) && data.upcoming.length) ||
    (Array.isArray(data.drawn) && data.drawn.length)
  ));
}

function periodStateFromList(list, preferredPeriod, regionCode) {
  const periods = (Array.isArray(list) ? list : []).map(formatPeriodForPage);
  const defaultIndex = periods.findIndex(isImportedPeriodForDefault);
  const selectedIndex = preferredPeriod ? periods.findIndex(item => item.period === preferredPeriod) : defaultIndex;
  const periodIndex = selectedIndex >= 0 ? selectedIndex : 0;
  const selectedPeriod = periods[periodIndex] || periods[0] || {};
  return {
    periodPickerDisabled: periods.length === 0,
    periodPickerClass: periods.length ? 'period-picker' : 'period-picker disabled',
    periodPickerRange: periods.map(item => item.picker_text),
    periods,
    periodIndex,
    'form.period': selectedPeriod.period || '',
    selectedPeriodText: selectedPeriod.period_name || '默认最新期次',
    selectedPeriodHint: selectedPeriod.hint_text || '暂未获取到可选期次',
    ...subscribeStateFromSelection({
      region_code: regionCode,
      region_name: selectedPeriod.region_name || selectedPeriod.short_name || ''
    }, selectedPeriod),
    ...periodQueryModeState('', selectedPeriod),
    ...linkQueryStateFromPeriod(regionCode, selectedPeriod)
  };
}

function isImportedPeriodForDefault(item) {
  const status = String((item && item.status) || '').toLowerCase();
  return ['drawn', 'published', 'imported', 'verified'].includes(status) ||
    Number((item && item.result_count) || 0) > 0 ||
    Number((item && item.identity_result_count) || 0) > 0;
}

function periodQueryModeState(regionName, period) {
  if (!period || !period.query_method || period.query_method === 'link') return {};
  return queryModeState(regionName || period.region_name || period.short_name, {
    region_code: period.region_code || '',
    query_method: period.query_method,
    special_match_enabled: period.query_method === 'identity' || period.special_match_enabled,
    requires_phone_fragment: Boolean(period.requires_phone_fragment),
    requires_name_initial: Boolean(period.requires_name_initial),
    phone_prefix_length: period.phone_prefix_length || 3,
    phone_suffix_length: period.phone_suffix_length || 4
  });
}

function currentPeriodQueryModeState(data) {
  const periods = Array.isArray(data && data.periods) ? data.periods : [];
  const period = periods[Number((data && data.periodIndex) || 0)] || null;
  return periodQueryModeState(data && data.selectedRegionName, period);
}

function getLinkQueryConfig(regionCode) {
  return LINK_QUERY_CONFIG[String(regionCode || '')] || null;
}

function linkQueryStateFromPeriod(regionCode, period) {
  const config = getLinkQueryConfig(regionCode);
  if (!config) return {};
  const selected = period && period.period
    ? period
    : (config.periods && config.periods[0]) || {};
  const rangeText = resolvePeriodRange(selected, selected.period_name || selected.period || '').text;
  const drawDate = selected.draw_date || '未知';
  return {
    linkQueryTitle: config.title,
    linkQuerySupportText: config.support_text,
    linkNoticeTitle: '该期数需要跳转查询',
    linkNoticeDesc: '选择此期数后，需要打开原查询页面查看开奖结果。',
    linkPeriodDateText: rangeText,
    linkDrawDateText: drawDate,
    linkUrl: selected.query_url || config.query_url,
    linkCopyText: '🔗 复制查询链接',
    linkHelperText: config.helper_text || '复制后在微信或浏览器打开，按页面提示查询开奖结果。'
  };
}

function clearLinkQueryState() {
  return {
    linkQueryTitle: '',
    linkQuerySupportText: '',
    linkNoticeTitle: '',
    linkNoticeDesc: '',
    linkPeriodDateText: '',
    linkDrawDateText: '',
    linkUrl: '',
    linkCopyText: '🔗 复制查询链接',
    linkHelperText: ''
  };
}

function findRegionByCode(regionCode) {
  const code = String(regionCode || '');
  const linkConfig = getLinkQueryConfig(code);
  if (linkConfig) {
    return {
      region_code: code,
      region_name: linkConfig.region_name,
      short_name: linkConfig.short_name,
      query_method: 'link'
    };
  }
  const payload = localScheduledPayload();
  const list = []
    .concat(payload.upcoming || [])
    .concat(payload.drawn || []);
  return list.find(item => item.region_code === code) || null;
}

function localPeriodList(regionCode) {
  const code = String(regionCode || '');
  const linkConfig = getLinkQueryConfig(code);
  if (linkConfig) return linkConfig.periods || [];
  if (LOCAL_PERIODS_BY_REGION && Array.isArray(LOCAL_PERIODS_BY_REGION[code])) {
    return LOCAL_PERIODS_BY_REGION[code];
  }
  const guangdongQueryCodes = ['440000', '440100', '441900', '440700'];
  if (!guangdongQueryCodes.includes(code)) return [];
  return [
    {
      period: 'gd-2025-03-31',
      period_name: '广东省第三期定期开奖',
      date_from: '未知',
      date_to: '未知',
      draw_date: '2025-03-31',
      status: 'imported',
      range_text: '未知 至 未知',
      picker_text: '广东省第三期定期开奖｜开奖 2025-03-31'
    },
    {
      period: 'gd-2025-01-24',
      period_name: '广东省第二期定期开奖',
      date_from: '未知',
      date_to: '未知',
      draw_date: '2025-01-24',
      status: 'imported',
      range_text: '未知 至 未知',
      picker_text: '广东省第二期定期开奖｜开奖 2025-01-24'
    },
    {
      period: 'gd-2022-07-08',
      period_name: '广东省2022年第一期定期开奖',
      date_from: '2022-05-16',
      date_to: '2022-07-05',
      draw_date: '2022-07-08',
      status: 'imported',
      range_text: '2022-05-16 至 2022-07-05',
      picker_text: '广东省2022年第一期定期开奖｜2022-05-16 至 2022-07-05'
    }
  ];
}

function localScheduledPayload() {
  const guangdongCities = [
    { region_code: '440100', region_name: '广州市', short_name: '广州' },
    { region_code: '441900', region_name: '东莞市', short_name: '东莞' },
    { region_code: '440700', region_name: '江门市', short_name: '江门' }
  ];
  const periods = localPeriodList('440000');
  const guangdongDrawn = guangdongCities.flatMap(city => periods.map(item => ({
    ...city,
    draw_mode: 'hybrid',
    draw_mode_text: '即时 + 定期',
    query_method: 'invoice',
    period: item.period,
    period_name: item.period_name,
    date_from: item.date_from,
    date_to: item.date_to,
    draw_date: item.draw_date,
    date_range_text: item.range_text,
    status: 'imported',
    status_text: '已开奖'
  })));
  const linkDrawn = Object.keys(LINK_QUERY_CONFIG).flatMap(code => {
    const config = LINK_QUERY_CONFIG[code];
    return (config.periods || []).map(item => ({
      region_code: code,
      region_name: config.region_name,
      short_name: config.short_name,
      draw_mode: code === '630100' ? 'hybrid' : 'scheduled',
      draw_mode_text: code === '630100' ? '即时 + 定期' : '定期',
      query_method: 'link',
      period: item.period,
      period_name: item.period_name,
      date_from: item.date_from,
      date_to: item.date_to,
      draw_date: item.draw_date,
      date_range_text: item.range_text,
      query_url: item.query_url || config.query_url,
      status: 'imported',
      status_text: '可查询'
    }));
  });
  const generated = SCHEDULED_FALLBACK || {};
  const drawn = linkDrawn.concat(guangdongDrawn, generated.drawn || []);
  const upcoming = generated.upcoming || [];
  return {
    total_count: uniqueRegionCount(upcoming.concat(drawn)),
    upcoming_count: upcoming.length,
    drawn_count: drawn.length,
    remaining_period_count: upcoming.length,
    drawn_period_count: drawn.length,
    upcoming,
    drawn
  };
}

function mergeScheduledPayload(base, extra) {
  const upcoming = mergeScheduledList(base && base.upcoming, extra && extra.upcoming);
  const drawn = mergeScheduledList(base && base.drawn, extra && extra.drawn);
  const regionCount = uniqueRegionCount(upcoming.concat(drawn));
  return {
    ...(base || {}),
    ...(extra || {}),
    upcoming,
    drawn,
    total_count: regionCount,
    upcoming_count: upcoming.length,
    drawn_count: drawn.length,
    remaining_period_count: upcoming.length,
    drawn_period_count: drawn.length
  };
}

function mergeScheduledList(baseList, extraList) {
  const map = {};
  (baseList || []).forEach(item => {
    const key = scheduledItemKey(item);
    if (key) map[key] = { ...item };
  });
  (extraList || []).forEach(item => {
    const key = scheduledItemKey(item);
    if (key) map[key] = { ...(map[key] || {}), ...item };
  });
  return Object.keys(map).map(key => map[key]);
}

function scheduledItemKey(item) {
  if (!item) return '';
  return `${item.region_code || ''}:${item.period || item.period_name || ''}`;
}

function uniqueRegionCount(list) {
  const seen = {};
  (list || []).forEach(item => {
    if (item && item.region_code) seen[item.region_code] = true;
  });
  return Object.keys(seen).length;
}

function scheduledStateFromPayload(data, selectedTab, collapseState) {
  const rawUpcoming = Array.isArray(data.upcoming) ? data.upcoming : [];
  const upcoming = collapseUpcomingByRegion(rawUpcoming).map(item => formatScheduledItem(item, 'upcoming'));
  const drawn = Array.isArray(data.drawn) ? data.drawn.map(item => formatScheduledItem(item, 'drawn')) : [];
  const remaining = Number(data.remaining_period_count || rawUpcoming.length || 0);
  const drawnPeriodCount = Number(data.drawn_period_count || drawn.length || 0);
  const tab = selectedTab === 'upcoming' && upcoming.length ? 'upcoming' : (selectedTab === 'upcoming' ? 'drawn' : selectedTab);
  const currentList = tab === 'drawn' ? drawn : upcoming;
  const hasList = currentList.length > 0;
  const collapsed = (collapseState && collapseState[tab]) || {};
  return {
    scheduledTotalText: `共 ${Number(data.total_count || 0)} 个定期地区`,
    scheduledRemainingText: `剩余 ${remaining} 期`,
    scheduledUpcomingCountText: `${remaining} 期待开奖`,
    scheduledDrawnCountText: `${drawnPeriodCount} 期已开奖`,
    scheduledTab: tab === 'drawn' ? 'drawn' : 'upcoming',
    scheduledUpcomingTabClass: tab === 'upcoming' ? 'scheduled-tab active' : 'scheduled-tab',
    scheduledDrawnTabClass: tab === 'drawn' ? 'scheduled-tab active' : 'scheduled-tab',
    scheduledUpcoming: upcoming,
    scheduledDrawn: drawn,
    scheduledCurrentList: currentList,
    scheduledCurrentGroups: buildScheduledGroups(currentList, collapsed),
    scheduledHasList: hasList,
    scheduledShowEmpty: !hasList,
    scheduledShowList: hasList,
    scheduledEmptyText: emptyScheduledText(tab)
  };
}

function formatScheduledItem(item, bucket) {
  const periodName = item.period_name || item.period || '未知期次';
  const drawDate = item.draw_date || '日期未知';
  const range = resolvePeriodRange(item, periodName);
  const dateRange = range.text;
  const regionName = item.region_name || item.short_name || '未知地区';
  const statusText = item.status_text || (bucket === 'drawn' ? '已开奖' : '即将开奖');
  const isUpcoming = bucket === 'upcoming';
  const subscribed = isUpcoming && hasSubscribedNotice(item.region_code, item.period);
  return {
    ...item,
    is_upcoming: isUpcoming,
    subscribed,
    region_name: regionName,
    short_name: item.short_name || '',
    province_title: item.province_title || provinceTitle(item.region_code),
    period_name: periodName,
    date_from: range.from,
    date_to: range.to,
    date_range_text: dateRange,
    draw_date_text: drawDate === '未知' ? '开奖日期未知' : `${drawDate} 开奖`,
    mode_text: `采用：${item.draw_mode_text || '定期'}`,
    status_text: statusText,
    remaining_text: item.remaining_text || (bucket === 'upcoming' && item.remaining_count ? `${item.remaining_count}期剩余` : ''),
    status_class: bucket === 'drawn' ? 'scheduled-status drawn' : 'scheduled-status upcoming',
    action_text: subscribed ? '已提醒' : (isUpcoming ? '提醒我' : '去查询')
  };
}

function collapseUpcomingByRegion(list) {
  const grouped = {};
  (list || []).forEach(item => {
    if (!item || !item.region_code) return;
    const key = item.region_code;
    const candidate = {
      ...item,
      sort_value: scheduledSortValue(item)
    };
    if (!grouped[key]) {
      grouped[key] = {
        count: 0,
        next: candidate
      };
    }
    grouped[key].count += 1;
    if (candidate.sort_value && (!grouped[key].next.sort_value || candidate.sort_value < grouped[key].next.sort_value)) {
      grouped[key].next = candidate;
    }
  });
  return Object.keys(grouped)
    .map(key => {
      const item = grouped[key].next;
      return {
        ...item,
        remaining_count: grouped[key].count,
        remaining_text: `${grouped[key].count}期剩余`
      };
    })
    .sort((a, b) => (a.sort_value || 0) - (b.sort_value || 0))
    .map(item => {
      const out = { ...item };
      delete out.sort_value;
      return out;
    });
}

function scheduledSortValue(item) {
  const text = String((item && item.draw_date) || '').replace(/\./g, '-').replace(/\//g, '-');
  const t = Date.parse(text);
  return Number.isFinite(t) ? t : 0;
}

function buildScheduledGroups(list, collapsedMap) {
  const map = {};
  (list || []).forEach(item => {
    const title = item.province_title || provinceTitle(item.region_code);
    const key = provinceGroupKey(title);
    if (!map[title]) {
      map[title] = {
        key,
        title,
        countText: '0 个城市',
        items: []
      };
    }
    map[title].items.push(item);
  });
  return Object.keys(map).map(title => {
    const group = map[title];
    const cityCount = uniqueRegionCount(group.items);
    const collapsed = Boolean(collapsedMap && collapsedMap[group.key]);
    return {
      ...group,
      collapsed,
      expanded: !collapsed,
      groupClass: collapsed ? 'scheduled-group collapsed' : 'scheduled-group',
      headClass: collapsed ? 'scheduled-group-head collapsed' : 'scheduled-group-head',
      toggleText: collapsed ? '展开' : '收起',
      toggleIcon: collapsed ? '›' : '⌄',
      countText: `${cityCount} 个城市`
    };
  });
}

function provinceGroupKey(title) {
  return String(title || 'unknown')
    .replace(/\s+/g, '')
    .replace(/[^\w\u4e00-\u9fa5-]/g, '') || 'unknown';
}

function provinceTitle(regionCode) {
  const code = String(regionCode || '');
  const prefix2 = code.slice(0, 2);
  const prefix4 = code.slice(0, 4);
  const map = {
    '11': '北京市',
    '12': '天津市',
    '13': '河北省',
    '14': '山西省',
    '15': '内蒙古自治区',
    '21': '辽宁省',
    '22': '吉林省',
    '23': '黑龙江省',
    '31': '上海市',
    '32': '江苏省',
    '33': '浙江省',
    '34': '安徽省',
    '35': '福建省',
    '36': '江西省',
    '37': '山东省',
    '41': '河南省',
    '42': '湖北省',
    '43': '湖南省',
    '44': '广东省',
    '45': '广西壮族自治区',
    '46': '海南省',
    '50': '重庆市',
    '51': '四川省',
    '52': '贵州省',
    '53': '云南省',
    '54': '西藏自治区',
    '61': '陕西省',
    '62': '甘肃省',
    '63': '青海省',
    '64': '宁夏回族自治区',
    '65': '新疆维吾尔自治区'
  };
  if (prefix4 === '2102') return '辽宁省';
  if (prefix4 === '3702') return '山东省';
  if (prefix4 === '3502') return '福建省';
  return map[prefix2] || '其他地区';
}

function emptyScheduledText(tab) {
  return tab === 'drawn' ? '暂无已开奖的定期城市' : '暂无即将开奖的定期城市';
}

function digits(value) {
  return String(value || '').replace(/\D/g, '');
}

function normalizeNameInput(value) {
  return String(value || '').trimStart();
}

function normalizeNameInitialForQuery(value) {
  return String(value || '').trim().slice(0, 1);
}

function normalizeIdentityForm(form) {
  return {
    ...(form || {}),
    phone_prefix3: digits(form && form.phone_prefix3),
    phone_suffix4: digits(form && form.phone_suffix4),
    name_initial: normalizeNameInitialForQuery(form && form.name_initial)
  };
}

function parseInvoiceNumbers(value) {
  const seen = {};
  const duplicateMap = {};
  const unique = [];
  let total = 0;
  String(value || '')
    .split(/\r?\n/)
    .map(item => item.trim())
    .filter(Boolean)
    .forEach(item => {
      const key = normalizeInvoiceKey(item);
      if (!key) return;
      total += 1;
      if (seen[key]) {
        duplicateMap[key] = item;
        return;
      }
      seen[key] = true;
      unique.push(item);
    });
  return { unique, duplicates: Object.keys(duplicateMap).map(key => duplicateMap[key]), total };
}

function appendInvoiceNumber(currentValue, nextValue) {
  const current = String(currentValue || '').trim();
  const next = String(nextValue || '').trim();
  if (!next) return current;
  if (!current) return next;
  return `${current}\n${next}`;
}

function formatBatchItem(invoiceNumber, raw) {
  const result = raw || {};
  const data = result.data || {};
  const isWin = result.errcode === 'MATCH_FOUND';
  const isPending = [
    'NEED_MANUAL_CONFIRM',
    'IDENTITY_FRAGMENT_MATCHED_NEED_CONFIRM',
    'SOURCE_PENDING_REVIEW',
    'PERIOD_NOT_DRAWN'
  ].includes(result.errcode);
  return {
    invoice_number: invoiceNumber,
    result_key: normalizeInvoiceKey(invoiceNumber),
    invoice_number_text: maskInvoiceNumber(invoiceNumber),
    errcode: result.errcode || 'INTERNAL',
    title: data.display_title || result.errmsg || '查询结果',
    message: data.display_message || result.errmsg || '查询结果仅供参考',
    prize_amount_text: data.prize_amount_text || (data.prize_amount != null ? `${Number(data.prize_amount).toFixed(2)} 元` : ''),
    status_class: isWin ? 'batch-status win' : (isPending ? 'batch-status pending' : 'batch-status normal'),
    is_win: isWin,
    is_pending: isPending,
    raw: result
  };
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

function normalizeInvoiceKey(value) {
  return String(value || '')
    .trim()
    .toUpperCase()
    .replace(/[\s\-–—，,、_]+/g, '');
}

function maskInvoiceNumber(value) {
  const text = String(value || '');
  if (text.length <= 4) return text;
  return `${text.slice(0, 2)}****${text.slice(-4)}`;
}

function extractInvoiceNumberFromScan(raw) {
  const original = String(raw || '').trim();
  const text = safeDecodeURIComponent(original);
  if (!text) return '';
  const direct = normalizeInvoiceKey(text);
  if (/^[A-Z0-9]{8,24}$/.test(direct) && !looksLikeDate(direct)) return direct;

  const parsed = parseInvoice(text);
  if (parsed && parsed.success && parsed.invoice && parsed.invoice.invoice_number) {
    return normalizeInvoiceKey(parsed.invoice.invoice_number);
  }

  const named = text.match(/(?:fphm|fp_hm|fapiaohaoma|invoice[_-]?(?:no|number)|fpdmhm|number|发票号码|票号|号码)\s*[=:：]\s*([A-Za-z0-9]{8,24})/i);
  if (named) return normalizeInvoiceKey(named[1]);

  const params = text.match(/[?&#](?:fphm|fp_hm|fapiaohaoma|invoiceNo|invoiceNumber|invoice_number|fpdmhm|number|no)=([A-Za-z0-9%]{8,48})/i);
  if (params) return normalizeInvoiceKey(safeDecodeURIComponent(params[1]));

  const delimited = extractFromDelimitedInvoiceText(text);
  if (delimited) return delimited;

  const tokens = (text.match(/[A-Za-z0-9]{8,24}/g) || [])
    .map(normalizeInvoiceKey)
    .filter(item => item.length >= 8 && !looksLikeDate(item) && !/^0{6,}$/.test(item));
  if (!tokens.length) return '';
  tokens.sort((a, b) => scoreInvoiceToken(b) - scoreInvoiceToken(a));
  return tokens[0] || '';
}

function extractFromDelimitedInvoiceText(text) {
  const parts = String(text || '')
    .split(/[,\t|;，；\s]+/)
    .map(item => normalizeInvoiceKey(item))
    .filter(Boolean);
  if (parts.length < 2) return '';

  const dateIndex = parts.findIndex(looksLikeDate);
  if (dateIndex > 0) {
    const beforeDate = parts[dateIndex - 1];
    if (/^[A-Z0-9]{8,24}$/.test(beforeDate)) return beforeDate;
  }

  const oldStyle = parts.find(item => /^[0-9]{8}$/.test(item));
  return oldStyle || '';
}

function safeDecodeURIComponent(value) {
  let text = String(value || '').trim();
  for (let i = 0; i < 3; i += 1) {
    try {
      const decoded = decodeURIComponent(text);
      if (decoded === text) return text;
      text = decoded;
    } catch (e) {
      return text;
    }
  }
  return text;
}

function looksLikeDate(value) {
  const text = String(value || '');
  if (!/^\d{8}$/.test(text)) return false;
  const year = Number(text.slice(0, 4));
  const month = Number(text.slice(4, 6));
  const day = Number(text.slice(6, 8));
  return year >= 2000 && year <= 2099 && month >= 1 && month <= 12 && day >= 1 && day <= 31;
}

function scoreInvoiceToken(value) {
  const text = String(value || '');
  let score = text.length;
  if (/^\d+$/.test(text)) score += 8;
  if (text.length >= 10 && text.length <= 20) score += 4;
  return score;
}

function queryModeState(regionName, rule) {
  const code = String((rule && rule.region_code) || '').trim();
  const linkConfig = getLinkQueryConfig(code);
  if (linkConfig || (rule && rule.query_method === 'link')) {
    const config = linkConfig || {
      region_name: regionName || '本地区',
      short_name: regionName || '',
      title: `${regionName || '本地区'}有奖发票开奖查询`,
      support_text: '使用已整理的查询入口',
      query_url: rule.query_url || '',
      helper_text: '复制后在微信或浏览器打开，按页面提示查询开奖结果。',
      periods: []
    };
    const selectedPeriod = (config.periods && config.periods[0]) || {};
    return {
      queryPanelTitle: '🔗 定期开奖链接查询',
      queryPanelSub: `${config.short_name || regionName || '本地区'}需要打开原查询页面查看结果`,
      querySafeBadge: '跳转查询型',
      queryMode: 'link',
      showInvoiceQuery: false,
      showPhoneQuery: false,
      showLinkQuery: true,
      showNameField: false,
      nameInitialRequired: false,
      cityQueryClass: 'city-query-card link',
      invoicePlaceholder: '发票号码',
      invoiceTextareaClass: 'input invoice-number-input',
      invoiceInputHintClass: 'invoice-input-hint',
      invoiceInputHint: '多条发票号码请用换行隔开。',
      hasDuplicateInvoices: false,
      duplicateInvoiceText: '',
      submitText: '🔗 复制查询链接',
      'form.invoice_code': '',
      'form.invoice_number': '',
      'form.invoice_date': '',
      'form.invoice_amount': '',
      'form.check_code_last6': '',
      'form.phone_prefix3': '',
      'form.phone_suffix4': '',
      'form.name_initial': '',
      ...linkQueryStateFromPeriod(code, selectedPeriod)
    };
  }
  const identityMode = Boolean(rule && (rule.query_method === 'identity' || rule.special_match_enabled || rule.requires_phone_fragment || rule.requires_name_initial));
  const requiresName = Boolean(rule && rule.requires_name_initial);
  if (identityMode) {
    return {
      queryPanelTitle: '🔎 手机片段查询',
      queryPanelSub: '按该地区要求填写手机号片段和姓名首字',
      querySafeBadge: '少量字段',
      queryMode: 'identity',
      showInvoiceQuery: false,
      showPhoneQuery: true,
      showLinkQuery: false,
      showNameField: true,
      nameInitialRequired: requiresName,
      phonePrefixLength: rule.phone_prefix_length || 3,
      phoneSuffixLength: rule.phone_suffix_length || 4,
      phonePrefixLabel: '手机号前三位',
      phoneSuffixLabel: '手机号后四位',
      cityQueryClass: 'city-query-card identity',
      invoicePlaceholder: '发票号码',
      invoiceTextareaClass: 'input invoice-number-input',
      invoiceInputHintClass: 'invoice-input-hint',
      invoiceInputHint: '多条发票号码请用换行隔开。',
      hasDuplicateInvoices: false,
      duplicateInvoiceText: '',
      submitText: '🔎 开始核对',
      ...clearLinkQueryState(),
      'form.invoice_code': '',
      'form.invoice_number': '',
      'form.invoice_date': '',
      'form.invoice_amount': '',
      'form.check_code_last6': ''
    };
  }
  return {
    queryPanelTitle: '🔎 发票号码查询',
    queryPanelSub: '选地区后直接输入号码，未选期次时默认最新整理期次',
    querySafeBadge: '本地辅助',
    queryMode: 'invoice',
    showInvoiceQuery: true,
    showPhoneQuery: false,
    showLinkQuery: false,
    showNameField: true,
    nameInitialRequired: false,
    phonePrefixLength: 3,
    phoneSuffixLength: 4,
    phonePrefixLabel: '手机号前三位',
    phoneSuffixLabel: '手机号后四位',
    cityQueryClass: 'city-query-card invoice',
    invoicePlaceholder: '发票号码',
    invoiceTextareaClass: 'input invoice-number-input',
    invoiceInputHintClass: 'invoice-input-hint',
    invoiceInputHint: '多条发票号码请用换行隔开。',
    hasDuplicateInvoices: false,
    duplicateInvoiceText: '',
    submitText: '🔎 查询结果',
    ...clearLinkQueryState(),
    'form.phone_prefix3': '',
    'form.phone_suffix4': '',
    'form.name_initial': ''
  };
}

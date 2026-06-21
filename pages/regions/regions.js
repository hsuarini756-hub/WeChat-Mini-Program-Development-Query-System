const {
  PILOT_REGION_GROUPS,
  buildPilotFallbackRegions,
  decoratePilotRegion,
  isPilotRegionCode,
  pilotSortIndex
} = require('../../utils/pilotRegions');

const visibleFallbackRegions = buildPilotFallbackRegions();

Page({
  data: {
    loading: true,
    query: '',
    hasQuery: false,
    searching: false,
    showGroups: true,
    hasSearchResults: false,
    emptyText: '正在整理地区列表',
    selectedCode: '',
    regions: [],
    groups: [],
    allRegionCards: [],
    searchResults: []
  },

  onLoad() {
    const selected = wx.getStorageSync('selected_region') || {};
    this.setData({ selectedCode: selected.region_code || '' });
    this.loadRegions();
  },

  onPullDownRefresh() {
    this.loadRegions().finally(() => wx.stopPullDownRefresh());
  },

  async loadRegions() {
    this.setData({ loading: true, emptyText: '正在整理地区列表' });
    const cached = wx.getStorageSync('regions_cache') || {};
    const hasUsefulCache = Array.isArray(cached.list) && cached.list.length >= visibleFallbackRegions.length;
    if (hasUsefulCache) {
      this.applyRegions(cached.list, { loading: false });
    } else {
      this.applyRegions(visibleFallbackRegions, { loading: false });
    }

    let source = [];
    try {
      const res = await wx.cloud.callFunction({ name: 'getRegions', data: {} });
      const list = res && res.result && res.result.data && res.result.data.list;
      if (Array.isArray(list) && list.length > 0) source = mergeRegionSources(visibleFallbackRegions, list);
      if (source.length) {
        wx.setStorageSync('regions_cache', { list: source, cached_at: Date.now() });
      }
    } catch (e) {
      source = [];
    }

    if (source.length || !hasUsefulCache) {
      this.applyRegions(source.length ? source : visibleFallbackRegions, { loading: false });
    }
  },

  applyRegions(list, patch) {
    const regions = normalizeRegions(list);
    const groups = buildGroups(regions, this.data.selectedCode, getExpandedMap(this.data.groups));
    this.setData({
      loading: patch && patch.loading !== undefined ? patch.loading : false,
      regions,
      groups,
      allRegionCards: regions.map(item => decorateRegion(item, this.data.selectedCode)),
      showGroups: !this.data.searching,
      emptyText: regions.length ? '' : '暂未整理到已确认开展的地区'
    });
    this.refreshSearch(this.data.query);
  },

  onSearchInput(e) {
    const query = String(e.detail.value || '').trim();
    this.setData({ query });
    this.refreshSearch(query);
  },

  clearSearch() {
    this.setData({
      query: '',
      hasQuery: false,
      searching: false,
      showGroups: true,
      hasSearchResults: false,
      searchResults: []
    });
  },

  refreshSearch(query) {
    const hasQuery = Boolean(query);
    if (!hasQuery) {
      this.setData({
        hasQuery: false,
        searching: false,
        showGroups: true,
        hasSearchResults: false,
        searchResults: []
      });
      return;
    }

    const results = this.data.regions
      .filter(item => item.search_text.indexOf(query) !== -1)
      .slice(0, 60)
      .map(item => decorateRegion(item, this.data.selectedCode));

    this.setData({
      hasQuery,
      searching: true,
      showGroups: false,
      hasSearchResults: results.length > 0,
      searchResults: results
    });
  },

  toggleGroup(e) {
    const code = e.currentTarget.dataset.code;
    const groups = this.data.groups.map(item => {
      if (item.region_code !== code) return item;
      const expanded = !item.expanded;
      return {
        ...item,
        expanded,
        toggleText: expanded ? '收起' : '展开'
      };
    });
    this.setData({ groups });
  },

  chooseRegion(e) {
    const code = e.currentTarget.dataset.code;
    const region = this.data.regions.find(item => item.region_code === code);
    if (!region) return;

    wx.setStorageSync('selected_region', {
      region_code: region.region_code,
      region_name: region.region_name,
      short_name: region.short_name,
      draw_mode: region.draw_mode || '',
      program_status: region.program_status || '',
      can_query: region.can_query !== false,
      query_method: region.query_method || '',
      special_match_enabled: Boolean(region.special_match_enabled),
      requires_phone_fragment: Boolean(region.requires_phone_fragment),
      requires_name_initial: Boolean(region.requires_name_initial),
      phone_prefix_length: region.phone_prefix_length || 3,
      phone_suffix_length: region.phone_suffix_length || 4
    });

    this.setData({
      selectedCode: region.region_code,
      groups: buildGroups(this.data.regions, region.region_code, getExpandedMap(this.data.groups)),
      allRegionCards: this.data.regions.map(item => decorateRegion(item, region.region_code)),
      searchResults: this.data.searchResults.map(item => decorateRegion(item, region.region_code))
    });

    wx.showToast({ title: '已选择', icon: 'success', duration: 600 });
    const pages = getCurrentPages();
    if (pages.length > 1) {
      wx.navigateBack({ delta: 1 });
    } else {
      wx.redirectTo({ url: '/pages/index/index' });
    }
  },

  goRule(e) {
    const code = e.currentTarget.dataset.code;
    if (!code) return;
    wx.navigateTo({ url: `/pages/region-rule/region-rule?code=${code}` });
  }
});

function normalizeRegions(list) {
  const source = Array.isArray(list) ? list : [];
  const map = {};
  visibleFallbackRegions.forEach(item => {
    map[item.region_code] = { ...item };
  });
  source.forEach(item => {
    const code = String((item && item.region_code) || '').trim();
    if (!isPilotRegionCode(code)) return;
    map[code] = { ...(map[code] || {}), ...item };
  });

  return Object.keys(map)
    .map(code => {
      const decorated = decoratePilotRegion(map[code]);
      if (!decorated) return null;
      const name = decorated.region_name || decorated.short_name || code;
      const shortName = decorated.short_name || decorated.region_short || '';
      return {
        ...decorated,
        sort_index: pilotSortIndex(code),
        search_text: `${name}${shortName}${code}${decorated.group_title || ''}`
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.sort_index - b.sort_index);
}

function mergeRegionSources(baseList, cloudList) {
  const map = {};
  (baseList || []).forEach(item => {
    if (item && item.region_code) map[item.region_code] = { ...item };
  });
  (cloudList || []).forEach(item => {
    const code = String((item && item.region_code) || '').trim();
    if (!isPilotRegionCode(code)) return;
    map[code] = {
      ...(map[code] || {}),
      ...item
    };
  });
  return Object.keys(map).map(code => map[code]);
}

function buildGroups(regions, selectedCode, expandedMap) {
  const regionMap = regions.reduce((map, item) => {
    map[item.region_code] = item;
    return map;
  }, {});

  return PILOT_REGION_GROUPS.map(group => {
    const children = group.codes
      .map(code => regionMap[code])
      .filter(Boolean)
      .map(item => decorateRegion(item, selectedCode));
    const hasSelectedChild = children.some(child => child.region_code === selectedCode);
    const remembered = Object.prototype.hasOwnProperty.call(expandedMap, group.key)
      ? Boolean(expandedMap[group.key])
      : null;
    const expanded = remembered === null ? true : remembered || hasSelectedChild;
    return {
      region_code: group.key,
      groupTitle: group.title,
      groupSubtitle: group.subtitle,
      children,
      expanded,
      hasChildren: children.length > 0,
      childCountText: `${children.length} 个地区`,
      toggleText: expanded ? '收起' : '展开'
    };
  }).filter(group => group.children.length > 0);
}

function decorateRegion(item, selectedCode) {
  const isSelected = item.region_code === selectedCode;
  const ruleName = item.region_name || item.short_name || '本地区';
  const drawModeText = drawModeLabel(item.draw_mode);
  const statusText = item.status_text || (item.can_query ? '可查询' : '待整理数据');
  return {
    ...item,
    ruleTitle: `《${ruleName}有奖发票规则》`,
    drawModeText,
    statusText,
    statusClass: item.can_query ? 'status-pill ready' : 'status-pill pending',
    selectedText: isSelected ? '已选择' : '选择',
    selectedClass: isSelected ? 'region-card selected' : 'region-card',
    childSelectedClass: isSelected ? 'child-region selected' : 'child-region'
  };
}

function drawModeLabel(mode) {
  const value = String(mode || '').toLowerCase();
  if (value === 'instant') return '采用：即时';
  if (value === 'scheduled') return '采用：定期';
  if (value === 'hybrid') return '采用：即时 + 定期';
  return '采用：未知';
}

function getExpandedMap(groups) {
  return (groups || []).reduce((map, item) => {
    map[item.region_code] = Boolean(item.expanded);
    return map;
  }, {});
}

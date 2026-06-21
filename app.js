App({
  globalData: {
    disclaimerText: '免责提示：本小程序仅人工整理各地税务局公开有奖发票活动公告，数据存在延迟、遗漏，查询结果仅供参考，不具备官方法律效力。发票真伪、兑奖资格请以当地税务大厅 / 国家税务总局官方渠道为准。本工具不提供发票核验、税务业务办理服务。',
    dataSourceNote: '数据为人工定期手动整理，非实时同步。'
  },

  onLaunch() {
    if (wx.cloud) {
      wx.cloud.init({
        traceUser: false
      });
    }
  }
});

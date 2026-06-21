const app = getApp();

Page({
  data: {
    disclaimerText: '',
    dataSourceNote: ''
  },

  onLoad() {
    this.setData({
      disclaimerText: app.globalData.disclaimerText,
      dataSourceNote: app.globalData.dataSourceNote
    });
  },

  clearLocal() {
    wx.removeStorageSync('last_query_result');
    wx.removeStorageSync('selected_region');
    wx.removeStorageSync('subscribed_draw_notices');
    wx.showToast({ title: '已清除', icon: 'success' });
  }
});

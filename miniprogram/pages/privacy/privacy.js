Page({
  onAgree() {
    wx.setStorageSync('privacyAgreed', true)
    wx.reLaunch({
      url: '/pages/index/index'
    })
  },

  onDisagree() {
    wx.showModal({
      title: '需要同意隐私政策',
      content: '不同意时无法使用需要联网的 OneNote 问答、每日一言、基金行情和 License 管理功能。',
      confirmText: '退出',
      success(res) {
        if (res.confirm && typeof wx.exitMiniProgram === 'function') {
          wx.exitMiniProgram({})
        }
      }
    })
  }
})

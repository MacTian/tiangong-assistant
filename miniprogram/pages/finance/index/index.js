const { getFundData } = require('../../../utils/fund-api')
const { mergeFundData, unavailableFundView, calcSummary: buildSummary } = require('../../../utils/fund-model')
const { loadHoliday, isDuringTrading } = require('../../../utils/trade-date')

const HOLDINGS_KEY = 'finance_holdings'

Page({
  data: {
    loading: true,
    list: [],
    summary: {
      totalAmount: '--', totalGains: '--', totalGainsRate: '--',
      todayGains: '--', todayGainsRate: '--', fundCount: 0
    },
    trading: false,
    autoRefresh: true,
    showAmount: true,
    sortAsc: true,
    lastUpdate: '',
    errorMsg: '',
    timer: null
  },

  onShow() {
    this._hidden = false
    this.loadHoldings()
    this.initializeTrading()
    return this.refreshData()
  },

  async initializeTrading() {
    await loadHoliday()
    if (this._hidden) return
    this.setData({ trading: isDuringTrading() })
    this.startAutoRefresh()
  },

  onHide() {
    this._hidden = true
    this.stopAutoRefresh()
  },

  onUnload() {
    this._hidden = true
    this.stopAutoRefresh()
  },

  onPullDownRefresh() {
    this.refreshData().then(() => wx.stopPullDownRefresh())
  },

  loadHoldings() {
    const holdings = wx.getStorageSync(HOLDINGS_KEY) || []
    this.setData({ holdings })
  },

  async refreshData() {
    const holdings = this.data.holdings || []
    const sequence = (this._refreshSequence || 0) + 1
    this._refreshSequence = sequence
    if (holdings.length === 0) {
      this.setData({
        loading: false,
        list: [],
        errorMsg: '',
        summary: { totalAmount: '--', totalGains: '--', totalGainsRate: '--', todayGains: '--', todayGainsRate: '--', fundCount: 0 }
      })
      return
    }

    this.setData({ loading: true, errorMsg: '' })
    try {
      const result = await getFundData(holdings.map(h => h.code).join(','))
      if (sequence !== this._refreshSequence) return
      const byCode = new Map((result.items || []).map(item => [item.fundcode, item]))
      const failures = new Map((result.failures || []).map(item => [item.code, item.error]))
      const list = holdings.map(holding => {
        const quote = byCode.get(holding.code)
        if (quote) return { ...mergeFundData(quote, holding), sectors: holding.sectors || [] }
        return unavailableFundView(holding, failures.get(holding.code))
      })

      const sortAsc = this.data.sortAsc
      list.sort((a, b) => sortAsc ? (a.gszzl || 0) - (b.gszzl || 0) : (b.gszzl || 0) - (a.gszzl || 0))
      const updateTime = list.find(item => item.hasQuote && item.gztime)
      const failedCount = (result.failures || []).length
      const errorMsg = failedCount > 0 ? `${failedCount} 只基金行情获取失败，汇总暂不可用，请稍后重试。` : ''
      this.setData({
        list,
        loading: false,
        trading: isDuringTrading(),
        lastUpdate: updateTime ? updateTime.gztime : '',
        errorMsg
      })
      this.calcSummary(list, failedCount > 0)
      if (failedCount > 0) wx.showToast({ title: '部分行情获取失败', icon: 'none' })
    } catch (err) {
      if (sequence !== this._refreshSequence) return
      console.error('刷新基金数据失败:', err)
      const list = holdings.map(holding => unavailableFundView(holding, '行情获取失败'))
      this.setData({ list, loading: false, errorMsg: '行情获取失败，请稍后重试。', lastUpdate: '' })
      this.calcSummary(list, true)
      wx.showToast({ title: '行情获取失败，请稍后重试', icon: 'none' })
    }
  },

  calcSummary(list, incomplete) {
    this.setData({ summary: buildSummary(list, { incomplete: !!incomplete }) })
  },

  onToggleAmount() {
    this.setData({ showAmount: !this.data.showAmount })
  },

  onToggleSort() {
    const sortAsc = !this.data.sortAsc
    const list = this.data.list.slice().sort((a, b) => sortAsc ? (a.gszzl || 0) - (b.gszzl || 0) : (b.gszzl || 0) - (a.gszzl || 0))
    this.setData({ sortAsc, list })
  },

  startAutoRefresh() {
    this.stopAutoRefresh()
    if (!this.data.autoRefresh || !isDuringTrading()) return
    if (this.data.timer) return
    const timer = setInterval(() => {
      if (!this.data.loading && !this._hidden) this.refreshData()
    }, 60000)
    this.setData({ timer })
  },

  stopAutoRefresh() {
    if (this.data.timer) {
      clearInterval(this.data.timer)
      this.setData({ timer: null })
    }
  },

  onToggleRefresh() {
    const autoRefresh = !this.data.autoRefresh
    this.setData({ autoRefresh })
    if (autoRefresh) {
      this.startAutoRefresh()
      wx.showToast({ title: '已开启自动刷新', icon: 'none' })
    } else {
      this.stopAutoRefresh()
      wx.showToast({ title: '已暂停自动刷新', icon: 'none' })
    }
  },

  onTapFund(e) {
    wx.navigateTo({ url: `/pages/finance/detail/detail?code=${encodeURIComponent(e.currentTarget.dataset.code)}` })
  },

  onLongPressFund(e) {
    const { code, name } = e.currentTarget.dataset
    wx.showModal({
      title: '提示',
      content: `确定删除${name}？删除后持仓数据将丢失`,
      success: (res) => { if (res.confirm) this.deleteFund(code) }
    })
  },

  deleteFund(code) {
    const holdings = (this.data.holdings || []).filter(h => h.code !== code)
    wx.setStorageSync(HOLDINGS_KEY, holdings)
    this.setData({ holdings })
    this.refreshData()
    wx.showToast({ title: '已删除', icon: 'success' })
  },

  goAdd() {
    wx.navigateTo({ url: '/pages/finance/add/add' })
  }
})

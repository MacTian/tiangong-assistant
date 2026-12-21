const { getFundData, getFundNavHistory } = require('../../../utils/fund-api')
const { mergeFundData, unavailableFundView } = require('../../../utils/fund-model')
const { drawLineChart } = require('../../../utils/canvas-chart')

const HOLDINGS_KEY = 'finance_holdings'

Page({
  data: {
    loading: true,
    fund: null,
    chartDays: 7,
    chartData: [],
    trendRate: '',
    quoteError: '',
    chartError: '',
    chartLoading: false
  },

  onLoad(options) {
    this.code = options.code
  },

  onShow() {
    this._hidden = false
    this.loadFund()
  },

  onHide() {
    this._hidden = true
  },

  onUnload() {
    this._hidden = true
    this._fundSequence = (this._fundSequence || 0) + 1
    this._chartSequence = (this._chartSequence || 0) + 1
  },

  async loadFund() {
    const holdings = wx.getStorageSync(HOLDINGS_KEY) || []
    const holding = holdings.find(h => h.code === this.code)
    if (!holding) {
      wx.showToast({ title: '基金不存在', icon: 'none' })
      wx.navigateBack()
      return
    }

    const sequence = (this._fundSequence || 0) + 1
    this._fundSequence = sequence
    this.setData({ loading: true, quoteError: '' })
    try {
      const result = await getFundData(this.code)
      if (sequence !== this._fundSequence || this._hidden) return
      const quote = (result.items || [])[0]
      const failure = (result.failures || [])[0]
      const fund = quote
        ? mergeFundData(quote, holding)
        : unavailableFundView(holding, (failure && failure.error) || '行情暂不可用')
      this.setData({ fund, loading: false, quoteError: fund.hasQuote ? '' : (fund.quoteError || '行情暂不可用') })
    } catch (err) {
      if (sequence !== this._fundSequence || this._hidden) return
      console.error('加载基金详情失败:', err)
      this.setData({ fund: unavailableFundView(holding, '行情获取失败'), loading: false, quoteError: '行情获取失败，请稍后重试' })
    }
    if (sequence === this._fundSequence && !this._hidden) this.loadChart()
  },

  async loadChart() {
    const sequence = (this._chartSequence || 0) + 1
    this._chartSequence = sequence
    const days = this.data.chartDays
    this.setData({ chartError: '', chartData: [], trendRate: '', chartLoading: true })
    try {
      const data = await getFundNavHistory(this.code, days)
      if (sequence !== this._chartSequence || this._hidden) return
      let trendRate = ''
      if (data && data.length >= 2) {
        const first = data[0].nav
        const last = data[data.length - 1].nav
        if (first > 0) trendRate = Number(((last - first) / first * 100).toFixed(2))
      }
      this.setData({ chartData: data, trendRate, chartLoading: false, chartError: '' })
      this.drawChart(data)
    } catch (err) {
      if (sequence !== this._chartSequence || this._hidden) return
      console.error('加载历史净值失败:', err)
      this.setData({ chartData: [], trendRate: '', chartLoading: false, chartError: '净值走势加载失败，请稍后重试' })
      this.drawChart([])
    }
  },

  drawChart(rawData) {
    const data = rawData.map(item => ({ label: item.date, value: item.nav }))
    const query = wx.createSelectorQuery().in(this)
    query.select('#chart-canvas').fields({ node: true, size: true }).exec((res) => {
      if (!res || !res[0] || !res[0].node) return
      const canvas = res[0].node
      const ctx = canvas.getContext('2d')
      const dpr = wx.getSystemInfoSync().pixelRatio
      const width = res[0].width
      const height = res[0].height
      canvas.width = width * dpr
      canvas.height = height * dpr
      ctx.scale(dpr, dpr)
      drawLineChart(ctx, canvas, data, {
        lineColor: '#3498db', pointColor: '#3498db', bgColor: '#ffffff',
        width, height, showLabels: true
      })
    })
  },

  onSwitchDays(e) {
    const days = parseInt(e.currentTarget.dataset.days, 10)
    if (!Number.isFinite(days) || days === this.data.chartDays) return
    this.setData({ chartDays: days })
    this.loadChart()
  },

  goEdit() {
    const fund = this.data.fund
    const nav = fund.currentNav || (fund.hasReplace ? fund.dwjz : fund.gsz)
    wx.navigateTo({ url: `/pages/finance/edit/edit?code=${encodeURIComponent(this.code)}&nav=${nav}` })
  },

  onDelete() {
    const fund = this.data.fund
    wx.showModal({
      title: '提示',
      content: `确定删除${fund.name}？删除后持仓数据将丢失`,
      success: (res) => {
        if (!res.confirm) return
        const holdings = wx.getStorageSync(HOLDINGS_KEY) || []
        wx.setStorageSync(HOLDINGS_KEY, holdings.filter(h => h.code !== this.code))
        wx.showToast({ title: '已删除', icon: 'success' })
        setTimeout(() => wx.navigateBack(), 1500)
      }
    })
  }
})

'use strict'

;(() => {
  const params = new URLSearchParams(location.search)
  const code = params.get('code') || ''
  const host = params.get('host') || ''
  const retryIn = Math.max(5, Math.min(Number(params.get('retryIn')) || 15, 300))
  const desktop = window.fanmengDesktop
  const $ = (id) => document.getElementById(id)

  const num = Number(code)
  let title = '暂时无法连接到 Eevee'
  let detail = '服务器暂时无法访问，请稍后重试。'
  let autoRetry = true
  if (code === 'crashed') {
    title = '页面意外退出'
    detail = '页面进程意外结束，重新连接即可继续使用。'
  } else if (num === -106) {
    title = '网络已断开'
    detail = '请检查网络连接，网络恢复后会自动重新连接。'
  } else if (num === -105 || num === -137) {
    detail = '无法解析服务器地址，请检查网络或「服务器设置」里的地址。'
  } else if (num <= -200 && num > -300) {
    title = '连接不安全'
    detail = '服务器证书无效或已过期。为保护你的数据，客户端已停止连接，请联系管理员处理。'
    autoRetry = false
  } else if (num === 502 || num === 503 || num === 504) {
    title = '服务器正在维护'
    detail = '服务器正在升级或暂时繁忙，请稍后再试。'
  }

  $('title').textContent = title
  $('detail').textContent = detail
  $('meta').textContent = [host && `服务器 ${host}`, code && `错误代码 ${code}`].filter(Boolean).join(' · ')
  document.title = `${title} · Eevee`

  let retrying = false
  let retryGuardTimer = null
  let countdownTimer = null

  const clearTimers = () => {
    if (retryGuardTimer) {
      clearTimeout(retryGuardTimer)
      retryGuardTimer = null
    }
    if (countdownTimer) {
      clearTimeout(countdownTimer)
      countdownTimer = null
    }
  }

  const startCountdown = () => {
    if (!autoRetry || retrying) return
    if (countdownTimer) {
      clearTimeout(countdownTimer)
      countdownTimer = null
    }
    let left = retryIn
    const tick = () => {
      if (retrying) return
      if (left <= 0) {
        retry()
        return
      }
      $('countdown').textContent = `${left} 秒后自动重试`
      left -= 1
      countdownTimer = setTimeout(tick, 1000)
    }
    tick()
  }

  const resetRetry = (hint = '') => {
    clearTimers()
    retrying = false
    $('retry').disabled = false
    $('retry').textContent = '重新连接'
    if (hint) $('countdown').textContent = hint
    startCountdown()
  }

  const retry = () => {
    if (retrying || !desktop) return
    clearTimers()
    retrying = true
    $('retry').disabled = true
    $('retry').textContent = '正在连接…'
    $('countdown').textContent = ''
    // 兜底超时：若目标页加载被取消或静默卡住而未触发跳转，自动解锁按钮避免永久卡死。
    retryGuardTimer = setTimeout(() => {
      if (retrying) resetRetry('连接超时，请再次尝试')
    }, 15000)
    Promise.resolve(desktop.retry())
      .then((result) => {
        if (result && result.ok === false) {
          resetRetry('连接失败，请稍后重试')
        }
      })
      .catch(() => {
        resetRetry('连接失败，请稍后重试')
      })
  }

  $('retry').addEventListener('click', retry)
  $('settings').addEventListener('click', () => desktop && desktop.openSettings())
  window.addEventListener('online', retry)

  startCountdown()
})()

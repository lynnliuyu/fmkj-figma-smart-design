'use client'

import { useCallback, useEffect, useState, type ReactNode } from 'react'
import Image from 'next/image'
import {
  AlertCircle,
  CheckCircle2,
  Gift,
  KeyRound,
  Loader2,
  LogIn,
  Mail,
  Phone,
  QrCode,
  RefreshCw,
  ShieldCheck,
  UserPlus,
  UserRound,
} from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { Field, FieldLabel } from '@astryxdesign/core/Field'
import { TextInput } from '@astryxdesign/core/TextInput'
import { Tab, TabList } from '@astryxdesign/core/TabList'
import {
  isExpressRoutePath,
  isMarketplaceRoutePath,
  isPublicWebLoginPath,
} from '@/lib/workspace-access'

/** 邮箱格式：够用的严格校验（本地部分非空、单个 @、域名带点且无空白）。 */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

const LOGIN_METHOD_KEY = 'fmkj-login-method'
const authEndpoint = (base: string, redirectTo: string) =>
  isPublicWebLoginPath(redirectTo) ? `${base}?from=${encodeURIComponent(redirectTo)}` : base
const rememberMethod = (method: 'wechat' | 'password') => {
  try {
    window.localStorage.setItem(LOGIN_METHOD_KEY, method)
  } catch {}
}

async function requestIframeStorageAccess() {
  if (
    typeof document !== 'undefined' &&
    window.self !== window.top &&
    'requestStorageAccess' in document
  ) {
    await (document as Document & { requestStorageAccess?: () => Promise<void> })
      .requestStorageAccess?.()
      .catch(() => {})
  }
}

function IconTextField({
  id,
  label,
  icon,
  inputLabel,
  type = 'text',
  placeholder,
  autoComplete,
  inputMode,
  hasAutoFocus,
  controlClassName = 'h-10 rounded-lg pl-9',
  value,
  onChange,
}: {
  id: string
  label: string
  icon: ReactNode
  inputLabel?: string
  type?: 'text' | 'email' | 'password' | 'tel'
  placeholder: string
  autoComplete?: string
  inputMode?: 'email' | 'numeric'
  hasAutoFocus?: boolean
  controlClassName?: string
  value: string
  onChange: (v: string) => void
}) {
  return (
    <div className="grid gap-2">
      <Field label={label} inputID={id}>
        <div className="relative">
          <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground [&_svg]:size-4">
            {icon}
          </span>
          <TextInput
            id={id}
            label={inputLabel ?? placeholder}
            isLabelHidden
            type={type}
            controlClassName={controlClassName}
            placeholder={placeholder}
            autoComplete={autoComplete}
            inputMode={inputMode}
            hasAutoFocus={hasAutoFocus}
            value={value}
            onChange={onChange}
          />
        </div>
      </Field>
    </div>
  )
}

function OtpRow({
  id,
  value,
  sending,
  countdown,
  onChange,
  onSend,
}: {
  id: string
  value: string
  sending: boolean
  countdown: number
  onChange: (v: string) => void
  onSend: () => void
}) {
  return (
    <div className="grid gap-2">
      <FieldLabel label="邮箱验证码" inputID={id} />
      <div className="flex gap-2">
        <div className="relative flex-1">
          <ShieldCheck className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <TextInput
            id={id}
            label="6位数字验证码"
            isLabelHidden
            type="text"
            controlClassName="h-10 rounded-lg pl-9 font-mono tracking-widest"
            inputMode="numeric"
            placeholder="6位数字验证码"
            value={value}
            onChange={(v) => onChange(v.replace(/\D/g, '').slice(0, 6))}
          />
        </div>
        <Button
          type="button"
          variant="secondary"
          className="h-10 shrink-0 rounded-lg px-3.5 text-xs"
          isDisabled={sending || countdown > 0}
          isLoading={sending}
          onClick={onSend}
          label={countdown > 0 ? `${countdown}s 后重发` : '获取验证码'}
        />
      </div>
    </div>
  )
}

/**
 * 登录表单。qrAvailable 由服务端判断（见 qrLoginAvailable）：只有小程序连接的那台服务器才显示扫码登录；
 * 其他环境（Figma Make 预览、Figma 托管站点、本地开发）直接显示邮箱密码表单。
 */
export function LoginForm({
  redirectTo,
  qrAvailable,
  otpRequired = false,
  previewDemo = false,
  initialMode = 'login',
  initialCode = '',
}: {
  redirectTo: string
  qrAvailable: boolean
  otpRequired?: boolean
  previewDemo?: boolean
  initialMode?: 'login' | 'register'
  initialCode?: string
}) {
  const [authMode, setAuthMode] = useState<'login' | 'register' | 'reset'>(initialMode)
  const [loginTab, setLoginTab] = useState<'wechat' | 'password'>(
    qrAvailable ? 'wechat' : 'password',
  )
  useEffect(() => {
    if (!qrAvailable) return
    try {
      if (window.localStorage.getItem(LOGIN_METHOD_KEY) === 'password') setLoginTab('password')
    } catch {}
  }, [qrAvailable])
  const [email, setEmail] = useState(previewDemo ? 'demo@fmkj.dev' : '')
  const [password, setPassword] = useState(previewDemo ? 'demo1234' : '')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [otpCode, setOtpCode] = useState('')
  const [sendingOtp, setSendingOtp] = useState(false)
  const [countdown, setCountdown] = useState(0)
  const [redeemCode, setRedeemCode] = useState(initialCode)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (countdown <= 0) return
    const t = setTimeout(() => setCountdown((c) => c - 1), 1000)
    return () => clearTimeout(t)
  }, [countdown])

  const submitAuth = async (opts: {
    endpoint: string
    payload: Record<string, unknown>
    fallbackError: string
    credentials?: RequestCredentials
    requestStorage?: boolean
    saveMethod?: boolean
    replace?: boolean
  }) => {
    setLoading(true)
    setError('')
    try {
      if (opts.requestStorage) await requestIframeStorageAccess()
      const res = await fetch(authEndpoint(opts.endpoint, redirectTo), {
        method: 'POST',
        ...(opts.credentials ? { credentials: opts.credentials } : {}),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(opts.payload),
      })
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) {
        setError(data.error ?? opts.fallbackError)
        setLoading(false)
        return
      }
      if (opts.saveMethod) rememberMethod('password')
      if (opts.replace) window.location.replace(redirectTo)
      else window.location.assign(redirectTo)
    } catch {
      setError('网络错误，请稍后重试')
      setLoading(false)
    }
  }

  async function handleSendOtp(purpose: 'register' | 'reset') {
    if (!email.trim()) return setError('请先输入邮箱地址')
    if (!EMAIL_RE.test(email.trim())) return setError('邮箱格式不正确，请检查后重试')
    setSendingOtp(true)
    setError('')
    try {
      const res = await fetch('/auth/send-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), purpose }),
      })
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) return setError(data.error ?? '验证码发送失败，请稍后重试')
      setCountdown(60)
    } catch {
      setError('网络错误，请稍后重试')
    } finally {
      setSendingOtp(false)
    }
  }

  // 小程序扫码登录状态
  const [qrTicket, setQrTicket] = useState<string | null>(null)
  const [qrImage, setQrImage] = useState<string | null>(null)
  const [qrPreferMode, setQrPreferMode] = useState<'wxacode' | 'qrcode'>('wxacode')
  const [qrStatus, setQrStatus] = useState<'loading' | 'pending' | 'confirmed' | 'expired'>(
    'loading',
  )

  const createQr = useCallback(
    async (modeOverride?: 'wxacode' | 'qrcode') => {
      setQrStatus('loading')
      setError('')
      try {
        const res = await fetch('/auth/wechat/qr', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ redirectTo, preferMode: modeOverride ?? qrPreferMode }),
        })
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean
          ticket?: string
          qrImage?: string
        } | null
        if (!res.ok || !data?.ok || !data.ticket || !data.qrImage) return setQrStatus('expired')
        setQrTicket(data.ticket)
        setQrImage(data.qrImage)
        setQrStatus('pending')
      } catch {
        setQrStatus('expired')
      }
    },
    [redirectTo, qrPreferMode],
  )

  useEffect(() => {
    if (qrAvailable && loginTab === 'wechat') void createQr()
  }, [qrAvailable, loginTab, createQr])

  useEffect(() => {
    if (loginTab !== 'wechat' || qrStatus !== 'pending' || !qrTicket) return
    const timer = setInterval(async () => {
      try {
        const res = await fetch(`/auth/wechat/qr?ticket=${encodeURIComponent(qrTicket)}`, {
          cache: 'no-store',
        })
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean
          status?: 'pending' | 'confirmed' | 'expired'
          redirectTo?: string
          error?: string
        } | null
        if (!data) return
        if (data.status === 'confirmed') {
          setQrStatus('confirmed')
          clearInterval(timer)
          rememberMethod('wechat')
          window.location.assign(data.redirectTo || redirectTo)
        } else if (data.status === 'expired') {
          setQrStatus('expired')
          if (data.error) setError(data.error)
          clearInterval(timer)
        }
      } catch {
        // 忽略偶发网络抖动，继续轮询
      }
    }, 1500)
    return () => clearInterval(timer)
  }, [loginTab, qrStatus, qrTicket, redirectTo])

  async function doLogin(targetEmail: string, targetPassword: string) {
    if (!targetEmail.trim() || !targetPassword) return setError('请输入邮箱和密码')
    if (!EMAIL_RE.test(targetEmail.trim())) return setError('邮箱格式不正确，请检查后重试')
    await submitAuth({
      endpoint: '/auth/login',
      payload: { email: targetEmail.trim(), password: targetPassword, redirectTo },
      fallbackError: '登录失败，请重试',
      credentials: 'include',
      requestStorage: true,
      saveMethod: true,
      replace: true,
    })
  }

  async function submitRegister(event: React.FormEvent) {
    event.preventDefault()
    if (!name.trim()) return setError('请输入你的姓名或工作室名称')
    if (!email.trim()) return setError('请输入邮箱地址')
    if (!EMAIL_RE.test(email.trim())) return setError('邮箱格式不正确，请检查后重试')
    if (otpRequired && !/^\d{6}$/.test(otpCode.trim())) return setError('请输入 6 位数字邮箱验证码')
    if (!password || password.length < 8) return setError('密码长度至少为 8 位')
    await submitAuth({
      endpoint: '/auth/register',
      payload: {
        name: name.trim(),
        email: email.trim(),
        code: otpCode.trim() || undefined,
        password,
        phone: phone.trim() || undefined,
        redeemCode: redeemCode.trim() || undefined,
        redirectTo,
      },
      fallbackError: '注册失败，请重试',
      requestStorage: true,
      saveMethod: true,
    })
  }

  async function submitReset(event: React.FormEvent) {
    event.preventDefault()
    if (!email.trim()) return setError('请输入注册邮箱')
    if (!EMAIL_RE.test(email.trim())) return setError('邮箱格式不正确，请检查后重试')
    if (!/^\d{6}$/.test(otpCode.trim())) return setError('请输入 6 位数字邮箱验证码')
    if (!password || password.length < 8) return setError('新密码长度至少为 8 位')
    await submitAuth({
      endpoint: '/auth/reset-password',
      payload: { email: email.trim(), code: otpCode.trim(), password, redirectTo },
      fallbackError: '重置失败，请重试',
    })
  }

  const updateAndClear = (setter: (v: string) => void) => (v: string) => {
    setter(v)
    setError('')
  }

  const errorAlert = error ? (
    <div
      role="alert"
      className="flex items-center gap-2 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive-strong"
    >
      <AlertCircle className="size-4 shrink-0" />
      {error}
    </div>
  ) : null

  const passwordForm = (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault()
        void doLogin(email, password)
      }}
      noValidate
    >
      {errorAlert}
      <IconTextField
        id="email"
        label="邮箱"
        inputLabel="邮箱"
        icon={<Mail />}
        type="email"
        controlClassName="h-10 rounded-[10px] pl-9"
        placeholder="name@example.com"
        autoComplete="email"
        inputMode="email"
        hasAutoFocus={!qrAvailable}
        value={email}
        onChange={updateAndClear(setEmail)}
      />
      <div className="grid gap-2">
        <div className="flex items-center justify-between">
          <FieldLabel label="密码" inputID="password" />
          {otpRequired ? (
            <Button
              type="button"
              variant="ghost"
              className="h-auto p-0 text-xs font-normal text-muted-foreground hover:text-foreground"
              onClick={() => {
                setAuthMode('reset')
                setPassword('')
                setOtpCode('')
                setError('')
              }}
              label="忘记密码？"
            />
          ) : null}
        </div>
        <div className="relative">
          <KeyRound className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <TextInput
            id="password"
            label="输入密码"
            isLabelHidden
            type="password"
            controlClassName="h-10 rounded-[10px] pl-9"
            placeholder="输入密码"
            autoComplete="current-password"
            value={password}
            onChange={updateAndClear(setPassword)}
          />
        </div>
      </div>
      <Button
        type="submit"
        className="h-10 w-full rounded-[10px] bg-primary text-primary-foreground hover:bg-[#0077ED]"
        isDisabled={loading}
        isLoading={loading}
        icon={<LogIn />}
        label={loading ? '登录中' : '登录'}
      />
      {previewDemo ? (
        <div className="space-y-2 rounded-2xl bg-canvas/80 p-3.5 text-xs ring-1 ring-border">
          <div className="flex items-center justify-between text-muted-foreground">
            <span>预览环境快捷体验账号</span>
            <span className="font-mono text-xs">密码：demo1234</span>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {[
              { mail: 'demo@fmkj.dev', label: '演示管理员登录' },
              { mail: 'sales@fmkj.dev', label: '销售小王登录' },
            ].map((demo) => (
              <Button
                key={demo.mail}
                type="button"
                variant="secondary"
                size="sm"
                isDisabled={loading}
                onClick={() => {
                  setEmail(demo.mail)
                  setPassword('demo1234')
                  void doLogin(demo.mail, 'demo1234')
                }}
                className="h-8 text-xs"
                label={demo.label}
              />
            ))}
          </div>
        </div>
      ) : null}
    </form>
  )

  const registerForm = (
    <form className="space-y-4" onSubmit={submitRegister} noValidate>
      {errorAlert}
      <IconTextField
        id="reg-name"
        label="你的称呼"
        icon={<UserRound />}
        placeholder="例如：林先生 / 观云府新家"
        autoComplete="name"
        hasAutoFocus
        value={name}
        onChange={updateAndClear(setName)}
      />
      <IconTextField
        id="reg-email"
        label="邮箱"
        icon={<Mail />}
        type="email"
        placeholder="name@example.com"
        autoComplete="email"
        value={email}
        onChange={updateAndClear(setEmail)}
      />
      {otpRequired ? (
        <OtpRow
          id="reg-otp"
          value={otpCode}
          sending={sendingOtp}
          countdown={countdown}
          onChange={updateAndClear(setOtpCode)}
          onSend={() => void handleSendOtp('register')}
        />
      ) : null}
      <IconTextField
        id="reg-password"
        label="设置密码"
        icon={<KeyRound />}
        type="password"
        placeholder="至少 8 位密码"
        autoComplete="new-password"
        value={password}
        onChange={updateAndClear(setPassword)}
      />
      {/* 375px 窄屏单列（#291）：原来固定两列，手机上一格只有 ~150px，输入内容被截断 */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <IconTextField
          id="reg-phone"
          label="手机号（选填）"
          icon={<Phone />}
          type="tel"
          placeholder="方便接收方案通知"
          autoComplete="tel"
          value={phone}
          onChange={setPhone}
        />
        <IconTextField
          id="reg-code"
          label="兑换码（选填）"
          icon={<Gift />}
          controlClassName="h-10 rounded-lg pl-9 font-mono uppercase"
          placeholder="FMKJ-..."
          value={redeemCode}
          onChange={(v) => setRedeemCode(v.toUpperCase())}
        />
      </div>
      <Button
        type="submit"
        className="h-10 w-full rounded-lg bg-primary text-primary-foreground hover:bg-primary/90"
        isDisabled={loading}
        isLoading={loading}
        icon={<UserPlus />}
        label={
          loading
            ? '正在创建账号…'
            : isExpressRoutePath(redirectTo)
              ? '注册并继续极速出方案'
              : isMarketplaceRoutePath(redirectTo)
                ? '注册并继续入驻 / 接单'
                : '注册并进入工作台'
        }
      />
    </form>
  )

  const isExpressLogin = isExpressRoutePath(redirectTo)
  const isMarketplaceLogin = isMarketplaceRoutePath(redirectTo)

  return (
    <div className="space-y-6">
      <div className="space-y-2 text-center">
        <h1 className="text-3xl font-medium tracking-tight">
          {authMode === 'register'
            ? '注册繁梦空间'
            : authMode === 'reset'
              ? '重置登录密码'
              : isExpressLogin
                ? '网页极速出方案'
                : isMarketplaceLogin
                  ? '合作服务商登录'
                  : '登录繁梦空间'}
        </h1>
        {isExpressLogin ? (
          <p className="rounded-lg border border-primary/20 bg-primary/5 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
            2D 手动布点、避坑体检、预算与 CAD 导出永久免费 · 登录后自动继续。新用户注册即赠{' '}
            <strong className="font-semibold text-foreground">
              首单规范复刻 + 1 次 3D 实景体验（30 积分）
            </strong>
            ，轻松看清全屋点位、预算与 3D 空间效果。
          </p>
        ) : authMode === 'register' ? (
          <p className="rounded-lg border border-primary/20 bg-primary/5 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
            2D 手动布点、避坑体检、预算与 CAD 导出永久免费，新用户注册即赠{' '}
            <strong className="font-semibold text-foreground">
              首单规范复刻 + 1 次 3D 实景体验（30 积分）
            </strong>
            （含 20 欢迎礼 + 10 邮箱绑定）。
          </p>
        ) : null}
      </div>

      {authMode === 'register' ? (
        registerForm
      ) : authMode === 'reset' ? (
        <form className="space-y-4" onSubmit={submitReset} noValidate>
          {errorAlert}
          <IconTextField
            id="reset-email"
            label="注册邮箱"
            icon={<Mail />}
            type="email"
            placeholder="name@example.com"
            autoComplete="email"
            value={email}
            onChange={updateAndClear(setEmail)}
          />
          <OtpRow
            id="reset-otp"
            value={otpCode}
            sending={sendingOtp}
            countdown={countdown}
            onChange={updateAndClear(setOtpCode)}
            onSend={() => void handleSendOtp('reset')}
          />
          <IconTextField
            id="reset-password"
            label="设置新密码"
            icon={<KeyRound />}
            type="password"
            placeholder="至少 8 位新密码"
            autoComplete="new-password"
            value={password}
            onChange={updateAndClear(setPassword)}
          />
          <Button
            type="submit"
            className="h-10 w-full rounded-lg bg-primary text-primary-foreground hover:bg-primary/90"
            isDisabled={loading}
            isLoading={loading}
            label={loading ? '正在重置密码…' : '重置密码并登录'}
          />
        </form>
      ) : qrAvailable ? (
        <div className="flex flex-col gap-6">
          <TabList
            value={loginTab}
            onChange={(v: string) => {
              setLoginTab(v === 'password' ? 'password' : 'wechat')
              setError('')
            }}
            layout="fill"
            aria-label="登录方式"
          >
            <Tab value="wechat" label="微信扫码登录" icon={<QrCode className="size-3.5" />} />
            <Tab value="password" label="邮箱密码登录" icon={<Mail className="size-3.5" />} />
          </TabList>

          {loginTab === 'wechat' ? (
            <div className="space-y-4">
              {errorAlert}
              <div className="flex flex-col items-center gap-3 rounded-2xl border bg-card p-6 text-center">
                {/* 二维码需要白底才能被稳定识别，深色模式下也保持白底 */}
                <div className="relative flex size-48 items-center justify-center overflow-hidden rounded-xl border bg-white p-2 shadow-2xs">
                  {qrStatus === 'loading' ? (
                    <Loader2 className="size-6 animate-spin text-muted-foreground" />
                  ) : qrImage ? (
                    <Image
                      src={qrImage}
                      alt="微信小程序扫码登录"
                      width={176}
                      height={176}
                      unoptimized
                      className="size-full object-contain"
                    />
                  ) : null}

                  {qrStatus === 'expired' ? (
                    <Button
                      variant="ghost"
                      onClick={() => void createQr()}
                      className="absolute inset-0 h-auto flex-col gap-2 rounded-none bg-background/90 text-xs backdrop-blur-xs hover:bg-background/95"
                      icon={<RefreshCw />}
                      label="二维码已过期，点击刷新"
                    />
                  ) : qrStatus === 'confirmed' ? (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-background/95 text-xs font-medium text-success">
                      <CheckCircle2 className="size-6" />
                      <span>扫码成功，正在进入工作台…</span>
                    </div>
                  ) : null}
                </div>

                <div className="space-y-1">
                  <div className="text-sm font-medium">请使用微信小程序扫码登录</div>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {qrPreferMode === 'wxacode'
                      ? '直接用微信扫一扫，或打开小程序点「扫码登录电脑」· 新用户首登即赠 1 次 3D 实景体验（30 积分）'
                      : '请打开小程序 → 点击首页或「我的」里的「扫码登录电脑」扫此码 · 新用户首登即赠 1 次 3D 实景体验（30 积分）'}
                  </p>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-auto p-0 text-xs text-muted-foreground hover:text-foreground"
                    onClick={() => {
                      const next = qrPreferMode === 'wxacode' ? 'qrcode' : 'wxacode'
                      setQrPreferMode(next)
                      void createQr(next)
                    }}
                    label={
                      qrPreferMode === 'wxacode'
                        ? '扫码后只进小程序没弹窗？切换为「小程序内扫码」'
                        : '切换回「微信扫一扫小程序码」'
                    }
                  />
                </div>
              </div>
            </div>
          ) : (
            passwordForm
          )}
        </div>
      ) : (
        passwordForm
      )}
      <div className="text-center text-sm text-muted-foreground">
        {authMode === 'register' || authMode === 'reset' ? (
          <p>
            {authMode === 'reset' ? '想起密码了？ ' : '已有账号？ '}
            <Button
              type="button"
              variant="ghost"
              className="h-auto p-0 text-sm font-medium text-foreground"
              onClick={() => {
                setAuthMode('login')
                setError('')
              }}
              label="直接登录"
            />
          </p>
        ) : (
          <p>
            还没有账号？{' '}
            <Button
              type="button"
              variant="ghost"
              className="h-auto p-0 text-sm font-medium text-foreground"
              onClick={() => {
                setAuthMode('register')
                if (previewDemo && email === 'demo@fmkj.dev') {
                  setEmail('')
                  setPassword('')
                }
                setError('')
              }}
              label="免费注册账号"
            />
          </p>
        )}
      </div>
    </div>
  )
}

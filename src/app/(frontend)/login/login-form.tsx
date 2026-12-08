'use client'

import { useCallback, useEffect, useState } from 'react'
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
import { isExpressRoutePath } from '@/lib/workspace-access'

/** 邮箱格式：够用的严格校验（本地部分非空、单个 @、域名带点且无空白）。 */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

const LOGIN_METHOD_KEY = 'fmkj-login-method'
const authEndpoint = (base: string, redirectTo: string) =>
  isExpressRoutePath(redirectTo) ? `${base}?from=${encodeURIComponent(redirectTo)}` : base
const rememberMethod = (method: 'wechat' | 'password') => {
  try {
    window.localStorage.setItem(LOGIN_METHOD_KEY, method)
  } catch {}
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
  // 记住上次成功登录的方式：用邮箱登录过的人下次直接看到邮箱表单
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

  async function handleSendOtp(purpose: 'register' | 'reset') {
    if (!email.trim()) {
      setError('请先输入邮箱地址')
      return
    }
    if (!EMAIL_RE.test(email.trim())) {
      setError('邮箱格式不正确，请检查后重试')
      return
    }
    setSendingOtp(true)
    setError('')
    try {
      const res = await fetch('/auth/send-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), purpose }),
      })
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) {
        setError(data.error ?? '验证码发送失败，请稍后重试')
        return
      }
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
      const activeMode = modeOverride ?? qrPreferMode
      setQrStatus('loading')
      setError('')
      try {
        const res = await fetch('/auth/wechat/qr', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ redirectTo, preferMode: activeMode }),
        })
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean
          ticket?: string
          qrImage?: string
        } | null
        if (!res.ok || !data?.ok || !data.ticket || !data.qrImage) {
          setQrStatus('expired')
          return
        }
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
    if (!targetEmail.trim() || !targetPassword) {
      setError('请输入邮箱和密码')
      return
    }
    if (!EMAIL_RE.test(targetEmail.trim())) {
      setError('邮箱格式不正确，请检查后重试')
      return
    }
    setLoading(true)
    setError('')
    try {
      if (
        typeof document !== 'undefined' &&
        window.self !== window.top &&
        'requestStorageAccess' in document
      ) {
        await (document as Document & { requestStorageAccess?: () => Promise<void> })
          .requestStorageAccess?.()
          .catch(() => {})
      }
      const response = await fetch(authEndpoint('/auth/login', redirectTo), {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: targetEmail.trim(),
          password: targetPassword,
          redirectTo,
        }),
      })
      const data = (await response.json().catch(() => ({}))) as { error?: string }
      if (!response.ok) {
        setError(data.error ?? '登录失败，请重试')
        setLoading(false)
        return
      }
      rememberMethod('password')
      window.location.replace(redirectTo)
    } catch {
      setError('网络错误，请稍后重试')
      setLoading(false)
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    await doLogin(email, password)
  }

  async function submitRegister(event: React.FormEvent) {
    event.preventDefault()
    if (!name.trim()) {
      setError('请输入你的姓名或工作室名称')
      return
    }
    if (!email.trim()) {
      setError('请输入邮箱地址')
      return
    }
    if (!EMAIL_RE.test(email.trim())) {
      setError('邮箱格式不正确，请检查后重试')
      return
    }
    if (otpRequired && !/^\d{6}$/.test(otpCode.trim())) {
      setError('请输入 6 位数字邮箱验证码')
      return
    }
    if (!password || password.length < 8) {
      setError('密码长度至少为 8 位')
      return
    }
    setLoading(true)
    setError('')
    try {
      if (
        typeof document !== 'undefined' &&
        window.self !== window.top &&
        'requestStorageAccess' in document
      ) {
        await (document as Document & { requestStorageAccess?: () => Promise<void> })
          .requestStorageAccess?.()
          .catch(() => {})
      }
      const response = await fetch(authEndpoint('/auth/register', redirectTo), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          code: otpCode.trim() || undefined,
          password,
          phone: phone.trim() || undefined,
          redeemCode: redeemCode.trim() || undefined,
          redirectTo,
        }),
      })
      const data = (await response.json().catch(() => ({}))) as { error?: string }
      if (!response.ok) {
        setError(data.error ?? '注册失败，请重试')
        setLoading(false)
        return
      }
      rememberMethod('password')
      window.location.assign(redirectTo)
    } catch {
      setError('网络错误，请稍后重试')
      setLoading(false)
    }
  }

  async function submitReset(event: React.FormEvent) {
    event.preventDefault()
    if (!email.trim()) {
      setError('请输入注册邮箱')
      return
    }
    if (!EMAIL_RE.test(email.trim())) {
      setError('邮箱格式不正确，请检查后重试')
      return
    }
    if (!/^\d{6}$/.test(otpCode.trim())) {
      setError('请输入 6 位数字邮箱验证码')
      return
    }
    if (!password || password.length < 8) {
      setError('新密码长度至少为 8 位')
      return
    }
    setLoading(true)
    setError('')
    try {
      const res = await fetch(authEndpoint('/auth/reset-password', redirectTo), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          code: otpCode.trim(),
          password,
          redirectTo,
        }),
      })
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) {
        setError(data.error ?? '重置失败，请重试')
        setLoading(false)
        return
      }
      window.location.assign(redirectTo)
    } catch {
      setError('网络错误，请稍后重试')
      setLoading(false)
    }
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
    <form className="space-y-4" onSubmit={submit} noValidate>
      {errorAlert}
      <div className="grid gap-2">
        <Field label="邮箱" inputID="email">
          <div className="relative">
            <Mail className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <TextInput
              id="email"
              label="邮箱"
              isLabelHidden
              type="email"
              controlClassName="h-10 rounded-[10px] pl-9"
              placeholder="name@example.com"
              autoComplete="email"
              inputMode="email"
              hasAutoFocus={!qrAvailable}
              value={email}
              onChange={(v) => {
                setEmail(v)
                setError('')
              }}
            />
          </div>
        </Field>
      </div>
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
            label={'输入密码'}
            isLabelHidden
            type="password"
            controlClassName="h-10 rounded-[10px] pl-9"
            placeholder="输入密码"
            autoComplete="current-password"
            value={password}
            onChange={(v) => {
              setPassword(v)
              setError('')
            }}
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
            <Button
              type="button"
              variant="secondary"
              size="sm"
              isDisabled={loading}
              onClick={() => {
                setEmail('demo@fmkj.dev')
                setPassword('demo1234')
                void doLogin('demo@fmkj.dev', 'demo1234')
              }}
              className="h-8 text-xs"
              label="演示管理员登录"
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              isDisabled={loading}
              onClick={() => {
                setEmail('sales@fmkj.dev')
                setPassword('demo1234')
                void doLogin('sales@fmkj.dev', 'demo1234')
              }}
              className="h-8 text-xs"
              label="销售小王登录"
            />
          </div>
        </div>
      ) : null}
    </form>
  )

  const registerForm = (
    <form className="space-y-4" onSubmit={submitRegister} noValidate>
      {errorAlert}
      <div className="grid gap-2">
        <Field label="姓名 / 团队名称" inputID="reg-name">
          <div className="relative">
            <UserRound className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <TextInput
              id="reg-name"
              label={'例如：张工 / 栖序智能设计'}
              isLabelHidden
              type="text"
              controlClassName="h-10 rounded-lg pl-9"
              placeholder="例如：张工 / 栖序智能设计"
              autoComplete="name"
              hasAutoFocus
              value={name}
              onChange={(v) => {
                setName(v)
                setError('')
              }}
            />
          </div>
        </Field>
      </div>
      <div className="grid gap-2">
        <Field label="邮箱" inputID="reg-email">
          <div className="relative">
            <Mail className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <TextInput
              id="reg-email"
              label={'name@example.com'}
              isLabelHidden
              type="email"
              controlClassName="h-10 rounded-lg pl-9"
              placeholder="name@example.com"
              autoComplete="email"
              value={email}
              onChange={(v) => {
                setEmail(v)
                setError('')
              }}
            />
          </div>
        </Field>
      </div>
      {otpRequired ? (
        <div className="grid gap-2">
          <FieldLabel label="邮箱验证码" inputID="reg-otp" />
          <div className="flex gap-2">
            <div className="relative flex-1">
              <ShieldCheck className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <TextInput
                id="reg-otp"
                label={'6位数字验证码'}
                isLabelHidden
                type="text"
                controlClassName="h-10 rounded-lg pl-9 font-mono tracking-widest"
                inputMode="numeric"
                placeholder="6位数字验证码"
                value={otpCode}
                onChange={(v) => {
                  setOtpCode(v.replace(/\D/g, '').slice(0, 6))
                  setError('')
                }}
              />
            </div>
            <Button
              type="button"
              variant="secondary"
              className="h-10 shrink-0 rounded-lg px-3.5 text-xs"
              isDisabled={sendingOtp || countdown > 0}
              isLoading={sendingOtp}
              onClick={() => void handleSendOtp('register')}
              label={countdown > 0 ? `${countdown}s 后重发` : '获取验证码'}
            />
          </div>
        </div>
      ) : null}
      <div className="grid gap-2">
        <Field label="设置密码" inputID="reg-password">
          <div className="relative">
            <KeyRound className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <TextInput
              id="reg-password"
              label={'至少 8 位密码'}
              isLabelHidden
              type="password"
              controlClassName="h-10 rounded-lg pl-9"
              placeholder="至少 8 位密码"
              autoComplete="new-password"
              value={password}
              onChange={(v) => {
                setPassword(v)
                setError('')
              }}
            />
          </div>
        </Field>
      </div>
      {/* 375px 窄屏单列（#291）：原来固定两列，手机上一格只有 ~150px，输入内容被截断 */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div className="grid gap-2">
          <Field label="手机号（选填）" inputID="reg-phone">
            <div className="relative">
              <Phone className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <TextInput
                id="reg-phone"
                label={'报价单联系人'}
                isLabelHidden
                type="tel"
                controlClassName="h-10 rounded-lg pl-9"
                placeholder="报价单联系人"
                autoComplete="tel"
                value={phone}
                onChange={(v) => setPhone(v)}
              />
            </div>
          </Field>
        </div>
        <div className="grid gap-2">
          <Field label="兑换码（选填）" inputID="reg-code">
            <div className="relative">
              <Gift className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <TextInput
                id="reg-code"
                label={'FMKJ-...'}
                isLabelHidden
                type="text"
                controlClassName="h-10 rounded-lg pl-9 font-mono uppercase"
                placeholder="FMKJ-..."
                value={redeemCode}
                onChange={(v) => setRedeemCode(v.toUpperCase())}
              />
            </div>
          </Field>
        </div>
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
              : '注册并进入工作台'
        }
      />
    </form>
  )

  const isExpressLogin = isExpressRoutePath(redirectTo)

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
                : '登录繁梦空间'}
        </h1>
        {isExpressLogin ? (
          <p className="rounded-lg border border-primary/20 bg-primary/5 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
            无需下载桌面端 · 登录后自动继续。新邮箱注册赠送{' '}
            <strong className="font-semibold text-foreground">10 积分</strong>
            ，跑通首套 2D 方案与报价仅需{' '}
            <strong className="font-semibold text-foreground">2 积分</strong>。
          </p>
        ) : null}
      </div>

      {authMode === 'register' ? (
        registerForm
      ) : authMode === 'reset' ? (
        <form className="space-y-4" onSubmit={submitReset} noValidate>
          {errorAlert}
          <div className="grid gap-2">
            <Field label="注册邮箱" inputID="reset-email">
              <div className="relative">
                <Mail className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                <TextInput
                  id="reset-email"
                  label={'name@example.com'}
                  isLabelHidden
                  type="email"
                  controlClassName="h-10 rounded-lg pl-9"
                  placeholder="name@example.com"
                  autoComplete="email"
                  value={email}
                  onChange={(v) => {
                    setEmail(v)
                    setError('')
                  }}
                />
              </div>
            </Field>
          </div>
          <div className="grid gap-2">
            <Field label="邮箱验证码" inputID="reset-otp">
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <ShieldCheck className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                  <TextInput
                    id="reset-otp"
                    label={'6位数字验证码'}
                    isLabelHidden
                    type="text"
                    controlClassName="h-10 rounded-lg pl-9 font-mono tracking-widest"
                    inputMode="numeric"
                    placeholder="6位数字验证码"
                    value={otpCode}
                    onChange={(v) => {
                      setOtpCode(v.replace(/\D/g, '').slice(0, 6))
                      setError('')
                    }}
                  />
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  className="h-10 shrink-0 rounded-lg px-3.5 text-xs"
                  isDisabled={sendingOtp || countdown > 0}
                  isLoading={sendingOtp}
                  onClick={() => void handleSendOtp('reset')}
                  label={countdown > 0 ? `${countdown}s 后重发` : '获取验证码'}
                />
              </div>
            </Field>
          </div>
          <div className="grid gap-2">
            <Field label="设置新密码" inputID="reset-password">
              <div className="relative">
                <KeyRound className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                <TextInput
                  id="reset-password"
                  label={'至少 8 位新密码'}
                  isLabelHidden
                  type="password"
                  controlClassName="h-10 rounded-lg pl-9"
                  placeholder="至少 8 位新密码"
                  autoComplete="new-password"
                  value={password}
                  onChange={(v) => {
                    setPassword(v)
                    setError('')
                  }}
                />
              </div>
            </Field>
          </div>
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
                      ? '直接用微信扫一扫，或打开小程序点「扫码登录电脑」'
                      : '请打开小程序 → 点击首页或「我的」里的「扫码登录电脑」扫此码'}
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

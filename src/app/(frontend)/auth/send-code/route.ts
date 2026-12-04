import { issueAndSendEmailOtp, type OtpPurpose } from '@/lib/email-otp'
import { authRateLimit } from '@/lib/rate-limit'

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { email?: unknown; purpose?: unknown }
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  const purpose: OtpPurpose = body.purpose === 'reset' ? 'reset' : 'register'
  const limited = authRateLimit(request, 'send-code', email)
  if (limited) return limited

  const result = await issueAndSendEmailOtp(email, purpose)
  if (!result.ok) {
    return Response.json({ error: result.error }, { status: 400 })
  }
  return Response.json({ ok: true })
}

import { vi } from 'vitest'
import { getSupportRecaptchaToken } from './recaptcha'

it('recovers from stalled script loading and stalled token generation', async () => {
  vi.useFakeTimers()
  const execute = vi.fn().mockReturnValueOnce(new Promise(() => {})).mockResolvedValueOnce('retry-token')
  vi.stubGlobal('grecaptcha', { enterprise: { ready: (run: () => void) => run(), execute } })
  const findScript = () => document.querySelector('script[src*="recaptcha/enterprise.js"]')

  try {
    const loadFailure = expect(getSupportRecaptchaToken('test-site-key')).rejects.toThrow('timed out')
    await vi.advanceTimersByTimeAsync(10_000)
    await loadFailure
    expect(findScript()).toBeNull()

    const tokenFailure = expect(getSupportRecaptchaToken('test-site-key')).rejects.toThrow('timed out')
    const script = findScript()
    if (!script) throw new Error('Expected the retry to load the reCAPTCHA script')
    script.dispatchEvent(new Event('load'))

    await vi.advanceTimersByTimeAsync(10_000)
    await tokenFailure

    await expect(getSupportRecaptchaToken('test-site-key')).resolves.toBe('retry-token')
    expect(findScript()).toBe(script)
  } finally {
    findScript()?.remove()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})

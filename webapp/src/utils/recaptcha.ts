type Recaptcha = {
  ready: (callback: () => void) => void
  execute: (siteKey: string, options: { action: string }) => Promise<string>
}

let scriptLoad: Promise<Recaptcha> | undefined

function withTimeout<T>(operation: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Human verification timed out')), 10_000)
  })

  return Promise.race([operation, timeout]).finally(() => clearTimeout(timer))
}

function loadRecaptcha(siteKey: string) {
  if (scriptLoad) return scriptLoad

  const script = document.createElement('script')
  script.src = `https://www.google.com/recaptcha/enterprise.js?render=${encodeURIComponent(siteKey)}`
  script.async = true

  const ready = new Promise<Recaptcha>((resolve, reject) => {
    const fail = () => reject(new Error('Could not load human verification'))

    script.onload = () => {
      const api = (window as Window & { grecaptcha?: { enterprise: Recaptcha } }).grecaptcha?.enterprise
      if (api) api.ready(() => resolve(api))
      else fail()
    }
    script.onerror = fail
    document.head.appendChild(script)
  })

  scriptLoad = withTimeout(ready).catch((error: unknown) => {
    script.remove()
    scriptLoad = undefined
    throw error
  })

  return scriptLoad
}

export async function getSupportRecaptchaToken(siteKey: string) {
  const api = await loadRecaptcha(siteKey)
  return withTimeout(api.execute(siteKey, { action: 'access_request' }))
}

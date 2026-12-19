import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import fetchMock from 'jest-fetch-mock'
import toast from 'react-hot-toast'
import { afterEach, vi } from 'vitest'
import EnvironmentVars from '../EnvironmentVars'
import ContactSupportMenu from './ContactSupportMenu'
import { replaceChaoticIds } from '../utils/test-utils'
import { setupStore } from '../store'
import { Provider } from 'react-redux'
import { ThemeProvider } from '@mui/material'
import { testTheme } from '../styles'
import { BrowserRouter } from 'react-router-dom'

function renderMenu(getAccessToken?: () => Promise<string | undefined>, storedToken?: string) {
  return render(
    <ThemeProvider theme={testTheme}>
      <Provider store={setupStore(storedToken ? { user: { value: { authLoginData: { token: storedToken } } } } : {})}>
        <BrowserRouter>
          <ContactSupportMenu getAccessToken={getAccessToken} />
        </BrowserRouter>
      </Provider>
    </ThemeProvider>
  )
}

function fillSupportForm() {
  fireEvent.change(screen.getByLabelText('Your Email'), { target: { value: 'user@example.com' } })
  fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'Access request' } })
  fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Please grant access.' } })
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

it('should take a snapshot', () => {
  const { container } = renderMenu()
  expect(replaceChaoticIds(container)).toMatchSnapshot()
})

it.each([
  { flow: 'access request', enabled: false, successCount: 1 },
  { flow: 'access request', enabled: true, successCount: 1, flagValue: 'True' },
  { flow: 'access request', enabled: false, successCount: 0 },
  { flow: 'Help page', enabled: true, successCount: 1 },
  { flow: 'Help page', enabled: true, successCount: 0 },
])('$flow with reCAPTCHA enabled=$enabled and emails sent=$successCount', async (scenario) => {
  const { flow, enabled, successCount, flagValue = String(enabled) } = scenario
  const apiUrl = EnvironmentVars.CVIZ_API_SERVER_URL
  const execute = vi.fn().mockResolvedValue('assessment-token')
  const getAccessToken = flow === 'access request' ? vi.fn().mockResolvedValue('active-keycloak-token') : undefined
  const verificationRequired = Boolean(getAccessToken) && enabled
  vi.stubEnv('VITE_ENABLE_SUPPORT_REQUEST_RECAPTCHA', flagValue)
  vi.stubEnv('VITE_RECAPTCHA_SITE_KEY', enabled ? 'test-site-key' : '')
  EnvironmentVars.CVIZ_API_SERVER_URL = 'http://localhost:8089'
  vi.stubGlobal('grecaptcha', { enterprise: { ready: (run: () => void) => run(), execute } })
  fetchMock.resetMocks()
  let finishRequest: () => void
  fetchMock.mockResponseOnce(
    () =>
      new Promise((resolve) => {
        finishRequest = () => resolve(JSON.stringify({ successCount, failureCount: 0, responses: [] }))
      })
  )

  const findScript = () => document.querySelector('script[src*="google.com/recaptcha/enterprise.js"]')
  try {
    renderMenu(getAccessToken, 'stored-keycloak-token')
    fireEvent.click(screen.getByRole('button', { name: 'Contact Support' }))
    const disclosure = screen.queryByText('This site is protected by reCAPTCHA')
    if (verificationRequired) {
      expect(disclosure).toBeVisible()
    } else {
      expect(disclosure).not.toBeInTheDocument()
    }
    fillSupportForm()
    expect(findScript()).toBeNull()

    const submit = screen.getByRole('button', { name: 'Send Email' })
    fireEvent.click(submit)
    expect(await screen.findByRole('button', { name: 'Sending...' })).toBeDisabled()
    expect(screen.getByRole('progressbar')).toBeVisible()

    if (verificationRequired) {
      const script = await waitFor(() => {
        const script = findScript()
        if (!script) throw new Error('reCAPTCHA script was not loaded')
        return script
      })
      expect(fetchMock).not.toHaveBeenCalled()
      fireEvent.load(script)
      await waitFor(() => expect(execute).toHaveBeenCalledWith('test-site-key', { action: 'access_request' }))
    }

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    const request = fetchMock.mock.calls[0][0] as Request
    expect(request.headers.get('Authorization')).toBe(
      getAccessToken ? 'Bearer active-keycloak-token' : 'Bearer stored-keycloak-token'
    )
    expect(request.headers.get('Recaptcha-Token')).toBe(verificationRequired ? 'assessment-token' : null)
    if (!verificationRequired) {
      expect(execute).not.toHaveBeenCalled()
      expect(findScript()).toBeNull()
    }

    expect(screen.getByRole('progressbar')).toBeVisible()
    finishRequest()

    if (successCount > 0) {
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    } else {
      await waitFor(() => expect(submit).toBeEnabled())
      expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
      expect(screen.getByLabelText('Message')).toHaveValue('Please grant access.')
    }
  } finally {
    findScript()?.remove()
    EnvironmentVars.CVIZ_API_SERVER_URL = apiUrl
    fetchMock.resetMocks()
    fetchMock.dontMock()
    vi.unstubAllGlobals()
  }
})

it('disables sending when reCAPTCHA is enabled without a site key', () => {
  vi.stubEnv('VITE_ENABLE_SUPPORT_REQUEST_RECAPTCHA', 'true')
  vi.stubEnv('VITE_RECAPTCHA_SITE_KEY', undefined)

  renderMenu(vi.fn())
  fireEvent.click(screen.getByRole('button', { name: 'Contact Support' }))

  expect(screen.getByRole('alert')).toHaveTextContent('Human verification is currently unavailable.')
  expect(screen.getByRole('button', { name: 'Send Email' })).toBeDisabled()
})

it('asks the user to sign in again when there is no access token', async () => {
  vi.stubEnv('VITE_ENABLE_SUPPORT_REQUEST_RECAPTCHA', 'true')
  vi.stubEnv('VITE_RECAPTCHA_SITE_KEY', 'test-site-key')
  const showError = vi.spyOn(toast, 'error').mockReturnValue('expired-session')

  renderMenu(vi.fn().mockResolvedValue(undefined))
  fireEvent.click(screen.getByRole('button', { name: 'Contact Support' }))
  fillSupportForm()
  fireEvent.click(screen.getByRole('button', { name: 'Send Email' }))

  await waitFor(() =>
    expect(showError).toHaveBeenCalledWith('Your sign-in session has expired. Sign in again to contact support.')
  )
  expect(screen.getByLabelText('Message')).toHaveValue('Please grant access.')
})

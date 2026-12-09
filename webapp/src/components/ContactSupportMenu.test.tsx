import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import fetchMock from 'jest-fetch-mock'
import { vi } from 'vitest'
import EnvironmentVars from '../EnvironmentVars'
import ContactSupportMenu from './ContactSupportMenu'
import { replaceChaoticIds } from '../utils/test-utils'
import { setupStore } from '../store'
import { Provider } from 'react-redux'
import { ThemeProvider } from '@mui/material'
import { testTheme } from '../styles'
import { BrowserRouter } from 'react-router-dom'

function renderMenu(getAccessToken?: () => Promise<string | undefined>) {
  return render(
    <ThemeProvider theme={testTheme}>
      <Provider store={setupStore({})}>
        <BrowserRouter>
          <ContactSupportMenu getAccessToken={getAccessToken} />
        </BrowserRouter>
      </Provider>
    </ThemeProvider>
  )
}

it('should take a snapshot', () => {
  const { container } = renderMenu()
  expect(replaceChaoticIds(container)).toMatchSnapshot()
})

it.each([
  { enabled: false, successCount: 1 },
  { enabled: true, successCount: 1 },
  { enabled: false, successCount: 0 },
])('submits with reCAPTCHA enabled=$enabled and $successCount emails sent', async ({ enabled, successCount }) => {
  const originalEnabled = EnvironmentVars.ENABLE_SUPPORT_REQUEST_RECAPTCHA
  const siteKey = EnvironmentVars.RECAPTCHA_SITE_KEY
  const apiUrl = EnvironmentVars.CVIZ_API_SERVER_URL
  const execute = vi.fn().mockResolvedValue('assessment-token')
  const getAccessToken = vi.fn().mockResolvedValue('active-keycloak-token')
  EnvironmentVars.ENABLE_SUPPORT_REQUEST_RECAPTCHA = enabled
  EnvironmentVars.RECAPTCHA_SITE_KEY = enabled ? 'test-site-key' : ''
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
    renderMenu(getAccessToken)
    fireEvent.click(screen.getByRole('button', { name: 'Contact Support' }))
    const disclosure = screen.queryByText('This site is protected by reCAPTCHA')
    if (enabled) {
      expect(disclosure).toBeVisible()
    } else {
      expect(disclosure).not.toBeInTheDocument()
    }
    fireEvent.change(screen.getByLabelText('Your Email'), { target: { value: 'user@example.com' } })
    fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'Access request' } })
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Please grant access.' } })
    expect(findScript()).toBeNull()

    const submit = screen.getByRole('button', { name: 'Send Email' })
    fireEvent.click(submit)
    expect(await screen.findByRole('button', { name: 'Sending...' })).toBeDisabled()
    expect(screen.getByRole('progressbar')).toBeVisible()

    if (enabled) {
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
    expect(request.headers.get('Authorization')).toBe('Bearer active-keycloak-token')
    expect(request.headers.get('Recaptcha-Token')).toBe(enabled ? 'assessment-token' : null)
    if (!enabled) {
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
    EnvironmentVars.ENABLE_SUPPORT_REQUEST_RECAPTCHA = originalEnabled
    EnvironmentVars.RECAPTCHA_SITE_KEY = siteKey
    EnvironmentVars.CVIZ_API_SERVER_URL = apiUrl
    fetchMock.resetMocks()
    fetchMock.dontMock()
    vi.unstubAllGlobals()
  }
})

import { render } from '@testing-library/react'
import Admin from './Admin'
import { Provider } from 'react-redux'
import { ThemeProvider } from '@mui/material'
import { testTheme } from '../styles'
import { setupStore } from '../store'
import { replaceChaoticIds } from '../utils/test-utils'
import { BrowserRouter } from 'react-router-dom'
import { screen } from '@testing-library/react'
import { vi } from 'vitest'

// The tab contents are covered by their own tests; stub them so only the tab list is under test here
vi.mock('../features/adminRsuTab/AdminRsuTab', () => ({ default: () => <div /> }))
vi.mock('../features/adminCredentialTab/AdminCredentialTab', () => ({ default: () => <div /> }))
vi.mock('../features/adminIntersectionTab/AdminIntersectionTab', () => ({ default: () => <div /> }))
vi.mock('../features/adminFirmwareTab/FirmwareTabs', () => ({ default: () => <div /> }))
vi.mock('../features/adminUserTab/AdminUserTab', () => ({ default: () => <div /> }))
vi.mock('../features/adminOrganizationTab/AdminOrganizationTab', () => ({ default: () => <div /> }))

it('lists the RSU Credentials tab directly below the RSUs tab', () => {
  const adminState = {
    user: {
      loading: false,
      value: {
        authLoginData: {
          token: 'testToken',
          data: { super_user: false, organizations: [{ organization: 1, name: 'OrgA', role: 'ADMIN' }] },
        },
        organization: { organization: 1, name: 'OrgA', role: 'ADMIN' },
      },
    },
  } as any

  render(
    <ThemeProvider theme={testTheme}>
      <Provider store={setupStore(adminState)}>
        <BrowserRouter>
          <Admin />
        </BrowserRouter>
      </Provider>
    </ThemeProvider>
  )

  const tabTitles = screen.getAllByRole('tab').map((tab) => tab.textContent)
  expect(tabTitles.indexOf('RSU Credentials')).toBe(tabTitles.indexOf('RSUs') + 1)
  expect(tabTitles).toContain('Organizations')
})

it('should take a snapshot', () => {
  const { container } = render(
    <ThemeProvider theme={testTheme}>
      <ThemeProvider theme={testTheme}>
        <Provider store={setupStore({})}>
          <BrowserRouter>
            <Admin />
          </BrowserRouter>
        </Provider>
      </ThemeProvider>
    </ThemeProvider>
  )
  replaceChaoticIds(container)

  expect(container).toMatchSnapshot()
})

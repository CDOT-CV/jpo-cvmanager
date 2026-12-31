import { render, screen } from '@testing-library/react'
import { Provider } from 'react-redux'
import { ThemeProvider } from '@mui/material'
import { vi } from 'vitest'
import AdminCredentialTab from './AdminCredentialTab'
import { testTheme } from '../../styles'
import { setupStore } from '../../store'
import { replaceChaoticIds } from '../../utils/test-utils'
import { useListCredentialsQuery } from '../api/credentialApiSlice'

vi.mock('../api/credentialApiSlice', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/credentialApiSlice')>()),
  useListCredentialsQuery: vi.fn(),
  useDeleteCredentialMutation: () => [vi.fn(), { isLoading: false }],
  useCreateCredentialMutation: () => [vi.fn(), { isLoading: false }],
  useUpdateCredentialMutation: () => [vi.fn(), { isLoading: false }],
}))

const userState = (role: string) =>
  ({
    user: {
      loading: false,
      value: {
        authLoginData: {
          token: 'testToken',
          data: { super_user: false, organizations: [{ organization: 1, name: 'OrgA', role }] },
        },
        organization: { organization: 1, name: 'OrgA', role },
      },
    },
  }) as any

beforeEach(() => {
  vi.mocked(useListCredentialsQuery).mockImplementation(
    ({ type }: any) =>
      ({
        currentData:
          type === 'rsu'
            ? [
                { nickname: 'owned-ssh', username: 'admin', ownerOrganization: 'OrgA', rsuIps: ['10.0.0.1'] },
                { nickname: 'foreign-ssh', username: 'root', ownerOrganization: 'OrgB', rsuIps: ['10.0.0.9'] },
              ]
            : [{ nickname: 'spare-snmp', username: 'snmpuser', ownerOrganization: 'OrgA', rsuIps: [] }],
        isFetching: false,
        refetch: vi.fn(),
      }) as any
  )
})

const renderTab = (role: string) =>
  render(
    <ThemeProvider theme={testTheme}>
      <Provider store={setupStore(userState(role))}>
        <AdminCredentialTab />
      </Provider>
    </ThemeProvider>
  )

it('should take a snapshot', () => {
  const { container } = renderTab('ADMIN')

  expect(replaceChaoticIds(container)).toMatchSnapshot()
})

it('lists the credentials of the organization selected in the header', () => {
  renderTab('ADMIN')

  expect(useListCredentialsQuery).toHaveBeenCalledWith({ type: 'rsu', organization: 'OrgA' }, expect.anything())
  expect(useListCredentialsQuery).toHaveBeenCalledWith({ type: 'snmp', organization: 'OrgA' }, expect.anything())
  expect(screen.getByText('SSH Credentials')).toBeInTheDocument()
  expect(screen.getByText('SNMP Credentials')).toBeInTheDocument()
})

it('offers edit and delete only on credentials the selected organization owns', () => {
  renderTab('ADMIN')

  expect(screen.getByText('owned-ssh')).toBeInTheDocument()
  expect(screen.getByText('foreign-ssh')).toBeInTheDocument()
  expect(screen.getAllByLabelText('Edit SSH Credential')).toHaveLength(1)
  expect(screen.getAllByLabelText('Delete SSH Credential')).toHaveLength(1)
})

it('shows a message instead of the tables to non-admins of the organization', () => {
  renderTab('OPERATOR')

  expect(screen.getByText('Only administrators of OrgA can manage its RSU credentials.')).toBeInTheDocument()
  expect(screen.queryByText('SSH Credentials')).not.toBeInTheDocument()
  expect(useListCredentialsQuery).not.toHaveBeenCalled()
})

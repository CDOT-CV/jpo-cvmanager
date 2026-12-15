import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { clearConfig } from '../../generalSlices/configSlice'
import ConfigureRSU from './ConfigureRSU'
import SnmpsetMenu from '../../components/SnmpsetMenu'
import { Provider } from 'react-redux'
import { ThemeProvider } from '@mui/material'
import { testTheme } from '../../styles'
import { setupStore } from '../../store'
import { replaceChaoticIds } from '../../utils/test-utils'
import { onTestFinished, vi } from 'vitest'
import { RsuInfo } from '../../models/RsuApi'
import { useGetRsuCountsByIpQuery } from '../api/rsuCountsApiSlice'
import { useGetAllOrgRsusQuery, useGetRsuQuery } from '../api/rsuApiSlice'
import SnmpwalkMenu from '../../components/SnmpwalkMenu'

vi.mock('../../components/SnmpwalkMenu', () => ({ default: vi.fn(() => null) }))
vi.mock('../../components/RsuRebootMenu', () => ({
  default: ({ isOwnerOrg }: any) => <div data-testid="reboot">{`owner=${isOwnerOrg}`}</div>,
}))
// Surface the ownership props each multi-RSU menu receives
vi.mock('../../components/SnmpsetMenu', () => ({
  default: vi.fn(({ isOwnerOrg, ownerOrganization }: any) => (
    <div data-testid="snmpset">{`owner=${isOwnerOrg} others=${ownerOrganization ?? 'none'}`}</div>
  )),
}))
vi.mock('../../components/RsuFirmwareMenu', () => ({
  default: ({ isOwnerOrg, ownerOrganization }: any) => (
    <div data-testid="firmware">{`owner=${isOwnerOrg} others=${ownerOrganization ?? 'none'}`}</div>
  ),
}))

// Passes through to the real hook unless a test overrides it
vi.mock('../api/rsuApiSlice', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/rsuApiSlice')>()
  return {
    ...actual,
    useGetAllOrgRsusQuery: vi.fn(actual.useGetAllOrgRsusQuery),
    useGetRsuQuery: vi.fn(actual.useGetRsuQuery),
  }
})

vi.mock('../api/rsuCountsApiSlice', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/rsuCountsApiSlice')>()
  return {
    ...actual,
    useGetRsuCountsByIpQuery: vi.fn(),
  }
})

const mockUseGetRsuCountsByIpQuery = vi.mocked(useGetRsuCountsByIpQuery)

const mockQueryResult = <T,>(result: T): ReturnType<typeof useGetRsuCountsByIpQuery> =>
  result as unknown as ReturnType<typeof useGetRsuCountsByIpQuery>

const successCountsQuery = {
  data: [
    {
      message_type: 'BSM',
      rsu_ip: '10.0.0.16',
      ode_input_count: 327817,
      ode_output_count: 327745,
      road: 'I70',
    },
    {
      message_type: 'MAP',
      rsu_ip: '10.0.0.16',
      ode_input_count: 12,
      ode_output_count: 11,
      road: 'I70',
    },
  ],
  isFetching: false,
  isError: false,
  error: undefined,
}

const selectedRsu: RsuInfo = {
  id: 1,
  type: 'Feature',
  geometry: {
    type: 'Point',
    coordinates: [-104.99, 39.74],
  },
  properties: {
    rsu_id: 1,
    milepost: 6,
    geography: '',
    model_name: 'Kapsch',
    ipv4_address: '10.0.0.16',
    primary_route: 'I70',
    serial_number: 'E0006',
    manufacturer_name: 'Kapsch',
    tim_deposit: false,
  },
}

it('should take a snapshot', () => {
  mockUseGetRsuCountsByIpQuery.mockReturnValue(mockQueryResult(successCountsQuery))
  const { container } = render(
    <ThemeProvider theme={testTheme}>
      <Provider store={setupStore({})}>
        <ConfigureRSU />
      </Provider>
    </ThemeProvider>
  )

  expect(replaceChaoticIds(container)).toMatchSnapshot()
})

it.each(['Commsignia', 'COMMSIGNIA', 'Kapsch', 'Yunex', undefined])(
  'shows the reboot option only for Commsignia (%s)',
  async (manufacturer) => {
    mockUseGetRsuCountsByIpQuery.mockReturnValue(mockQueryResult(successCountsQuery))
    render(
      <ThemeProvider theme={testTheme}>
        <Provider
          store={setupStore({
            rsu: {
              value: {
                selectedRsu: {
                  ...selectedRsu,
                  properties: { ...selectedRsu.properties, manufacturer_name: manufacturer },
                },
              },
            },
          })}
        >
          <ConfigureRSU />
        </Provider>
      </ThemeProvider>
    )

    if (manufacturer?.toLowerCase() === 'commsignia') {
      expect(screen.getByRole('button', { name: 'Reboot' })).toBeInTheDocument()
      await checkCommandHelp('Reboot', 'takes the RSU offline')
    } else {
      expect(screen.queryByRole('button', { name: 'Reboot' })).not.toBeInTheDocument()
    }
    expect(screen.getByRole('button', { name: 'Firmware' })).toBeInTheDocument()
    await checkCommandHelp('Firmware', 'available for this RSU')
  }
)

it.each([
  ['fails', { isError: true }],
  ['is still loading', { isFetching: true }],
])('keeps the read-only forwarding view available to a viewer when the ownership lookup %s', (_, lookup) => {
  mockUseGetRsuCountsByIpQuery.mockReturnValue(mockQueryResult(successCountsQuery))
  vi.mocked(useGetRsuQuery).mockReturnValue({ currentData: undefined, isFetching: false, isError: false, ...lookup } as any)
  vi.mocked(SnmpwalkMenu).mockImplementation(({ isOwnerOrg }: any) => <div data-testid="snmpwalk">{`owner=${isOwnerOrg}`}</div>)
  onTestFinished(() => {
    vi.mocked(useGetRsuQuery).mockReset()
    vi.mocked(SnmpwalkMenu).mockReset().mockImplementation(() => null)
  })
  render(
    <ThemeProvider theme={testTheme}>
      <Provider
        store={setupStore({
          user: { value: { authLoginData: { data: { super_user: false } }, organization: { name: 'Viewer Org', organization: 2 } } },
          rsu: { value: { selectedRsu } },
        })}
      >
        <ConfigureRSU />
      </Provider>
    </ThemeProvider>
  )

  // Forwarding still renders, but without owner rights (delete hidden) until ownership is confirmed
  expect(screen.getByTestId('snmpwalk')).toHaveTextContent('owner=false')
})

it('lets a super user reboot a Commsignia RSU owned by another organization without an ownership lookup', async () => {
  mockUseGetRsuCountsByIpQuery.mockReturnValue(mockQueryResult(successCountsQuery))
  render(
    <ThemeProvider theme={testTheme}>
      <Provider
        store={setupStore({
          user: { value: { authLoginData: { data: { super_user: true } }, organization: { name: 'Some Other Org' } } },
          rsu: {
            value: {
              selectedRsu: {
                ...selectedRsu,
                properties: { ...selectedRsu.properties, manufacturer_name: 'Commsignia' },
              },
            },
          },
        })}
      >
        <ConfigureRSU />
      </Provider>
    </ThemeProvider>
  )

  expect(screen.getByTestId('reboot')).toHaveTextContent('owner=true')
  expect(screen.queryByLabelText('Checking RSU ownership')).not.toBeInTheDocument()
  expect(screen.queryByText('Failed to verify RSU ownership. Please try again.')).not.toBeInTheDocument()
})

it('shows counts for all configured message types, not just the selected type', async () => {
  mockUseGetRsuCountsByIpQuery.mockReturnValue(mockQueryResult(successCountsQuery))
  render(
    <ThemeProvider theme={testTheme}>
      <Provider
        store={setupStore({
          rsu: {
            value: {
              selectedRsu,
            },
          },
        })}
      >
        <ConfigureRSU />
      </Provider>
    </ThemeProvider>
  )

  await checkCommandHelp('Message Counts', 'messages received from this RSU through message forwarding')
  expect(screen.getByText('Message Counts')).toBeInTheDocument()
  expect(screen.getByText('BSM')).toBeInTheDocument()
  expect(screen.getByText('MAP')).toBeInTheDocument()
  expect(screen.getByText('SPAT')).toBeInTheDocument()
  expect(screen.getByText('327,817')).toBeInTheDocument()
  expect(screen.getByText('327,745')).toBeInTheDocument()
  expect(screen.getByText('12')).toBeInTheDocument()
  expect(screen.queryByText('BSM Input')).not.toBeInTheDocument()
})

it.each(['41', '1218'])('shows forwarding controls only for NTCIP 1218 without a duplicate notice (%s)', async (protocol) => {
  mockUseGetRsuCountsByIpQuery.mockReturnValue(mockQueryResult(successCountsQuery))
  render(
    <ThemeProvider theme={testTheme}>
      <Provider
        store={setupStore({
          rsu: {
            value: {
              selectedRsu: {
                ...selectedRsu,
                properties: { ...selectedRsu.properties, snmp_protocol_code: protocol, owner_organization_id: 1 },
              },
            },
          },
          user: { value: { organization: { name: 'Test Org', organization: 1, role: 'OPERATOR' } } },
        })}
      >
        <ConfigureRSU />
      </Provider>
    </ThemeProvider>
  )

  expect(screen.getByRole('button', { name: 'View Forwarding' })).toBeInTheDocument()
  if (protocol === '1218') {
    expect(screen.getByRole('button', { name: 'Configure Forwarding' })).toBeInTheDocument()
  } else {
    expect(screen.queryByRole('button', { name: 'Configure Forwarding' })).not.toBeInTheDocument()
  }
  await checkCommandHelp('View Forwarding', 'V2X messages')
  expect(screen.getAllByRole('button', { name: 'About message forwarding' })).toHaveLength(1)
  // SnmpwalkMenu owns the restriction notice; the surrounding menu must not repeat it.
  expect(screen.queryByText(/Message forwarding changes and live refresh require/)).not.toBeInTheDocument()
})

it('shows the Intersection API ProblemDetail when message counts fail', () => {
  mockUseGetRsuCountsByIpQuery.mockReturnValue(
    mockQueryResult({
      data: undefined,
      isFetching: false,
      isError: true,
      error: {
        status: 400,
        data: { detail: 'The message counts query ran out of memory. Please select a shorter time range.' },
      },
    })
  )

  render(
    <ThemeProvider theme={testTheme}>
      <Provider
        store={setupStore({
          rsu: {
            value: {
              selectedRsu,
            },
          },
        })}
      >
        <ConfigureRSU />
      </Provider>
    </ThemeProvider>
  )

  fireEvent.click(screen.getByRole('button', { name: 'Message Counts' }))
  expect(screen.getByRole('alert')).toHaveTextContent(
    'The message counts query ran out of memory. Please select a shorter time range.'
  )
})

const ORG = 'Owner Org'

const renderMultiRsu = (
  owners: Record<string, string>,
  isFetching = false,
  { superUser = false, isError = false }: { superUser?: boolean; isError?: boolean } = {}
) => {
  vi.mocked(useGetAllOrgRsusQuery).mockReturnValue({
    currentData:
      isFetching || isError
        ? undefined
        : Object.entries(owners).map(([ip, owner_organization]) => ({
            ip,
            owner_organization,
            owner_organization_id: owner_organization === ORG ? 1 : 2,
          })),
    isFetching,
    isError,
  } as any)
  render(
    <ThemeProvider theme={testTheme}>
      <Provider
        store={setupStore({
          user: {
            value: {
              authLoginData: { data: { super_user: superUser } },
              organization: { name: ORG, organization: 1, role: 'OPERATOR' },
            },
          },
          config: { value: { configList: Object.keys(owners) } },
          // NTCIP 1218 inventory in the user's org passes develop's forwarding gate, so these tests isolate the
          // owner_organization lookup this branch adds
          rsu: {
            value: {
              selectedRsu: null,
              rsuData: Object.keys(owners).map((ip) => ({
                ...selectedRsu,
                properties: { ...selectedRsu.properties, ipv4_address: ip, snmp_protocol_code: '1218', owner_organization_id: 1 },
              })),
            },
          },
        })}
      >
        <ConfigureRSU />
      </Provider>
    </ThemeProvider>
  )
}

describe('ConfigureRSU multi-RSU ownership', () => {
  afterEach(() => {
    vi.mocked(useGetAllOrgRsusQuery).mockReset()
  })

  it('allows configuration when every selected RSU is owned by the organization', () => {
    renderMultiRsu({ '10.0.0.1': ORG, '10.0.0.2': ORG })
    expect(screen.getByTestId('snmpset')).toHaveTextContent('owner=true others=none')
    expect(screen.getByTestId('firmware')).toHaveTextContent('owner=true others=none')
  })

  it('blocks configuration and names the other owners when any RSU is owned elsewhere', () => {
    renderMultiRsu({ '10.0.0.1': ORG, '10.0.0.2': 'Other Org', '10.0.0.3': 'Other Org' })
    expect(screen.getByTestId('snmpset')).toHaveTextContent('owner=false others=Other Org')
    expect(screen.getByTestId('firmware')).toHaveTextContent('owner=false others=Other Org')
  })

  it('shows a loading indicator while ownership is being checked', () => {
    renderMultiRsu({ '10.0.0.1': ORG }, true)
    expect(screen.getAllByLabelText('Checking RSU ownership').length).toBeGreaterThan(0)
    expect(screen.queryByTestId('snmpset')).not.toBeInTheDocument()
  })

  it('reports a failed ownership lookup as an error instead of an ownership restriction', () => {
    renderMultiRsu({ '10.0.0.1': ORG }, false, { isError: true })
    expect(screen.getAllByText('Failed to verify RSU ownership. Please try again.').length).toBeGreaterThan(0)
    expect(screen.queryByTestId('snmpset')).not.toBeInTheDocument()
  })

  it('lists RSUs in the selected area that were not selected because another organization owns them', () => {
    vi.mocked(useGetAllOrgRsusQuery).mockReturnValue({
      currentData: [{ ip: '10.0.0.1', owner_organization: ORG, owner_organization_id: 1 }],
      isFetching: false,
      isError: false,
    } as any)
    render(
      <ThemeProvider theme={testTheme}>
        <Provider
          store={setupStore({
            user: { value: { authLoginData: { data: { super_user: false } }, organization: { name: ORG, organization: 1, role: 'OPERATOR' } } },
            config: {
              value: {
                configList: ['10.0.0.1'],
                excludedConfigList: [
                  { ip: '10.0.0.2', owner_organization: 'Other Org' },
                  { ip: '10.0.0.3' },
                ],
              },
            },
            rsu: { value: { selectedRsu: null, rsuData: [] } },
          })}
        >
          <ConfigureRSU />
        </Provider>
      </ThemeProvider>
    )
    const excluded = screen.getByTestId('excluded-rsus')
    expect(excluded).toHaveTextContent('Not selected: owned by other organizations (2)')
    expect(excluded).toHaveTextContent('10.0.0.2 (Other Org)')
    expect(excluded).toHaveTextContent('10.0.0.3')
  })

  it('keeps the excluded list while the panel closes after the selection is cleared', () => {
    vi.mocked(useGetAllOrgRsusQuery).mockReturnValue({
      currentData: [{ ip: '10.0.0.1', owner_organization: ORG, owner_organization_id: 1 }],
      isFetching: false,
      isError: false,
    } as any)
    const store = setupStore({
      user: {
        value: {
          authLoginData: { data: { super_user: false } },
          organization: { name: ORG, organization: 1, role: 'OPERATOR' },
        },
      },
      config: {
        value: { configList: ['10.0.0.1'], excludedConfigList: [{ ip: '10.0.0.2', owner_organization: 'Other Org' }] },
      },
      rsu: { value: { selectedRsu: null, rsuData: [] } },
    })
    const ui = (exiting: boolean) => (
      <ThemeProvider theme={testTheme}>
        <Provider store={store}>
          <ConfigureRSU exiting={exiting} />
        </Provider>
      </ThemeProvider>
    )
    const { rerender } = render(ui(false))
    // Menu marks the panel as exiting in the same render that the selection is cleared
    act(() => {
      store.dispatch(clearConfig())
      rerender(ui(true))
    })
    expect(screen.getByTestId('excluded-rsus')).toHaveTextContent('10.0.0.2 (Other Org)')
  })

  it('does not show the excluded list when nothing was left out', () => {
    renderMultiRsu({ '10.0.0.1': ORG })
    expect(screen.queryByTestId('excluded-rsus')).not.toBeInTheDocument()
  })

  it('lets a super user configure RSUs owned by other organizations', () => {
    renderMultiRsu({ '10.0.0.1': 'Other Org' }, false, { superUser: true })
    expect(screen.getByTestId('snmpset')).toHaveTextContent('owner=true')
    expect(screen.getByTestId('firmware')).toHaveTextContent('owner=true')
    expect(screen.queryByText('Only RSUs owned by your organization will be selected.')).not.toBeInTheDocument()
  })
})

// Legacy omissions must not weaken authorization or hide missing inventory metadata.
it.each([
  ['OPERATOR', 1, '41', true],
  ['USER', 1, '41', false],
  ['OPERATOR', 2, '41', false],
  ['OPERATOR', 1, undefined, false],
])('handles mixed selection for role %s, owner %s and protocol %s', async (role, owner, protocol, allowed) => {
  mockUseGetRsuCountsByIpQuery.mockReturnValue(mockQueryResult(successCountsQuery))
  vi.mocked(SnmpsetMenu).mockClear()
  // Both RSUs belong to the user's organization, so only develop's role/protocol gate decides
  vi.mocked(useGetAllOrgRsusQuery).mockReturnValue({
    currentData: ['192.0.2.10', '192.0.2.11'].map((ip) => ({ ip, owner_organization: 'Test Org', owner_organization_id: 1 })),
    isFetching: false,
    isError: false,
  } as any)
  onTestFinished(() => {
    vi.mocked(useGetAllOrgRsusQuery).mockReset()
  })
  const rsus = [
    { ...selectedRsu, properties: { ...selectedRsu.properties, ipv4_address: '192.0.2.10',
      snmp_protocol_code: '1218', owner_organization_id: owner } },
    { ...selectedRsu, properties: { ...selectedRsu.properties, ipv4_address: '192.0.2.11', snmp_protocol_code: protocol } },
  ]
  render(<ThemeProvider theme={testTheme}><Provider store={setupStore({
    rsu: { value: { selectedRsu: null, rsuData: rsus } },
    config: { value: { configList: ['192.0.2.10', '192.0.2.11'] } },
    user: { value: { organization: { name: 'Test Org', organization: 1, role } } },
  })}><ConfigureRSU /></Provider></ThemeProvider>)
  if (allowed) {
    expect(screen.getByRole('button', { name: 'Configure Forwarding' })).toBeInTheDocument()
    expect(vi.mocked(SnmpsetMenu).mock.calls[0][0]).toMatchObject({
      rsuIpList: ['192.0.2.10'], skippedIps: ['192.0.2.11'],
    })
    await checkCommandHelp('Configure Forwarding', 'V2X messages')
    await checkCommandHelp('Firmware', 'Devices already up to date are skipped')
    expect(screen.getByText('2 RSUs selected')).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Selected RSUs' }).children).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: 'Clear selected RSUs' }))
    expect(screen.queryByText('2 RSUs selected')).not.toBeInTheDocument()
  } else {
    expect(screen.queryByRole('button', { name: 'Configure Forwarding' })).not.toBeInTheDocument()
  }
})

async function checkCommandHelp(section: string, description: string) {
  const label = section.endsWith('Forwarding') ? 'About message forwarding' : `About ${section.toLowerCase()}`
  const toggle = screen.getByRole('button', { name: section })
  const info = screen.getByRole('button', { name: label })
  expect(toggle).not.toContainElement(info)
  expect(info).toHaveAttribute('aria-expanded', 'false')
  const expanded = toggle.getAttribute('aria-expanded')
  fireEvent.click(info)
  const help = await screen.findByRole('dialog', { name: label })
  expect(help).toHaveTextContent(description)
  expect(toggle).toHaveAttribute('aria-expanded', expanded)
  fireEvent.keyDown(help, { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
}

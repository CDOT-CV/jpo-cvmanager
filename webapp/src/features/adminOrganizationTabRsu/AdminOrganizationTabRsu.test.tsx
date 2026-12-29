import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ReactElement } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import AdminOrganizationTabRsu from './AdminOrganizationTabRsu'
import { Provider } from 'react-redux'
import { ThemeProvider } from '@mui/material'
import { testTheme } from '../../styles'
import { setupStore } from '../../store'
import { replaceChaoticIds } from '../../utils/test-utils'

const mocks = vi.hoisted(() => ({
  tableProps: { current: null as any },
  patch: vi.fn(),
  getRsuOrgs: vi.fn(),
  fetchOrgRsus: vi.fn(),
  fetchRsuPage: vi.fn(),
  summary: vi.fn(),
  confirmAlert: vi.fn(),
  loadingGlobal: { value: false },
  toast: {
    loading: vi.fn(() => 'toast-id'),
    success: vi.fn(),
    error: vi.fn(),
    dismiss: vi.fn(),
  },
}))

vi.mock('react-hot-toast', () => ({ default: mocks.toast }))
vi.mock('react-confirm-alert', () => ({ confirmAlert: mocks.confirmAlert }))
vi.mock('../../components/AdminTable', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../components/AdminTable')>()),
  default: (props: any) => {
    mocks.tableProps.current = props
    return <div data-testid="admin-table" />
  },
}))
vi.mock('../../generalSlices/userSlice', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../generalSlices/userSlice')>()),
  selectLoadingGlobal: () => mocks.loadingGlobal.value,
}))
vi.mock('../api/organizationApiSlice', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/organizationApiSlice')>()),
  useGetAllRsusNotInOrganizationQuery: () => ({ currentData: [{ id: 1, ip: '10.0.0.9' }] }),
  usePatchOrganizationMutation: () => [mocks.patch],
  useLazyGetRsuOrganizationsQuery: () => [mocks.getRsuOrgs],
}))
vi.mock('../api/rsuApiSlice', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/rsuApiSlice')>()),
  useGetAllRsusQuery: () => ({}),
  useGetRsuOptionSummaryQuery: mocks.summary,
  useLazyGetAllOrgRsusQuery: () => [mocks.fetchOrgRsus],
  useLazyGetAllRsusQuery: () => [mocks.fetchRsuPage],
}))

const ok = (value: any = undefined) => ({ unwrap: () => Promise.resolve(value) })
const fail = (err: any = 'boom') => ({ unwrap: () => Promise.reject(err) })
const orgsResult = (n: number) => ok(Array.from({ length: n }, (_, i) => ({ id: i })))
const rsu = (ip: string, tim = true, snmp = true) => ({ ip, tim_deposit: tim, snmp_monitoring: snmp }) as any
// Ownership is decided by id; the name is only shown to the user
const orgIds: Record<string, number> = { Org: 1, 'Other Org': 3 }
const ownedRsu = (ip: string, owner = 'Org') => ({
  ip,
  primary_route: 'I-25',
  milepost: 1,
  owner_organization: owner,
  owner_organization_id: orgIds[owner],
})
const orgRsusResult = (rsus: any[]) => ok(rsus)

const renderComponent = () =>
  render(
    <ThemeProvider theme={testTheme}>
      <Provider store={setupStore({})}>
        <AdminOrganizationTabRsu selectedOrgId={1} selectedOrgName="Org" />
      </Provider>
    </ThemeProvider>
  )

const actions = () => mocks.tableProps.current.actions as any[]

const confirmButton = (label: string) => {
  const options = mocks.confirmAlert.mock.calls.at(-1)![0]
  return { options, button: options.buttons.find((b: any) => b.label === label) }
}

// Triggers a table action and presses "Yes" in the resulting confirm dialog
const confirmYes = async (actionIndex: number, rowData: any) => {
  act(() => {
    actions()[actionIndex].onClick({}, rowData)
  })
  const { options, button } = confirmButton('Yes')
  await act(async () => {
    await button.onClick()
  })
  return options
}

// Clicks a header button and presses "Yes" in the resulting confirm dialog
const clickHeaderAndConfirm = async (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }))
  await waitFor(() => expect(mocks.confirmAlert).toHaveBeenCalled())
  const { options, button } = confirmButton('Yes')
  await act(async () => {
    await button.onClick()
  })
  return options
}

const selectRsus = (list: any[]) => {
  const multiselect = actions()[2].icon() as ReactElement<any>
  act(() => {
    multiselect.props.onChange(list)
  })
}

describe('AdminOrganizationTabRsu', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.loadingGlobal.value = false
    mocks.summary.mockReturnValue({ currentData: { tim_deposit: 'Enabled', snmp_monitoring: 'Enabled' } })
    mocks.patch.mockReturnValue(ok())
    mocks.getRsuOrgs.mockReturnValue(orgsResult(2))
    mocks.fetchOrgRsus.mockReturnValue(orgRsusResult([ownedRsu('1.1.1.1'), ownedRsu('2.2.2.2')]))
    vi.spyOn(window, 'alert').mockImplementation(() => {})
  })

  it('should take a snapshot', () => {
    const { container } = renderComponent()
    expect(replaceChaoticIds(container)).toMatchSnapshot()
  })

  it('does not render the table while global loading', () => {
    mocks.loadingGlobal.value = true
    renderComponent()
    expect(screen.queryByTestId('admin-table')).toBeNull()
  })

  it('uses server-side paging for the organization RSU table', async () => {
    const content = [rsu('1.1.1.1'), rsu('2.2.2.2')]
    const totalElements = 52
    mocks.fetchRsuPage.mockReturnValueOnce(ok({ content, totalElements }))
    renderComponent()
    const query = { page: 2, pageSize: 25, search: 'route', orderByCollection: [] }

    let result: any
    await act(async () => {
      result = await mocks.tableProps.current.handleQueryChange(query)
    })

    expect(mocks.fetchRsuPage).toHaveBeenCalledWith({
      page: 2,
      size: 25,
      sort: 'ip,asc',
      search: 'route',
      organization: 1,
    })
    expect(result).toEqual({ data: content, page: 2, totalCount: totalElements })
    expect(mocks.tableProps.current.tableRef).toBeTruthy()
    expect(mocks.tableProps.current.isLoading).toBeDefined()
  })

  it('keeps multi-select and bulk delete selections across server pages', async () => {
    renderComponent()
    const firstPageRows = [rsu('1.1.1.1')]
    const allSelectedRows = [...firstPageRows, rsu('2.2.2.2')]

    expect(mocks.tableProps.current.selectionKeyField).toBe('ip')
    act(() => mocks.tableProps.current.onSelectionChange(firstPageRows))
    act(() => mocks.tableProps.current.onSelectionChange(allSelectedRows))

    expect(mocks.tableProps.current.selectedRows).toEqual(allSelectedRows)
    expect(actions()[1].disabled).toBe(false)

    const options = await confirmYes(1, [allSelectedRows[1]])
    expect(options.message).toContain('delete 2 RSU(s)')
    expect(mocks.patch).toHaveBeenCalledWith({ id: 1, rsus_to_remove: ['1.1.1.1', '2.2.2.2'] })
    expect(mocks.tableProps.current.selectedRows).toEqual([])
    expect(actions()[1].disabled).toBe(true)
  })

  describe('TIM deposit and SNMP monitoring status', () => {
    it('shows the organization aggregate even when every visible RSU is enabled', () => {
      mocks.summary.mockReturnValue({ currentData: { tim_deposit: 'Mixed', snmp_monitoring: 'Disabled' } })
      renderComponent()
      expect(mocks.summary).toHaveBeenCalledWith(1)
      expect(screen.getByText('TIM Deposit: Mixed')).toBeTruthy()
      expect(screen.getByText('SNMP Monitoring: Disabled')).toBeTruthy()
    })

    it.each([
      [false, 'Loading...'],
      [true, 'Unavailable'],
    ])('does not report missing data as disabled (error=%s)', (isError, label) => {
      mocks.summary.mockReturnValue({ isError })
      renderComponent()
      expect(screen.getByText(`TIM Deposit: ${label}`)).toBeTruthy()
      expect(screen.getByText(`SNMP Monitoring: ${label}`)).toBeTruthy()
    })
  })

  describe('column renderers', () => {
    it.each([
      ['TIM Deposit', 'tim_deposit'],
      ['SNMP Monitoring', 'snmp_monitoring'],
    ])('%s renders Enabled/Disabled', (title, field) => {
      renderComponent()
      const column = mocks.tableProps.current.columns.find((c: any) => c.title === title)
      const enabled = render(<ThemeProvider theme={testTheme}>{column.render({ [field]: true })}</ThemeProvider>)
      expect(enabled.getByText('Enabled')).toBeTruthy()
      const disabled = render(<ThemeProvider theme={testTheme}>{column.render({ [field]: false })}</ThemeProvider>)
      expect(disabled.getByText('Disabled')).toBeTruthy()
    })
  })

  describe('delete confirmation dialogs', () => {
    it('row action asks for a single RSU and calls rsuOnDelete on Yes', async () => {
      renderComponent()
      const options = await confirmYes(0, rsu('1.1.1.1'))
      expect(options.title).toBe('Delete RSU')
      expect(options.message).toContain('"1.1.1.1"')
      expect(options.message).toContain('Org organization')
      expect(mocks.patch).toHaveBeenCalledWith({ id: 1, rsus_to_remove: ['1.1.1.1'] })
    })

    it('row action with an array lists IPs and calls rsuMultiDelete', async () => {
      renderComponent()
      const options = await confirmYes(0, [rsu('1.1.1.1'), rsu('2.2.2.2')])
      expect(options.message).toContain('1.1.1.1, 2.2.2.2')
      expect(mocks.patch).toHaveBeenCalledWith({ id: 1, rsus_to_remove: ['1.1.1.1', '2.2.2.2'] })
    })

    it('toolbar action reports the selected count for arrays', async () => {
      renderComponent()
      const options = await confirmYes(1, [rsu('1.1.1.1'), rsu('2.2.2.2')])
      expect(options.title).toBe('Delete Selected RSUs')
      expect(options.message).toContain('delete 2 RSU(s)')
      expect(mocks.patch).toHaveBeenCalledWith({ id: 1, rsus_to_remove: ['1.1.1.1', '2.2.2.2'] })
    })

    it('toolbar action reports 1 for a single row and uses rsuOnDelete', async () => {
      renderComponent()
      const options = await confirmYes(1, rsu('1.1.1.1'))
      expect(options.message).toContain('delete 1 RSU(s)')
      expect(mocks.patch).toHaveBeenCalledWith({ id: 1, rsus_to_remove: ['1.1.1.1'] })
    })

    it.each([0, 1])('choosing No on action %i does nothing', (index) => {
      renderComponent()
      act(() => {
        actions()[index].onClick({}, rsu('1.1.1.1'))
      })
      confirmButton('No').button.onClick()
      expect(mocks.patch).not.toHaveBeenCalled()
    })
  })

  describe('rsuOnDelete', () => {
    it('removes an RSU that belongs to multiple organizations', async () => {
      renderComponent()
      const removed = rsu('1.1.1.1')
      const remaining = rsu('2.2.2.2')
      act(() => mocks.tableProps.current.onSelectionChange([removed, remaining]))
      await confirmYes(0, removed)
      expect(mocks.tableProps.current.selectedRows).toEqual([remaining])
      expect(mocks.toast.loading).toHaveBeenCalledWith('Deleting RSU 1.1.1.1...')
      expect(mocks.toast.success).toHaveBeenCalledWith('RSU deleted successfully', { id: 'toast-id' })
    })

    it('alerts and does not patch when the RSU only belongs to one organization', async () => {
      mocks.getRsuOrgs.mockReturnValue(orgsResult(1))
      renderComponent()
      await confirmYes(0, rsu('1.1.1.1'))
      expect(mocks.patch).not.toHaveBeenCalled()
      expect(mocks.toast.dismiss).toHaveBeenCalledWith('toast-id')
      expect(window.alert).toHaveBeenCalledWith(expect.stringContaining('Cannot remove RSU 1.1.1.1 from Org'))
    })

    it('shows an error toast when the lookup fails', async () => {
      mocks.getRsuOrgs.mockReturnValue(fail('lookup failed'))
      renderComponent()
      await confirmYes(0, rsu('1.1.1.1'))
      expect(mocks.toast.error).toHaveBeenCalledWith('Failed to delete RSU due to error: lookup failed', {
        id: 'toast-id',
      })
    })

    it('shows an error toast when the patch fails', async () => {
      mocks.patch.mockReturnValue(fail('patch failed'))
      renderComponent()
      await confirmYes(0, rsu('1.1.1.1'))
      expect(mocks.toast.error).toHaveBeenCalledWith('Failed to delete RSU due to error: patch failed', {
        id: 'toast-id',
      })
    })
  })

  describe('rsuMultiDelete', () => {
    it('looks up every RSU and removes them all', async () => {
      renderComponent()
      await confirmYes(0, [rsu('1.1.1.1'), rsu('2.2.2.2')])
      expect(mocks.getRsuOrgs).toHaveBeenCalledTimes(2)
      expect(mocks.toast.success).toHaveBeenCalledWith('RSU(s) deleted successfully', { id: 'toast-id' })
    })

    it('alerts with every invalid RSU and skips the patch', async () => {
      mocks.getRsuOrgs.mockImplementation(() => orgsResult(1))
      renderComponent()
      await confirmYes(0, [rsu('1.1.1.1'), rsu('2.2.2.2')])
      expect(mocks.patch).not.toHaveBeenCalled()
      expect(window.alert).toHaveBeenCalledWith(expect.stringContaining('1.1.1.1, 2.2.2.2'))
      expect(mocks.toast.dismiss).toHaveBeenCalledWith('toast-id')
    })

    it('blocks the whole deletion if only one RSU is invalid', async () => {
      mocks.getRsuOrgs.mockReturnValueOnce(orgsResult(2)).mockReturnValueOnce(orgsResult(1))
      renderComponent()
      await confirmYes(0, [rsu('1.1.1.1'), rsu('2.2.2.2')])
      expect(mocks.patch).not.toHaveBeenCalled()
      expect(window.alert).toHaveBeenCalledWith(expect.stringContaining('RSU(s) 2.2.2.2 from'))
    })

    it('shows an error toast when a lookup fails', async () => {
      mocks.getRsuOrgs.mockReturnValue(fail('nope'))
      renderComponent()
      await confirmYes(0, [rsu('1.1.1.1'), rsu('2.2.2.2')])
      expect(mocks.toast.error).toHaveBeenCalledWith('Failed to delete RSU(s) due to error: nope', {
        id: 'toast-id',
      })
    })

    it('shows an error toast when the patch fails', async () => {
      mocks.patch.mockReturnValue(fail('patch failed'))
      renderComponent()
      await confirmYes(0, [rsu('1.1.1.1'), rsu('2.2.2.2')])
      expect(mocks.toast.error).toHaveBeenCalledWith('Failed to delete RSU(s) due to error: patch failed', {
        id: 'toast-id',
      })
    })
  })

  describe('rsuMultiAdd', () => {
    it('errors when no RSUs are selected', async () => {
      renderComponent()
      await act(async () => {
        await actions()[3].onClick()
      })
      expect(mocks.toast.error).toHaveBeenCalledWith('Please select RSUs to add')
      expect(mocks.patch).not.toHaveBeenCalled()
    })

    it('adds the selected RSUs, shows success and clears the selection', async () => {
      renderComponent()
      selectRsus([rsu('3.3.3.3'), rsu('4.4.4.4')])
      await act(async () => {
        await actions()[3].onClick()
      })
      expect(mocks.patch).toHaveBeenCalledWith({ id: 1, rsus_to_add: ['3.3.3.3', '4.4.4.4'] })
      expect(mocks.toast.loading).toHaveBeenCalledWith('Adding 2 RSU(s)...')
      expect(mocks.toast.success).toHaveBeenCalledWith('RSU(s) added successfully', { id: 'toast-id' })

      mocks.patch.mockClear()
      await act(async () => {
        await actions()[3].onClick()
      })
      expect(mocks.toast.error).toHaveBeenCalledWith('Please select RSUs to add')
      expect(mocks.patch).not.toHaveBeenCalled()
    })

    it('shows an error toast and keeps the selection when the patch fails', async () => {
      mocks.patch.mockReturnValue(fail('patch failed'))
      renderComponent()
      selectRsus([rsu('3.3.3.3')])
      await act(async () => {
        await actions()[3].onClick()
      })
      expect(mocks.toast.error).toHaveBeenCalledWith('Failed to add RSU(s) due to error: patch failed', {
        id: 'toast-id',
      })
      mocks.patch.mockReturnValue(ok())
      await act(async () => {
        await actions()[3].onClick()
      })
      expect(mocks.patch).toHaveBeenLastCalledWith({ id: 1, rsus_to_add: ['3.3.3.3'] })
    })
  })

  describe.each([
    ['Enable TIM Deposit', 'tim_deposit', true, 'Enabling TIM Deposit...', 'enabled TIM Deposit', 'TIM Deposit'],
    ['Disable TIM Deposit', 'tim_deposit', false, 'Disabling TIM Deposit...', 'disabled TIM Deposit', 'TIM Deposit'],
    [
      'Enable SNMP Monitoring',
      'snmp_monitoring',
      true,
      'Enabling SNMP Monitoring...',
      'enabled SNMP Monitoring',
      'SNMP Monitoring',
    ],
    [
      'Disable SNMP Monitoring',
      'snmp_monitoring',
      false,
      'Disabling SNMP Monitoring...',
      'disabled SNMP Monitoring',
      'SNMP Monitoring',
    ],
  ])('%s button', (buttonName, field, value, loadingMsg, successFragment, label) => {
    it('opens a confirmation dialog', async () => {
      renderComponent()
      fireEvent.click(screen.getByRole('button', { name: buttonName }))
      await waitFor(() => expect(mocks.confirmAlert).toHaveBeenCalled())
      const { options } = confirmButton('Yes')
      expect(options.title).toBe(buttonName)
      expect(options.message).toContain('overwrite any previous settings')
      expect(mocks.patch).not.toHaveBeenCalled()
    })

    it('patches the organization and shows success on Yes', async () => {
      renderComponent()
      await clickHeaderAndConfirm(buttonName)
      expect(mocks.toast.loading).toHaveBeenCalledWith(loadingMsg)
      expect(mocks.patch).toHaveBeenCalledWith({ id: 1, [field]: value })
      expect(mocks.toast.success).toHaveBeenCalledWith(`Successfully ${successFragment} for all RSUs owned by Org`, {
        id: 'toast-id',
      })
    })

    it('shows an error toast when the patch fails', async () => {
      mocks.patch.mockReturnValue(fail('patch failed'))
      renderComponent()
      await clickHeaderAndConfirm(buttonName)
      expect(mocks.toast.error).toHaveBeenCalledWith(`Failed to update ${label}: patch failed`, { id: 'toast-id' })
    })

    it('does nothing on No', async () => {
      renderComponent()
      fireEvent.click(screen.getByRole('button', { name: buttonName }))
      await waitFor(() => expect(mocks.confirmAlert).toHaveBeenCalled())
      confirmButton('No').button.onClick()
      expect(mocks.patch).not.toHaveBeenCalled()
    })
  })

  it('clears pending additions and hides selected rows when switching organizations', async () => {
    const { rerender } = renderComponent()
    selectRsus([rsu('3.3.3.3')])
    act(() => mocks.tableProps.current.onSelectionChange([rsu('1.1.1.1')]))
    expect(actions()[1].disabled).toBe(false)
    rerender(
      <ThemeProvider theme={testTheme}>
        <Provider store={setupStore({})}>
          <AdminOrganizationTabRsu selectedOrgId={2} selectedOrgName="Other" />
        </Provider>
      </ThemeProvider>
    )
    expect(mocks.tableProps.current.selectedRows).toEqual([])
    expect(actions()[1].disabled).toBe(true)
    await act(async () => {
      await actions()[3].onClick()
    })
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith('Please select RSUs to add'))
  })
})

describe('AdminOrganizationTabRsu org-wide RSU option ownership', () => {
  const lastConfirm = () => mocks.confirmAlert.mock.calls.at(-1)![0] as any
  // Renders the confirmation's IP lists so tests can check which RSUs fall under each heading
  const renderConfirmDetails = () => render(lastConfirm().childrenElement())
  const clickHeader = async (name: string) => {
    fireEvent.click(screen.getByRole('button', { name }))
    await waitFor(() => expect(mocks.fetchOrgRsus).toHaveBeenCalledWith(1))
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.loadingGlobal.value = false
    mocks.patch.mockReturnValue(ok())
  })

  it('shows an error and updates nothing when RSU ownership cannot be verified', async () => {
    mocks.fetchOrgRsus.mockReturnValue(fail('lookup failed'))
    renderComponent()

    await clickHeader('Enable TIM Deposit')

    await waitFor(() =>
      expect(mocks.toast.error).toHaveBeenCalledWith('Failed to verify RSU ownership; no RSUs were updated')
    )
    expect(mocks.confirmAlert).not.toHaveBeenCalled()
    expect(mocks.patch).not.toHaveBeenCalled()
  })

  it('tells the user there is nothing to update when the organization has no RSUs', async () => {
    mocks.fetchOrgRsus.mockReturnValue(orgRsusResult([]))
    renderComponent()

    await clickHeader('Disable TIM Deposit')

    await waitFor(() => expect(mocks.confirmAlert).toHaveBeenCalled())
    expect(lastConfirm().title).toBe('Disable TIM Deposit')
    expect(lastConfirm().message).toBe('This organization has no RSUs to update.')
    expect(lastConfirm().buttons.map((b: any) => b.label)).toEqual(['OK'])
  })

  it('explains that no RSUs will be updated when none are owned by the organization', async () => {
    mocks.fetchOrgRsus.mockReturnValue(orgRsusResult([ownedRsu('10.0.0.1', 'Other Org')]))
    renderComponent()

    await clickHeader('Enable SNMP Monitoring')

    await waitFor(() => expect(mocks.confirmAlert).toHaveBeenCalled())
    expect(lastConfirm().message).toContain('None of the RSUs in this organization are owned by Org')
    renderConfirmDetails()
    expect(screen.queryByTestId('org-rsu-change-updated')).not.toBeInTheDocument()
    expect(within(screen.getByTestId('org-rsu-change-skipped')).getByText('10.0.0.1 (Other Org)')).toBeInTheDocument()
    lastConfirm().buttons[0].onClick()
    expect(mocks.patch).not.toHaveBeenCalled()
  })

  it('lists every RSU as updated when the organization owns them all', async () => {
    mocks.fetchOrgRsus.mockReturnValue(orgRsusResult([ownedRsu('10.0.0.1'), ownedRsu('10.0.0.2')]))
    renderComponent()

    await clickHeader('Enable TIM Deposit')

    await waitFor(() => expect(mocks.confirmAlert).toHaveBeenCalled())
    expect(lastConfirm().message).toContain('every RSU in this organization')
    renderConfirmDetails()
    const updated = within(screen.getByTestId('org-rsu-change-updated'))
    expect(updated.getByText('Will be updated (2)')).toBeInTheDocument()
    expect(updated.getByText('10.0.0.1')).toBeInTheDocument()
    expect(updated.getByText('10.0.0.2')).toBeInTheDocument()
    expect(screen.queryByTestId('org-rsu-change-skipped')).not.toBeInTheDocument()
  })

  it('warns that only owned RSUs will be updated and patches on Yes', async () => {
    mocks.fetchOrgRsus.mockReturnValue(orgRsusResult([ownedRsu('10.0.0.1'), ownedRsu('10.0.0.2', 'Other Org')]))
    renderComponent()

    await clickHeader('Disable SNMP Monitoring')

    await waitFor(() => expect(mocks.confirmAlert).toHaveBeenCalled())
    expect(lastConfirm().title).toBe('Disable SNMP Monitoring')
    expect(lastConfirm().message).toContain('Only the RSUs owned by Org will be updated')
    expect(lastConfirm().message).toContain('RSUs owned by other organizations will not be changed')
    renderConfirmDetails()
    expect(within(screen.getByTestId('org-rsu-change-updated')).getByText('10.0.0.1')).toBeInTheDocument()
    const skipped = within(screen.getByTestId('org-rsu-change-skipped'))
    expect(skipped.getByText('Owned by other organizations, will not change (1)')).toBeInTheDocument()
    expect(skipped.getByText('10.0.0.2 (Other Org)')).toBeInTheDocument()

    await act(async () => {
      await lastConfirm().buttons[0].onClick()
    })
    expect(mocks.patch).toHaveBeenCalledWith({ id: 1, snmp_monitoring: false })
    expect(mocks.toast.success).toHaveBeenCalledWith(
      'Successfully disabled SNMP Monitoring for all RSUs owned by Org',
      {
        id: 'toast-id',
      }
    )
  })
})

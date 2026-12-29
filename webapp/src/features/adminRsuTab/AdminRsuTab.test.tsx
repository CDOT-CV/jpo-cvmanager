import { act, render, screen } from '@testing-library/react'
import { Provider } from 'react-redux'
import { ThemeProvider } from '@mui/material'
import { BrowserRouter, MemoryRouter } from 'react-router-dom'
import { vi } from 'vitest'
import { confirmAlert } from 'react-confirm-alert'
import AdminRsuTab from './AdminRsuTab'
import { testTheme } from '../../styles'
import { setupStore } from '../../store'
import { replaceChaoticIds } from '../../utils/test-utils'

const mockNavigate = vi.fn()
const deleteRsu = vi.fn()
const deleteMultipleRsus = vi.fn()
const emptyRsuPage = { content: [], totalElements: 0 }
const fetchRsuPage = () => ({ unwrap: async () => emptyRsuPage })
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>()
  return { ...actual, useNavigate: () => mockNavigate }
})

vi.mock('react-confirm-alert', () => ({ confirmAlert: vi.fn() }))

vi.mock('../api/rsuApiSlice', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/rsuApiSlice')>()),
  useGetAllRsusQuery: () => ({ data: emptyRsuPage }),
  useLazyGetAllRsusQuery: () => [fetchRsuPage],
  useDeleteRsuMutation: () => [deleteRsu],
  useDeleteMultipleRsusMutation: () => [deleteMultipleRsus],
}))

// Capture the props AdminRsuTab hands to the table (while still rendering it) so row actions can be exercised directly
let tableProps: any
vi.mock('../../components/AdminTable', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../components/AdminTable')>()
  return {
    ...actual,
    default: (props: any) => {
      tableProps = props
      return <actual.default {...props} />
    },
  }
})

const ORG = 'Owner Org'
const ORG_ID = 1
const ownedRow = { ip: '10.0.0.1', owner_organization: ORG, owner_organization_id: ORG_ID } as any
const viewerRow = { ip: '10.0.0.2', owner_organization: 'Other Org', owner_organization_id: 2 } as any

const tab = (superUser = false, organization = ORG_ID) => (
  <ThemeProvider theme={testTheme}>
    <Provider
      store={setupStore({
        user: {
          value: {
            authLoginData: { token: 'testToken', data: { super_user: superUser } },
            organization: { name: ORG, organization },
          },
        },
      })}
    >
      <MemoryRouter>
        <AdminRsuTab />
      </MemoryRouter>
    </Provider>
  </ThemeProvider>
)

const renderTab = (superUser = false) => render(tab(superUser))

const resolveRowAction = (tooltip: string, row: any) =>
  tableProps.actions
    .filter((a: any) => typeof a.action === 'function')
    .map((a: any) => a.action(row))
    .find((a: any) => a.tooltip === tooltip)

it('should take a snapshot', () => {
  const { container } = render(
    <ThemeProvider theme={testTheme}>
      <Provider
        store={setupStore({
          adminRsuTab: { loading: false, value: { activeDiv: 'rsu_table' } },
          user: { value: { authLoginData: { token: 'testToken' } } },
        })}
      >
        <BrowserRouter>
          <AdminRsuTab />
        </BrowserRouter>
      </Provider>
    </ThemeProvider>
  )

  const normalizedContainer = replaceChaoticIds(container)
  normalizedContainer.querySelectorAll('[id]').forEach((element) => element.removeAttribute('id'))
  expect(normalizedContainer).toMatchSnapshot()
})

describe('AdminRsuTab owner-only row actions', () => {
  beforeEach(() => {
    mockNavigate.mockClear()
    vi.mocked(confirmAlert).mockClear()
    renderTab()
  })

  it('hides edit and delete for RSUs owned by another organization', () => {
    expect(resolveRowAction('Edit RSU', viewerRow).hidden).toBe(true)
    expect(resolveRowAction('Delete RSU', viewerRow).hidden).toBe(true)
    expect(tableProps.selectionProps(viewerRow)).toEqual({ disabled: true })
  })

  it('decides ownership by organization id, not by name', () => {
    const sameNameOtherOrg = { ip: '10.0.0.3', owner_organization: ORG, owner_organization_id: 99 } as any
    expect(resolveRowAction('Edit RSU', sameNameOtherOrg).hidden).toBe(true)
    expect(tableProps.selectionProps(sameNameOtherOrg)).toEqual({ disabled: true })
  })

  it('shows edit and delete for RSUs owned by the current organization', () => {
    expect(resolveRowAction('Edit RSU', ownedRow).hidden).toBe(false)
    expect(resolveRowAction('Delete RSU', ownedRow).hidden).toBe(false)
    expect(tableProps.selectionProps(ownedRow)).toEqual({ disabled: false })
  })

  it('navigates to the edit page when editing an owned RSU', () => {
    const edit = resolveRowAction('Edit RSU', ownedRow)
    render(edit.icon())
    edit.onClick(null, ownedRow)
    expect(mockNavigate).toHaveBeenCalledWith('editRsu/10.0.0.1')
  })

  it('asks for confirmation before deleting an owned RSU', () => {
    const del = resolveRowAction('Delete RSU', ownedRow)
    render(del.icon())
    del.onClick(null, ownedRow)
    const options = vi.mocked(confirmAlert).mock.calls[0][0] as any
    expect(options.title).toBe('Delete RSU')
    expect(options.message).toBe('Are you sure you want to delete "10.0.0.1"?')
  })
})

describe('AdminRsuTab super user row actions', () => {
  it('shows edit and delete for RSUs owned by another organization', () => {
    renderTab(true)
    expect(resolveRowAction('Edit RSU', viewerRow).hidden).toBe(false)
    expect(resolveRowAction('Delete RSU', viewerRow).hidden).toBe(false)
    expect(tableProps.selectionProps(viewerRow)).toEqual({ disabled: false })
  })
})

describe('AdminRsuTab deletion with selected rows', () => {
  const bulkDeleteAction = () => tableProps.actions.find((action: any) => action.position === 'toolbarOnSelect')
  const confirmDeletion = async () => {
    const { buttons } = vi.mocked(confirmAlert).mock.lastCall![0]
    await act(async () => {
      await buttons!.find((button) => button.label === 'Yes')!.onClick!()
    })
  }

  beforeEach(() => {
    vi.clearAllMocks()
    deleteRsu.mockReturnValue({ unwrap: async () => undefined })
    deleteMultipleRsus.mockReturnValue({ unwrap: async () => undefined })
  })

  const selectRsus = () => {
    const view = renderTab(true)
    expect(tableProps.selectionKeyField).toBe('ip')
    expect(bulkDeleteAction().disabled).toBe(true)
    act(() => tableProps.onSelectionChange([ownedRow, viewerRow]))
    return view
  }

  it('deletes RSUs selected across pages and disables the bulk action after success', async () => {
    selectRsus()
    expect(bulkDeleteAction().disabled).toBe(false)
    bulkDeleteAction().onClick({}, [viewerRow])
    expect(vi.mocked(confirmAlert).mock.lastCall![0].message).toContain('delete 2 RSUs')
    await confirmDeletion()

    expect(deleteMultipleRsus).toHaveBeenCalledTimes(1)
    expect(deleteMultipleRsus).toHaveBeenCalledWith([ownedRow.ip, viewerRow.ip])
    expect(tableProps.selectedRows).toEqual([])
    expect(bulkDeleteAction().disabled).toBe(true)
  })

  it('preserves the selection on failed bulk deletion and removes only the RSU deleted individually', async () => {
    selectRsus()
    deleteMultipleRsus.mockReturnValueOnce({ unwrap: () => Promise.reject(new Error('request failed')) })
    bulkDeleteAction().onClick()
    await confirmDeletion()
    expect(tableProps.selectedRows).toEqual([ownedRow, viewerRow])

    resolveRowAction('Delete RSU', ownedRow).onClick(null, ownedRow)
    await confirmDeletion()
    expect(deleteRsu.mock.calls).toEqual([[ownedRow.ip]])
    expect(tableProps.selectedRows).toEqual([viewerRow])
  })

  it('hides selected RSUs and disables bulk delete after switching organizations', () => {
    const { rerender } = selectRsus()

    rerender(tab(true, 2))

    expect(tableProps.selectedRows).toEqual([])
    expect(bulkDeleteAction().disabled).toBe(true)
  })

  it('removes a globally deleted RSU from a selection saved in another organization', async () => {
    const { rerender } = selectRsus()
    rerender(tab(true, 2))
    resolveRowAction('Delete RSU', ownedRow).onClick(null, ownedRow)
    await confirmDeletion()

    expect(tableProps.selectedRows).toEqual([])
    rerender(tab(true))
    expect(tableProps.selectedRows).toEqual([viewerRow])
  })

  it('removes bulk-deleted RSUs from the selection made while the request was pending', async () => {
    let finishDeletion!: () => void
    const request = new Promise<void>((resolve) => {
      finishDeletion = resolve
    })
    deleteMultipleRsus.mockReturnValueOnce({ unwrap: () => request })
    const { rerender } = renderTab(true)
    act(() => tableProps.onSelectionChange([ownedRow]))
    bulkDeleteAction().onClick()
    const { buttons } = vi.mocked(confirmAlert).mock.lastCall![0]
    const deletion = buttons!.find((button) => button.label === 'Yes')!.onClick!()

    rerender(tab(true, 2))
    act(() => tableProps.onSelectionChange([ownedRow, viewerRow]))
    await act(async () => {
      finishDeletion()
      await deletion
    })

    expect(deleteMultipleRsus).toHaveBeenCalledWith([ownedRow.ip])
    expect(tableProps.selectedRows).toEqual([viewerRow])
  })
})

describe('AdminRsuTab owner organization column', () => {
  const renderOwnerCell = (row: any) => {
    const column = tableProps.columns.find((c: any) => c.field === 'owner_organization')
    render(<ThemeProvider theme={testTheme}>{column.render(row)}</ThemeProvider>)
  }

  it('marks RSUs owned by the current organization as owned', () => {
    renderTab()
    renderOwnerCell(ownedRow)
    expect(screen.getAllByText(ORG).length).toBeGreaterThan(0)
    expect(screen.getByText('Owned')).toBeInTheDocument()
    expect(screen.queryByText('Viewer')).not.toBeInTheDocument()
  })

  it('marks RSUs owned by another organization as viewer RSUs', () => {
    renderTab()
    renderOwnerCell(viewerRow)
    expect(screen.getByText('Other Org')).toBeInTheDocument()
    expect(screen.getByText('Viewer')).toBeInTheDocument()
    expect(screen.queryByText('Owned')).not.toBeInTheDocument()
  })

  it('shows only the owner name to a super user', () => {
    renderTab(true)
    renderOwnerCell(viewerRow)
    expect(screen.getByText('Other Org')).toBeInTheDocument()
    expect(screen.queryByText('Viewer')).not.toBeInTheDocument()
    expect(screen.queryByText('Owned')).not.toBeInTheDocument()
  })
})

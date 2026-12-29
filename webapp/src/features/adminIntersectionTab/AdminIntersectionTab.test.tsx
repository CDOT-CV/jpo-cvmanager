import { act, render, screen } from '@testing-library/react'
import { vi } from 'vitest'
import AdminIntersectionTab from './AdminIntersectionTab'
import { Provider } from 'react-redux'
import { ThemeProvider } from '@mui/material'
import { testTheme } from '../../styles'
import { setupStore } from '../../store'
import { BrowserRouter } from 'react-router-dom'
import { confirmAlert } from 'react-confirm-alert'
import toast from 'react-hot-toast'

const mocks = vi.hoisted(() => ({
  tableProps: { current: null as any },
  deleteIntersection: vi.fn(),
  fetchPage: vi.fn(),
}))

vi.mock('react-confirm-alert', () => ({ confirmAlert: vi.fn() }))

vi.mock('../../components/AdminTable', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../components/AdminTable')>()),
  default: (props: any) => {
    mocks.tableProps.current = props
    return <div data-testid="admin-table" />
  },
}))

vi.mock('../api/adminIntersectionApiSlice', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/adminIntersectionApiSlice')>()),
  useGetIntersectionsQuery: () => ({ data: { content: [] }, isFetching: false }),
  useLazyGetIntersectionsQuery: () => [mocks.fetchPage],
  useDeleteIntersectionMutation: () => [mocks.deleteIntersection],
}))

const tab = (organization = 1) => (
  <ThemeProvider theme={testTheme}>
    <Provider store={setupStore({ user: { value: { organization: { organization, name: 'Test Org' } } } })}>
      <BrowserRouter>
        <AdminIntersectionTab />
      </BrowserRouter>
    </Provider>
  </ThemeProvider>
)

const renderTab = () => render(tab())

const firstIntersection = {
  intersection_id: '123',
  intersection_name: 'Main & First',
  origin_ip: '192.0.2.1',
  rsus: '192.0.2.2',
}
const secondIntersection = { ...firstIntersection, intersection_id: '456' }
const bulkDeleteAction = () =>
  mocks.tableProps.current.actions.find((action: any) => action.position === 'toolbarOnSelect')
const confirmation = () => vi.mocked(confirmAlert).mock.lastCall![0]
const confirmDeletion = async () => {
  await act(async () => {
    await confirmation().buttons!.find((button) => button.label === 'Yes')!.onClick!()
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.deleteIntersection.mockReturnValue({ unwrap: async () => undefined })
})

afterEach(() => vi.restoreAllMocks())

test('loads intersections and maps linked RSUs for display', async () => {
  const rsus = ['192.0.2.2', '192.0.2.3']
  const content = [{ ...firstIntersection, intersection_id: 123, rsus }, secondIntersection]
  mocks.fetchPage.mockReturnValueOnce({ unwrap: async () => ({ content, totalElements: 2 }) })
  renderTab()
  expect(screen.getByTestId('admin-table')).toBeTruthy()
  expect(mocks.tableProps.current.columns.map((column: any) => column.field)).toEqual([
    'intersection_id',
    'intersection_name',
    'origin_ip',
    'rsus',
  ])
  expect(mocks.tableProps.current.tableRef).toBeTruthy()

  await act(async () => {
    await expect(
      mocks.tableProps.current.handleQueryChange({ page: 0, pageSize: 25, search: '', orderByCollection: [] })
    ).resolves.toEqual({
      data: [{ ...firstIntersection, rsus: rsus.join(', ') }, secondIntersection],
      page: 0,
      totalCount: 2,
    })
  })
})

test('deletes all selected intersections even when the toolbar receives only the visible row', async () => {
  renderTab()
  expect(mocks.tableProps.current.selectionKeyField).toBe('intersection_id')
  expect(mocks.tableProps.current.selectedRows).toEqual([])
  expect(bulkDeleteAction().disabled).toBe(true)

  act(() => mocks.tableProps.current.onSelectionChange([firstIntersection, secondIntersection]))
  expect(bulkDeleteAction().disabled).toBe(false)
  bulkDeleteAction().onClick({}, [secondIntersection])
  expect(confirmation().message).toContain('delete 2 Intersections')
  expect(mocks.deleteIntersection).not.toHaveBeenCalled()
  await confirmDeletion()

  expect(mocks.deleteIntersection.mock.calls).toEqual([['123'], ['456']])
  expect(mocks.tableProps.current.selectedRows).toEqual([])
  expect(bulkDeleteAction().disabled).toBe(true)
})

test('removes a successfully deleted intersection from the current selection', async () => {
  renderTab()
  act(() => mocks.tableProps.current.onSelectionChange([firstIntersection, secondIntersection]))

  mocks.tableProps.current.actions[1].onClick({}, firstIntersection)
  expect(confirmation().message).toContain('"123"')
  await confirmDeletion()

  expect(mocks.deleteIntersection.mock.calls).toEqual([['123']])
  expect(mocks.tableProps.current.selectedRows).toEqual([secondIntersection])
})

test.each([1, 2])('removes successful deletions from organization %i even when another request fails first', async (organization) => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  let finishDeletion!: () => void
  const request = new Promise<void>((resolve) => {
    finishDeletion = resolve
  })
  mocks.deleteIntersection
    .mockReturnValueOnce({ unwrap: () => request })
    .mockReturnValueOnce({ unwrap: () => Promise.reject(new Error('request failed')) })
  const newlySelectedIntersection = { ...firstIntersection, intersection_id: '789' }
  const { rerender } = renderTab()
  act(() => mocks.tableProps.current.onSelectionChange([firstIntersection, secondIntersection]))
  bulkDeleteAction().onClick()
  await confirmDeletion()

  rerender(tab(organization))
  act(() =>
    mocks.tableProps.current.onSelectionChange([firstIntersection, secondIntersection, newlySelectedIntersection])
  )
  await act(async () => {
    finishDeletion()
    await request
  })

  expect(mocks.tableProps.current.selectedRows).toEqual([secondIntersection, newlySelectedIntersection])
})

test.each([
  ['row', { data: { detail: 'Intersection is in use' } }, 'Failed to delete intersection 123: Intersection is in use'],
  ['row', new Error('Network error'), 'Failed to delete intersection 123'],
  [
    'bulk',
    { data: { detail: 'Intersection is in use' } },
    'Failed to delete one or more Intersection(s): Intersection is in use',
  ],
  ['bulk', new Error('Network error'), 'Failed to delete one or more Intersection(s)'],
])('keeps selection after a failed %s delete and shows the server detail when available', async (action, error, message) => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const errorToast = vi.spyOn(toast, 'error')
  mocks.deleteIntersection.mockReturnValue({ unwrap: () => Promise.reject(error) })
  renderTab()
  act(() => mocks.tableProps.current.onSelectionChange([firstIntersection, secondIntersection]))

  if (action === 'bulk') {
    bulkDeleteAction().onClick()
  } else {
    mocks.tableProps.current.actions[1].onClick({}, firstIntersection)
  }
  await confirmDeletion()

  expect(errorToast).toHaveBeenCalledWith(message, expect.any(Object))
  expect(mocks.tableProps.current.selectedRows).toEqual([firstIntersection, secondIntersection])
})

test('hides selected intersections and disables bulk delete after switching organizations', () => {
  const { rerender } = renderTab()
  act(() => mocks.tableProps.current.onSelectionChange([firstIntersection]))
  expect(bulkDeleteAction().disabled).toBe(false)

  rerender(tab(2))

  expect(mocks.tableProps.current.selectedRows).toEqual([])
  expect(bulkDeleteAction().disabled).toBe(true)
})

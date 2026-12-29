import { act, render, screen } from '@testing-library/react'
import { Provider } from 'react-redux'
import { ThemeProvider } from '@mui/material'
import { BrowserRouter } from 'react-router-dom'
import { confirmAlert } from 'react-confirm-alert'
import toast from 'react-hot-toast'
import { vi } from 'vitest'
import { setupStore } from '../../store'
import { testTheme } from '../../styles'
import AdminUserTab from './AdminUserTab'

const mocks = vi.hoisted(() => ({
  tableProps: { current: null as any },
  deleteUser: vi.fn(),
  deleteUsers: vi.fn(),
}))

vi.mock('react-confirm-alert', () => ({ confirmAlert: vi.fn() }))
vi.mock('react-hot-toast', () => ({
  default: { loading: vi.fn(() => 'delete-toast'), success: vi.fn(), error: vi.fn() },
}))

vi.mock('../../components/AdminTable', () => ({
  default: (props: any) => {
    mocks.tableProps.current = props
    return <div data-testid="admin-table" />
  },
}))

vi.mock('../api/userApiSlice', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/userApiSlice')>()),
  useGetUsersQuery: () => ({ data: { content: [] }, isFetching: false }),
  useLazyGetUsersQuery: () => [vi.fn()],
  useDeleteUserMutation: () => [mocks.deleteUser],
  useDeleteMultipleUsersMutation: () => [mocks.deleteUsers],
}))

const selectedUser = {
  id: 1,
  email: 'person@example.com',
  first_name: 'Test',
  last_name: 'Person',
  super_user: false,
  organizations: [],
}
const otherUser = { ...selectedUser, id: 2, email: 'other@example.com' }
const bulkDeleteAction = () =>
  mocks.tableProps.current.actions.find((action: any) => action.position === 'toolbarOnSelect')
const confirmation = () => vi.mocked(confirmAlert).mock.lastCall![0]
const confirmDeletion = async () => {
  await act(async () => {
    await confirmation().buttons!.find((button) => button.label === 'Yes')!.onClick!()
  })
}

const tab = (organization = 1) => (
  <ThemeProvider theme={testTheme}>
    <Provider store={setupStore({ user: { value: { organization: { organization, name: 'Test Org' } } } })}>
      <BrowserRouter>
        <AdminUserTab />
      </BrowserRouter>
    </Provider>
  </ThemeProvider>
)

const renderTab = () => render(tab())

beforeEach(() => {
  vi.clearAllMocks()
  mocks.deleteUser.mockReturnValue({ unwrap: async () => undefined })
  mocks.deleteUsers.mockReturnValue({ unwrap: async () => undefined })
})

test('confirms deletion of users selected across pages and clears selection on success', async () => {
  renderTab()
  expect(screen.getByTestId('admin-table')).toBeTruthy()
  expect(mocks.tableProps.current.selectionKeyField).toBe('email')
  expect(mocks.tableProps.current.selectedRows).toEqual([])
  expect(bulkDeleteAction().disabled).toBe(true)

  act(() => mocks.tableProps.current.onSelectionChange([selectedUser, otherUser]))
  expect(bulkDeleteAction().disabled).toBe(false)
  bulkDeleteAction().onClick({}, [otherUser])

  expect(confirmation().message).toContain('delete 2 users')
  confirmation().buttons!.find((button) => button.label === 'No')!.onClick!()
  expect(mocks.deleteUsers).not.toHaveBeenCalled()

  bulkDeleteAction().onClick({}, [otherUser])
  await confirmDeletion()
  expect(mocks.deleteUsers).toHaveBeenCalledTimes(1)
  expect(mocks.deleteUsers).toHaveBeenCalledWith([selectedUser.email, otherUser.email])
  expect(mocks.tableProps.current.selectedRows).toEqual([])
  expect(bulkDeleteAction().disabled).toBe(true)
})

test('keeps selected users after failed bulk deletion and removes only a successfully deleted row', async () => {
  mocks.deleteUsers.mockReturnValueOnce({ unwrap: () => Promise.reject(new Error('request failed')) })
  renderTab()
  act(() => mocks.tableProps.current.onSelectionChange([selectedUser, otherUser]))

  bulkDeleteAction().onClick()
  await confirmDeletion()
  expect(toast.error).toHaveBeenCalledWith('Failed to delete Users due to error: Error: request failed', {
    id: 'delete-toast',
  })
  expect(mocks.tableProps.current.selectedRows).toEqual([selectedUser, otherUser])

  mocks.tableProps.current.actions[1].onClick({}, selectedUser)
  await confirmDeletion()
  expect(mocks.deleteUser.mock.calls).toEqual([[selectedUser.email]])
  expect(mocks.tableProps.current.selectedRows).toEqual([otherUser])
})

test('hides selected users and disables bulk delete after switching organizations', () => {
  const { rerender } = renderTab()
  act(() => mocks.tableProps.current.onSelectionChange([selectedUser]))
  expect(bulkDeleteAction().disabled).toBe(false)

  rerender(tab(2))

  expect(mocks.tableProps.current.selectedRows).toEqual([])
  expect(bulkDeleteAction().disabled).toBe(true)
})

test('deleting a user after switching organizations does not restore the old selection', async () => {
  const { rerender } = renderTab()
  act(() => mocks.tableProps.current.onSelectionChange([selectedUser]))
  rerender(tab(2))

  mocks.tableProps.current.actions[1].onClick({}, otherUser)
  await confirmDeletion()

  expect(mocks.deleteUser).toHaveBeenCalledWith(otherUser.email)
  expect(mocks.tableProps.current.selectedRows).toEqual([])
  expect(bulkDeleteAction().disabled).toBe(true)
})

test('global user deletion removes the deleted email from a selection saved in another organization', async () => {
  const { rerender } = renderTab()
  act(() => mocks.tableProps.current.onSelectionChange([selectedUser, otherUser]))
  rerender(tab(2))

  mocks.tableProps.current.actions[1].onClick({}, selectedUser)
  await confirmDeletion()

  expect(mocks.tableProps.current.selectedRows).toEqual([])
  rerender(tab())
  expect(mocks.tableProps.current.selectedRows).toEqual([otherUser])
})

test.each([1, 2])('bulk delete preserves a newer selection in organization %i', async (organization) => {
  let finishDeletion!: () => void
  const request = new Promise<void>((resolve) => {
    finishDeletion = resolve
  })
  mocks.deleteUsers.mockReturnValueOnce({ unwrap: () => request })
  const { rerender } = renderTab()
  act(() => mocks.tableProps.current.onSelectionChange([selectedUser]))
  bulkDeleteAction().onClick()
  const deletion = confirmation().buttons!.find((button) => button.label === 'Yes')!.onClick!()

  rerender(tab(organization))
  act(() => mocks.tableProps.current.onSelectionChange([selectedUser, otherUser]))
  await act(async () => {
    finishDeletion()
    await deletion
  })

  expect(mocks.deleteUsers).toHaveBeenCalledWith([selectedUser.email])
  expect(mocks.tableProps.current.selectedRows).toEqual([otherUser])
})

import { render, act } from '@testing-library/react'
import { vi } from 'vitest'
import AdminUserTab from './AdminUserTab'
import { Provider } from 'react-redux'
import { ThemeProvider } from '@mui/material'
import { testTheme } from '../../styles'
import { setupStore } from '../../store'
import { BrowserRouter } from 'react-router-dom'
import toast from 'react-hot-toast'

let capturedHandleQueryChange: ((query: any) => Promise<any>) | undefined
let capturedIsLoading: boolean | undefined
const mockTrigger = vi.fn()
const mockMarkTableRenderedData = vi.fn()
const mockQueryRef: { current: any } = { current: null }

vi.mock('../../components/AdminTable', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../components/AdminTable')>()),
  default: (props: any) => {
    capturedHandleQueryChange = props.handleQueryChange
    capturedIsLoading = props.isLoading
    return <div data-testid="admin-table" />
  },
}))

vi.mock('../../hooks/useAdminTableQuerySync', () => ({
  useAdminTableQuerySync: () => ({
    currentQueryRef: mockQueryRef,
    markTableRenderedData: mockMarkTableRenderedData,
    handleRefresh: vi.fn(),
  }),
}))

vi.mock('../api/userApiSlice', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/userApiSlice')>()),
  useLazyGetUsersQuery: () => [mockTrigger],
  useGetUsersQuery: () => ({ data: undefined }),
  useDeleteUserMutation: () => [vi.fn()],
  useDeleteMultipleUsersMutation: () => [vi.fn()],
}))

vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), loading: vi.fn() }),
}))

const renderTab = (organization = 1) =>
  render(
    <ThemeProvider theme={testTheme}>
      <Provider store={setupStore({ user: { value: { organization: { organization, name: 'Test Org' } } } } as any)}>
        <BrowserRouter>
          <AdminUserTab />
        </BrowserRouter>
      </Provider>
    </ThemeProvider>
  )

const makeQuery = (overrides = {}) => ({ page: 2, pageSize: 10, search: 'abc', orderByCollection: [], ...overrides })

const callHandler = async (query: any) => {
  let result: any
  await act(async () => {
    result = await capturedHandleQueryChange!(query)
  })
  return result
}

describe('handleQueryChange', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockQueryRef.current = null
    capturedHandleQueryChange = undefined
    capturedIsLoading = undefined
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it('returns fetched data and stores the query when successful', async () => {
    const response = { content: [{ email: 'a@b.c' }], totalElements: 7 }
    mockTrigger.mockReturnValue({ unwrap: () => Promise.resolve(response) })
    renderTab()

    const result = await callHandler(makeQuery())

    const expectedParams = { page: 2, size: 10, sort: 'first_name,asc', search: 'abc', organization: 1 }
    expect(mockTrigger).toHaveBeenCalledWith(expectedParams)
    expect(mockQueryRef.current).toEqual(expectedParams)
    expect(mockMarkTableRenderedData).toHaveBeenCalledWith(expectedParams, response)
    expect(result).toEqual({ data: [{ email: 'a@b.c' }], page: 2, totalCount: 7 })
  })

  it('falls back to empty data and zero count when the result has no content or totalElements', async () => {
    mockTrigger.mockReturnValue({ unwrap: () => Promise.resolve({}) })
    renderTab()

    const result = await callHandler(makeQuery())

    expect(result).toEqual({ data: [], page: 2, totalCount: 0 })
  })

  it('keeps the requested page when the organization is unchanged', async () => {
    mockQueryRef.current = { organization: 1 }
    mockTrigger.mockReturnValue({ unwrap: () => Promise.resolve({ content: [], totalElements: 0 }) })
    renderTab()

    const query = makeQuery()
    const result = await callHandler(query)

    expect(query.page).toBe(2)
    expect(mockTrigger).toHaveBeenCalledWith(expect.objectContaining({ page: 2, organization: 1 }))
    expect(result.page).toBe(2)
  })

  it('resets to page 0 when the organization changed', async () => {
    mockQueryRef.current = { organization: 2 }
    mockTrigger.mockReturnValue({ unwrap: () => Promise.resolve({ content: [], totalElements: 0 }) })
    renderTab()

    const query = makeQuery()
    const result = await callHandler(query)

    expect(query.page).toBe(0)
    expect(mockTrigger).toHaveBeenCalledWith(expect.objectContaining({ page: 0, organization: 1 }))
    expect(mockQueryRef.current.organization).toBe(1)
    expect(result.page).toBe(0)
  })

  it('shows an error toast and returns empty data when the fetch fails', async () => {
    mockTrigger.mockReturnValue({ unwrap: () => Promise.reject(new Error('boom')) })
    renderTab()

    const result = await callHandler(makeQuery({ page: 3 }))

    expect(toast.error).toHaveBeenCalledWith('Failed to fetch Users')
    expect(mockMarkTableRenderedData).not.toHaveBeenCalled()
    expect(result).toEqual({ data: [], page: 3, totalCount: 0 })
  })

  it('sorts by the first order in orderByCollection', async () => {
    mockTrigger.mockReturnValue({ unwrap: () => Promise.resolve({ content: [], totalElements: 0 }) })
    renderTab()

    await callHandler(makeQuery({ orderByCollection: [{ orderBy: { field: 'email' }, orderDirection: 'desc' }] }))

    expect(mockTrigger).toHaveBeenCalledWith(expect.objectContaining({ sort: 'email,desc' }))
  })

  it('returns the latest result when an older query completes afterward', async () => {
    let resolveOlder!: (result: any) => void
    let resolveLatest!: (result: any) => void
    const olderResponse = new Promise<any>((resolve) => {
      resolveOlder = resolve
    })
    const latestResponse = new Promise<any>((resolve) => {
      resolveLatest = resolve
    })
    mockTrigger.mockImplementation((params) => ({
      unwrap: () => (params.search === 'older' ? olderResponse : latestResponse),
    }))
    renderTab()

    let olderRequest!: Promise<any>
    let latestRequest!: Promise<any>
    act(() => {
      olderRequest = capturedHandleQueryChange!(makeQuery({ search: 'older' }))
      latestRequest = capturedHandleQueryChange!(makeQuery({ search: 'latest' }))
    })

    const latestData = { content: [{ email: 'latest@example.com' }], totalElements: 1 }
    await act(async () => {
      resolveLatest(latestData)
      await latestRequest
    })

    const olderData = { content: [{ email: 'older@example.com' }], totalElements: 1 }
    let olderResult: any
    await act(async () => {
      resolveOlder(olderData)
      olderResult = await olderRequest
    })

    expect(olderResult).toEqual({ data: latestData.content, page: 2, totalCount: 1 })
    expect(mockMarkTableRenderedData).toHaveBeenCalledTimes(1)
    expect(mockMarkTableRenderedData).toHaveBeenCalledWith(
      expect.objectContaining({ search: 'latest' }),
      latestData
    )
    expect(capturedIsLoading).toBe(false)
  })

  it('keeps loading active when a stale request completes while the latest is pending', async () => {
    let resolveOlder!: (result: any) => void
    let resolveLatest!: (result: any) => void
    const olderResponse = new Promise<any>((resolve) => {
      resolveOlder = resolve
    })
    const latestResponse = new Promise<any>((resolve) => {
      resolveLatest = resolve
    })
    mockTrigger.mockImplementation((params) => ({
      unwrap: () => (params.search === 'older' ? olderResponse : latestResponse),
    }))
    renderTab()

    let olderRequest!: Promise<any>
    let latestRequest!: Promise<any>
    act(() => {
      olderRequest = capturedHandleQueryChange!(makeQuery({ search: 'older' }))
      latestRequest = capturedHandleQueryChange!(makeQuery({ search: 'latest' }))
    })

    await act(async () => {
      resolveOlder({ content: [{ email: 'older@example.com' }], totalElements: 1 })
      await Promise.resolve()
    })
    expect(capturedIsLoading).toBe(true)
    expect(mockMarkTableRenderedData).not.toHaveBeenCalled()

    const latestData = { content: [{ email: 'latest@example.com' }], totalElements: 1 }
    await act(async () => {
      resolveLatest(latestData)
      await Promise.all([olderRequest, latestRequest])
    })

    expect(mockMarkTableRenderedData).toHaveBeenCalledTimes(1)
    expect(mockMarkTableRenderedData).toHaveBeenCalledWith(
      expect.objectContaining({ search: 'latest' }),
      latestData
    )
    expect(capturedIsLoading).toBe(false)
  })
})

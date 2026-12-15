import fetchMock from 'jest-fetch-mock'
import { setupStore } from '../../store'
import { rsuApiSlice } from './rsuApiSlice'

const page = (ips: string[], number: number, totalPages: number) =>
  JSON.stringify({
    content: ips.map((ip) => ({ ip, owner_organization: 'Org' })),
    totalElements: 0,
    totalPages,
    size: 100,
    number,
  })

describe('getAllOrgRsus', () => {
  beforeEach(() => {
    fetchMock.resetMocks()
    fetchMock.doMock()
  })

  afterEach(() => {
    fetchMock.dontMock()
  })

  it('fetches every page so RSUs past the first page are included', async () => {
    fetchMock.mockResponses(page(['10.0.0.1', '10.0.0.2'], 0, 2), page(['10.0.0.3'], 1, 2))
    const store = setupStore({})
    const rsus = await store.dispatch(rsuApiSlice.endpoints.getAllOrgRsus.initiate(7)).unwrap()

    expect(rsus.map((rsu) => rsu.ip)).toEqual(['10.0.0.1', '10.0.0.2', '10.0.0.3'])
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const requests = fetchMock.mock.calls.map(([request]) => request as Request)
    expect(requests.map((request) => new URL(request.url).searchParams.get('page'))).toEqual(['0', '1'])
    expect(requests.every((request) => request.headers.get('Organization') === '7')).toBe(true)
    // The server's default page size applies; the client does not pick one
    expect(requests.every((request) => new URL(request.url).searchParams.get('size') === null)).toBe(true)
  })

  it('names the page and organization when a page is missing its RSU list', async () => {
    fetchMock.mockResponses(page(['10.0.0.1'], 0, 2), JSON.stringify({ unexpected: true }))
    const store = setupStore({})

    await expect(store.dispatch(rsuApiSlice.endpoints.getAllOrgRsus.initiate(7)).unwrap()).rejects.toEqual({
      status: 'CUSTOM_ERROR',
      error: 'RSU list page 2 of 2 for organization 7 did not contain a "content" array of RSUs',
      data: { unexpected: true },
    })
  })

  it('fails rather than returning a partial list when a later page fails', async () => {
    fetchMock.mockResponses(page(['10.0.0.1'], 0, 2), [JSON.stringify({ message: 'boom' }), { status: 500 }])
    const store = setupStore({})

    await expect(store.dispatch(rsuApiSlice.endpoints.getAllOrgRsus.initiate(7)).unwrap()).rejects.toMatchObject({
      status: 500,
    })
  })
})

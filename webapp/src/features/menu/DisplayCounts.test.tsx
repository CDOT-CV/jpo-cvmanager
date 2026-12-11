import { fireEvent, render, screen, within } from '@testing-library/react'
import DisplayCounts from './DisplayCounts'
import { Provider } from 'react-redux'
import { ThemeProvider } from '@mui/material'
import { testTheme } from '../../styles'
import { setupStore } from '../../store'
import { MockLocalizationProvider, replaceChaoticIds } from '../../utils/test-utils'
import { MessageType } from '../../models/MessageTypes'
import { vi } from 'vitest'
import { useGetRsuCountsQuery } from '../api/rsuCountsApiSlice'

vi.mock('../api/rsuCountsApiSlice', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/rsuCountsApiSlice')>()
  return {
    ...actual,
    useGetRsuCountsQuery: vi.fn(),
  }
})

const mockUseGetRsuCountsQuery = vi.mocked(useGetRsuCountsQuery)

const mockQueryResult = <T,>(result: T): ReturnType<typeof useGetRsuCountsQuery> =>
  result as unknown as ReturnType<typeof useGetRsuCountsQuery>

const successCountsQuery = {
  currentData: [
    {
      message_type: 'BSM',
      rsu_ip: '10.0.0.11',
      ode_input_count: 100,
      ode_output_count: 95,
      road: 'I25',
    },
  ],
  isFetching: false,
  isError: false,
  error: undefined,
}

// // Mock the @mui/x-date-pickers module
vi.mock('@mui/x-date-pickers', async () => {
  const actual: any = await vi.importActual('@mui/x-date-pickers')
  return {
    ...actual,
    LocalizationProvider: MockLocalizationProvider,
  }
})

// Mock the dayjs library with timezone support
vi.mock('dayjs', async () => {
  const actualDayjs: any = await vi.importActual('dayjs')
  const utc = await import('dayjs/plugin/utc')
  const timezone = await import('dayjs/plugin/timezone')

  // Extend dayjs with required plugins
  actualDayjs.extend(utc.default)
  actualDayjs.extend(timezone.default)

  // Create mock function
  const mockDayjs = (date?: any) => {
    const instance = date ? actualDayjs(date) : actualDayjs()
    return instance.tz('America/Denver')
  }

  // Copy all static methods and properties from actual dayjs
  Object.keys(actualDayjs).forEach((key) => {
    if (!(key in mockDayjs)) {
      mockDayjs[key] = actualDayjs[key]
    }
  })

  // Ensure timezone method is available
  mockDayjs.extend = actualDayjs.extend
  mockDayjs.Ls = actualDayjs.Ls

  return {
    default: mockDayjs,
    ...actualDayjs,
  }
})

it('should take a snapshot', () => {
  mockUseGetRsuCountsQuery.mockReturnValue(mockQueryResult(successCountsQuery))
  const { container } = render(
    <ThemeProvider theme={testTheme}>
      <Provider
        store={setupStore({
          menu: {
            value: {
              countsStartDate: new Date('2024-04-09T00:00:00Z'),
              countsEndDate: new Date('2024-04-10T00:00:00Z'),
              countsMsgType: 'BSM' as MessageType,
            },
          },
          user: {
            value: {
              organization: {
                name: 'Test Org',
              },
            },
          },
        })}
      >
        <DisplayCounts />
      </Provider>
    </ThemeProvider>
  )

  expect(replaceChaoticIds(container)).toMatchSnapshot()
})

it('shows the Intersection API ProblemDetail when message counts fail', () => {
  mockUseGetRsuCountsQuery.mockReturnValue(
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
          menu: {
            value: {
              countsStartDate: new Date('2024-04-09T00:00:00Z'),
              countsEndDate: new Date('2024-04-10T00:00:00Z'),
              countsMsgType: 'BSM' as MessageType,
            },
          },
          user: {
            value: {
              organization: {
                name: 'Test Org',
              },
            },
          },
        })}
      >
        <DisplayCounts />
      </Provider>
    </ThemeProvider>
  )

  expect(screen.getByRole('alert')).toHaveTextContent(
    'The message counts query ran out of memory. Please select a shorter time range.'
  )
})

const renderCounts = (organizationName?: string) => render(
  <ThemeProvider theme={testTheme}>
    <Provider store={setupStore({ user: { value: { organization: { name: organizationName } } } })}>
      <DisplayCounts />
    </Provider>
  </ThemeProvider>
)

it('sorts RSU addresses and ingest counts in both directions', () => {
  const first = successCountsQuery.currentData[0]
  mockUseGetRsuCountsQuery.mockReturnValue(mockQueryResult({
    ...successCountsQuery,
    currentData: [
      { ...first, rsu_ip: '10.0.0.10', ode_input_count: 2 },
      { ...first, rsu_ip: '10.0.0.2', ode_input_count: 100 },
    ],
  }))
  renderCounts('Test Org')
  const table = within(screen.getByRole('table', { name: 'Fleet message counts' }))
  const rowIps = () => table.getAllByRole('row').slice(1).map((row) => within(row).getAllByRole('cell')[0].textContent)

  const rsu = table.getByRole('button', { name: 'RSU' })
  fireEvent.click(rsu)
  expect(rowIps()).toEqual(['10.0.0.2', '10.0.0.10'])
  fireEvent.click(rsu)
  expect(rowIps()).toEqual(['10.0.0.10', '10.0.0.2'])

  const ingested = table.getByRole('button', { name: 'Ingested' })
  fireEvent.click(ingested)
  expect(rowIps()).toEqual(['10.0.0.10', '10.0.0.2'])
  fireEvent.click(ingested)
  expect(rowIps()).toEqual(['10.0.0.2', '10.0.0.10'])
})

it('keeps current counts visible while refreshing the same query', () => {
  mockUseGetRsuCountsQuery.mockReturnValue(mockQueryResult({ ...successCountsQuery, isFetching: true }))
  renderCounts('Test Org')
  expect(screen.getByText('10.0.0.11')).toBeVisible()
  expect(screen.queryByText('Loading message counts')).not.toBeInTheDocument()
})

it('prompts for an organization before showing counts', () => {
  mockUseGetRsuCountsQuery.mockReturnValue(mockQueryResult({}))
  renderCounts()
  expect(screen.getByText('Select an organization to view counts')).toBeVisible()
})

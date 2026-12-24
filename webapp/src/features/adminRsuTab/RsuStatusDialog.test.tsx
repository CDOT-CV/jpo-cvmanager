import { ThemeProvider } from '@mui/material'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { vi } from 'vitest'
import RsuApi, { type RsuState } from '../../apis/intersections/rsu-api'
import { Provider } from 'react-redux'
import { setupStore } from '../../store'
import { testTheme } from '../../styles'
import { replaceChaoticIds } from '../../utils/test-utils'
import RsuStatusDialog, { getChartExtent } from './RsuStatusDialog'

beforeAll(() => {
  // jsdom doesn't implement ResizeObserver, which recharts' ResponsiveContainer requires
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as any
  // Mock the Date object to always return a fixed date
  // Only fake Date so testing-library's async polling keeps working
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2025-12-05T00:00:00Z'))
})

afterAll(() => {
  // Restore the Date object to its original behavior
  vi.useRealTimers()
})

it('computes chart bounds for a long history without spreading the samples into function arguments', () => {
  const count = 150_000
  const points = Array.from({ length: count }, (_, index) => ({
    time: (count - index) * 300_000,
    value: index - 1,
  }))

  expect(getChartExtent(points, 'time')).toEqual([300_000, count * 300_000])
  expect(getChartExtent(points, 'value')).toEqual([-1, count - 2])
})

it('should take a snapshot', () => {
  render(
    <ThemeProvider theme={testTheme}>
      <Provider
        store={setupStore({
          user: { value: { authLoginData: { token: '' } } },
        })}
      >
        <RsuStatusDialog open={true} onClose={() => {}} rsuIp="10.0.0.180" token="test-token" />
      </Provider>
    </ThemeProvider>
  )

  expect(replaceChaoticIds(document.body)).toMatchSnapshot()
})

it('should take a snapshot with historical data', async () => {
  const base = new Date('2025-12-04T00:00:00Z').getTime()
  const historicalData: RsuState[] = [0, 1, 2, 3].map((i) => ({
    timestamp: base + i * 3600 * 1000,
    intersectionID: '12109',
    rsuIP: '10.0.0.180',
    temperature: 40 + i * 2,
    uptime: 3600 * (i + 1),
    mode: 1,
  }))
  vi.spyOn(RsuApi, 'getLatestRsuStatus').mockResolvedValue(historicalData[historicalData.length - 1])
  vi.spyOn(RsuApi, 'getAggregatedRsuStatus').mockResolvedValue(historicalData)

  render(
    <ThemeProvider theme={testTheme}>
      <Provider
        store={setupStore({
          user: { value: { authLoginData: { token: '' } } },
        })}
      >
        <RsuStatusDialog open={true} onClose={() => {}} rsuIp="10.0.0.180" token="test-token" />
      </Provider>
    </ThemeProvider>
  )

  fireEvent.click(await screen.findByRole('button', { name: 'Generate' }))
  await waitFor(() => expect(RsuApi.getAggregatedRsuStatus).toHaveBeenCalled())
  await act(async () => {})

  expect(replaceChaoticIds(document.body)).toMatchSnapshot()
})

it.each([
  { temperature: null, uptime: 3600, shown: 'Uptime', missing: 'Temperature' },
  { temperature: 35, uptime: null, shown: 'Temperature', missing: 'Uptime' },
])('renders only the $shown chart when $missing is missing', async ({ temperature, uptime, shown, missing }) => {
  const reading: RsuState = {
    timestamp: Date.parse('2025-12-05T00:00:00Z'),
    intersectionID: '12109',
    rsuIP: '10.0.0.180',
    temperature,
    uptime,
    mode: 3,
  }
  vi.spyOn(RsuApi, 'getLatestRsuStatus').mockResolvedValue(reading)
  vi.spyOn(RsuApi, 'getAggregatedRsuStatus').mockResolvedValue([reading])
  const bounds = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 800, 300))

  try {
    render(
      <ThemeProvider theme={testTheme}>
        <Provider store={setupStore({ user: { value: { authLoginData: { token: '' } } } })}>
          <RsuStatusDialog open onClose={() => {}} rsuIp={reading.rsuIP} token="test-token" />
        </Provider>
      </ThemeProvider>
    )

    fireEvent.click(screen.getByRole('button', { name: 'Generate' }))

    expect(await screen.findByRole('heading', { name: new RegExp(shown + ' for') })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: new RegExp(missing + ' for') })).not.toBeInTheDocument()
    if (uptime === null) expect(screen.getByText('No RSU reboot data.')).toBeInTheDocument()
    await waitFor(() => {
      const marker = document.querySelector('.recharts-scatter-symbol path[fill="currentColor"]')
      expect(marker?.getAttribute('transform')).toMatch(/translate\([\d.]+,\s*[\d.]+\)/)
    })
  } finally {
    bounds.mockRestore()
  }
})

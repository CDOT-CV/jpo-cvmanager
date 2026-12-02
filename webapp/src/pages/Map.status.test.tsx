import RsuMessageForwardingApi from '../apis/intersections/rsu-message-forwarding-api'
import { setFleetFilters } from '../features/menu/menuSlice'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { Provider } from 'react-redux'
import { ThemeProvider } from '@mui/material'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import MapPage from './Map'
import Menu from '../features/menu/Menu'
import EnvironmentVars from '../EnvironmentVars'
import { setupStore } from '../store'
import { testTheme } from '../styles'
import RsuApi from '../apis/rsu-api'
import { selectRsu } from '../generalSlices/rsuSlice'
import { selectActiveLayers } from './mapSlice'
import { updateConfigPoints } from '../generalSlices/configSlice'
import toast, { Toaster } from 'react-hot-toast'
import { RsuInfo } from '../models/RsuApi'
import { useGetScmsStatusQuery } from '../features/api/scmsApiSlice'
import { useGetRsuLastOnlineQuery, useGetRsuOnlineStatusesQuery } from '../features/api/rsuOnlineStatusApiSlice'

vi.mock('react-map-gl', async () => {
  const { forwardRef } = await import('react')
  return {
    default: forwardRef(({ children }: any, ref) => <div data-map-ref={Boolean(ref)}>{children}</div>),
    Popup: ({ children }: any) => <div data-testid="rsu-popup">{children}</div>,
    Source: ({ id, data, children }: any) => <div data-testid={id} data-source={JSON.stringify(data)}>{children}</div>,
    Layer: () => null,
  }
})

vi.mock('../features/api/scmsApiSlice', async (importOriginal) => ({
  ...await importOriginal<typeof import('../features/api/scmsApiSlice')>(),
  useGetScmsStatusQuery: vi.fn(),
}))

vi.mock('../features/api/rsuOnlineStatusApiSlice', async (importOriginal) => ({
  ...await importOriginal<typeof import('../features/api/rsuOnlineStatusApiSlice')>(),
  useGetRsuOnlineStatusesQuery: vi.fn(),
  useGetRsuLastOnlineQuery: vi.fn(),
}))

vi.mock('../features/api/rsuCountsApiSlice', async (importOriginal) => ({
  ...await importOriginal<typeof import('../features/api/rsuCountsApiSlice')>(),
  useGetRsuCountsQuery: () => ({ data: [] }),
}))

const ip = '10.0.0.1'
const originalRsuFeatureFlag = EnvironmentVars.ENABLE_RSU_FEATURES
const rsu: RsuInfo = {
  id: 1,
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [-104.9, 39.7] },
  properties: {
    rsu_id: 1,
    milepost: 1,
    geography: 'POINT (-104.9 39.7)',
    model_name: 'model',
    ipv4_address: ip,
    primary_route: 'I-25',
    serial_number: 'SN001',
    manufacturer_name: 'Acme',
    tim_deposit: false,
  },
}

const renderMap = async (withMenu = false, count = 1) => {
  const store = setupStore({ user: { value: {
    authLoginData: { token: 'test-token' },
    organization: { name: 'test-org', organization: 'test-org', role: 'admin' },
  } } })
  render(<ThemeProvider theme={testTheme}><Provider store={store}><MapPage />{withMenu && <Menu />}</Provider></ThemeProvider>)
  await waitFor(() => expect(store.getState().rsu.value.rsuData).toHaveLength(count))
  return store
}

const markerColor = () => JSON.parse(screen.getByTestId('rsu-source').getAttribute('data-source')!)
  .features[0].properties.display_color

describe('main map device health', () => {
  beforeEach(() => {
    EnvironmentVars.ENABLE_RSU_FEATURES = true
    vi.spyOn(RsuApi, 'getRsuInfo').mockResolvedValue({ rsuList: [rsu] })
    vi.spyOn(RsuApi, 'getWzdxData').mockResolvedValue({ features: [] } as any)
    vi.mocked(useGetRsuOnlineStatusesQuery).mockReturnValue({ currentData: {} } as any)
    vi.mocked(useGetScmsStatusQuery).mockReturnValue({ currentData: {} } as any)
    vi.mocked(useGetRsuLastOnlineQuery).mockReturnValue({ isError: true } as any)
  })

  afterEach(() => {
    EnvironmentVars.ENABLE_RSU_FEATURES = originalRsuFeatureFlag
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it.each([
    [{ isLoading: true }, 'Loading', '#B0B0B0'],
    [{ isError: true }, 'Unavailable', '#B0B0B0'],
    [{ currentData: {} }, 'Unknown', '#B0B0B0'],
    [{ currentData: { [ip]: { current_status: 'unknown' } } }, 'Unknown', '#B0B0B0'],
    [{ currentData: { [ip]: { current_status: 'offline' } } }, 'Offline', '#E94F37'],
    [{ currentData: { [ip]: { current_status: 'unstable' } } }, 'Unstable', '#D1A711'],
    [{ currentData: { [ip]: { current_status: 'online' } } }, 'Online', '#A1D363'],
  ])('uses the same status for markers and popups (%s)', async (query, label, color) => {
    vi.mocked(useGetRsuOnlineStatusesQuery).mockReturnValue(query as any)
    const store = await renderMap()
    expect(markerColor()).toBe(color)
    // Selection is driven by Redux, as it is after clicking an RSU on the map.
    act(() => { store.dispatch(selectRsu(rsu)) })
    const popup = within(screen.getByTestId('rsu-popup'))
    expect(popup.getAllByText(label).length).toBeGreaterThan(0)
    expect(popup.queryByText('Unhealthy')).not.toBeInTheDocument()
    expect(popup.queryByText(/not enrolled/)).not.toBeInTheDocument()
    expect(popup.queryByText(/Never/)).not.toBeInTheDocument()
  })

  it.each([
    [true, 'Healthy', '#A1D363'],
    [false, 'Unhealthy', '#E94F37'],
    [null, 'Unknown', '#B0B0B0'],
  ])('uses explicit SCMS health %s for markers and popup text', async (health, label, color) => {
    vi.mocked(useGetScmsStatusQuery).mockReturnValue({ currentData: { [ip]: { health, expiration: null } } } as any)
    const store = await renderMap()
    fireEvent.click(screen.getByLabelText('SCMS Status'))
    expect(markerColor()).toBe(color)
    act(() => { store.dispatch(selectRsu(rsu)) })
    expect(within(screen.getByTestId('rsu-popup')).getAllByText(label).length).toBeGreaterThan(0)
    expect(screen.getByText('No certificate expiration recorded')).toBeInTheDocument()
  })

  it('allows a failed online-status request to be retried', async () => {
    const refetch = vi.fn()
    vi.mocked(useGetRsuOnlineStatusesQuery).mockReturnValue({ isError: true, refetch } as any)
    await renderMap()
    fireEvent.click(screen.getByRole('button', { name: 'Show health data details' }))
    const alert = screen.getByRole('alert', { name: 'Online health warning' })
    fireEvent.click(within(alert).getByText('Retry'))
    expect(refetch).toHaveBeenCalledOnce()
  })

  it('switches RSU marker colors without changing the heatmap layer', async () => {
    vi.mocked(useGetRsuOnlineStatusesQuery).mockReturnValue({
      currentData: { [ip]: { current_status: 'online' } },
    } as any)
    vi.mocked(useGetScmsStatusQuery).mockReturnValue({
      currentData: { [ip]: { health: false, expiration: null } },
    } as any)

    const store = await renderMap()
    const healthControls = within(screen.getByRole('region', { name: 'RSU Health' }))
    expect(healthControls.getByRole('radiogroup', { name: 'RSU status view' })).toBeInTheDocument()
    fireEvent.click(screen.getByLabelText('Heatmap', { exact: true }))
    fireEvent.click(healthControls.getByLabelText('SCMS Status'))
    expect(markerColor()).toBe('#E94F37')
    fireEvent.click(healthControls.getByLabelText('Online Status'))
    expect(markerColor()).toBe('#A1D363')
    expect(selectActiveLayers(store.getState())).toEqual(expect.arrayContaining(['rsu-layer', 'heatmap-layer']))
  })

  it('opens fetch details without refreshing health or changing the status view', async () => {
    const refreshOnline = vi.fn()
    const refreshScms = vi.fn()
    vi.mocked(useGetRsuOnlineStatusesQuery).mockReturnValue({
      currentData: { [ip]: { current_status: 'online' } }, refetch: refreshOnline,
    } as any)
    vi.mocked(useGetScmsStatusQuery).mockReturnValue({
      currentData: { [ip]: { health: false, expiration: null } }, refetch: refreshScms,
    } as any)

    const store = await renderMap()
    const healthControls = within(screen.getByRole('region', { name: 'RSU Health' }))
    const activeLayers = selectActiveLayers(store.getState())
    fireEvent.click(healthControls.getByRole('button', { name: 'Show health data details' }))
    expect(healthControls.queryByRole('button', { name: 'Refresh health data' })).not.toBeInTheDocument()
    expect(refreshOnline).not.toHaveBeenCalled()
    expect(refreshScms).not.toHaveBeenCalled()
    expect(healthControls.getByLabelText('Online Status')).toBeChecked()
    expect(selectActiveLayers(store.getState())).toEqual(activeLayers)
    expect(markerColor()).toBe('#A1D363')
  })

  it('hides RSU status errors when RSU features are disabled', async () => {
    EnvironmentVars.ENABLE_RSU_FEATURES = false
    vi.mocked(useGetRsuOnlineStatusesQuery).mockReturnValue({ isError: true } as any)
    vi.mocked(useGetScmsStatusQuery).mockReturnValue({ isError: true } as any)
    await renderMap()
    expect(screen.queryByRole('region', { name: 'RSU Health' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Show health data details' })).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('hides map controls and stops placement while preserving configuration and fleet access', async () => {
    const store = await renderMap(true)
    fireEvent.click(screen.getByRole('radio', { name: 'SCMS Status' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Add Points' }))
    const coordinates = [[-105, 39], [-104, 39], [-104, 40], [-105, 39]]
    act(() => {
      store.dispatch(updateConfigPoints(coordinates))
      store.dispatch(selectRsu(rsu))
    })
    fireEvent.click(screen.getByRole('checkbox', { name: 'RSU Viewer' }))
    expect(screen.queryByRole('region', { name: 'RSU Health' })).not.toBeInTheDocument()
    expect(screen.queryByTestId('rsu-source')).not.toBeInTheDocument()
    expect(useGetRsuOnlineStatusesQuery).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({ skip: true }))
    expect(useGetScmsStatusQuery).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({ skip: true }))
    expect(screen.queryByText('RSU Configuration')).not.toBeInTheDocument()
    expect(screen.queryByTestId('rsu-popup')).not.toBeInTheDocument()
    expect(store.getState().config.value.configCoordinates).toEqual(coordinates)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'RSU Status' })) })
    expect(screen.getByRole('region', { name: 'Fleet filters' })).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'RSU Viewer' })).not.toBeChecked()
    fireEvent.click(screen.getByRole('checkbox', { name: 'RSU Viewer' }))
    expect(screen.getByRole('checkbox', { name: 'Add Points' })).not.toBeChecked()
    expect(useGetRsuOnlineStatusesQuery).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({ skip: false }))
    expect(useGetScmsStatusQuery).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({ skip: false }))
    expect(screen.getByRole('radio', { name: 'SCMS Status' })).toBeChecked()
    expect(screen.getByRole('button', { name: 'Clear configuration points' })).toBeEnabled()
  })

  describe('fleet filters', () => {
    const otherIp = '10.0.0.2'

    beforeEach(() => {
      vi.mocked(RsuApi.getRsuInfo).mockResolvedValue({ rsuList: [rsu, {
        ...rsu,
        id: 2,
        properties: { ...rsu.properties, ipv4_address: otherIp, primary_route: 'US-36', milepost: 12, manufacturer_name: 'abbott' },
      }] })
      vi.mocked(useGetRsuOnlineStatusesQuery).mockReturnValue({
        currentData: { [ip]: { current_status: 'offline' }, [otherIp]: { current_status: 'unstable' } },
      } as any)
    })

    const mapIps = () => JSON.parse(screen.getByTestId('rsu-source').getAttribute('data-source')!)
      .features.map((feature) => feature.properties.ipv4_address)

    const openFleetFilters = async () => {
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'RSU Status' })) })
      return within(screen.getByRole('region', { name: 'Fleet filters' }))
    }

    it('filters the map and table by route and milepost while keeping reports fleet-wide', async () => {
      await renderMap(true, 2)
      const filters = await openFleetFilters()
      const search = filters.getByRole('textbox', { name: 'Search RSUs' })
      const table = within(screen.getByText('Location', { selector: '[aria-sort]' }).closest('table')!)
      const report = within(screen.getByText('RSU Summary').parentElement!)

      expect(filters.getByRole('button', { name: 'Unknown (2)' })).toBeInTheDocument()
      fireEvent.change(search, { target: { value: 'us36 milepost 2' } })
      expect(mapIps()).toEqual([])
      fireEvent.change(search, { target: { value: 'us36 milepost 12' } })
      expect(filters.getByRole('button', { name: 'Offline (0)' })).toBeInTheDocument()
      expect(mapIps()).toEqual([otherIp])
      expect(table.queryByText(ip)).not.toBeInTheDocument()
      expect(table.getByText(otherIp)).toBeInTheDocument()
      expect(report.getByText(ip)).toBeInTheDocument()
    })

    it('combines vendor and health filters and clears them together', async () => {
      await renderMap(true, 2)
      const filters = await openFleetFilters()
      fireEvent.mouseDown(filters.getByRole('combobox', { name: 'Vendor' }))
      const vendors = within(screen.getByRole('listbox')).getAllByRole('option')
      expect(vendors.slice(1).map((option) => option.textContent)).toEqual(['abbott', 'Acme'])
      fireEvent.click(screen.getByRole('option', { name: 'Acme' }))
      fireEvent.click(filters.getByRole('button', { name: 'Offline (1)' }))

      const summary = screen.getByText(/Offline.*Showing 1 of 2 RSUs/)
      expect(screen.getByRole('checkbox', { name: 'RSU Viewer' }).closest('.MuiFormControlLabel-root')?.parentElement?.parentElement).toContainElement(summary)
      expect(mapIps()).toEqual([ip])
      expect(within(screen.getByText('Location', { selector: '[aria-sort]' }).closest('table')!).getByText(ip)).toBeInTheDocument()
      fireEvent.change(filters.getByRole('textbox', { name: 'Search RSUs' }), { target: { value: otherIp } })
      expect(mapIps()).toEqual([])
      fireEvent.click(filters.getByRole('button', { name: 'Clear filters' }))
      expect(mapIps()).toEqual([ip, otherIp])
    })

    it('keeps filters when reopening RSU Status from a map selection', async () => {
      vi.spyOn(RsuMessageForwardingApi, 'cached').mockResolvedValue(null)
      const store = await renderMap(true, 2)
      const filters = await openFleetFilters()
      const statusButton = screen.getByRole('button', { name: 'RSU Status' })
      expect(statusButton).toHaveAttribute('aria-expanded', 'true')
      fireEvent.change(filters.getByRole('textbox', { name: 'Search RSUs' }), { target: { value: otherIp } })

      act(() => { store.dispatch(selectRsu(rsu)) })
      expect(screen.queryByRole('region', { name: 'Fleet filters' })).not.toBeInTheDocument()
      expect(statusButton).toHaveAttribute('aria-expanded', 'false')

      act(() => { store.dispatch(selectRsu(null)) })
      expect(await screen.findByRole('region', { name: 'Fleet filters' })).toBeInTheDocument()
      expect(statusButton).toHaveAttribute('aria-expanded', 'true')

      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'RSU Status' })) })
      expect(screen.queryByRole('region', { name: 'Fleet filters' })).not.toBeInTheDocument()
      expect(mapIps()).toEqual([otherIp])

      act(() => { store.dispatch(selectRsu(rsu)) })
      expect(screen.getByTestId('rsu-popup')).toBeInTheDocument()
      const reopenedFilters = await openFleetFilters()
      expect(screen.queryByTestId('rsu-popup')).not.toBeInTheDocument()
      expect(reopenedFilters.getByRole('textbox', { name: 'Search RSUs' })).toHaveValue(otherIp)
    })

    it('limits bulk configuration to polygon matches visible through fleet filters', async () => {
      vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })))
      render(<Toaster />)
      const postRsuGeo = vi.spyOn(RsuApi, 'postRsuGeo')
        .mockResolvedValueOnce({ status: 200, body: [ip] } as any)
        .mockResolvedValueOnce({ status: 200, body: [ip, otherIp] } as any)
      const store = await renderMap(false, 2)
      act(() => {
        store.dispatch(updateConfigPoints([[-105, 39], [-104, 39], [-104, 40], [-105, 39]]))
        store.dispatch(setFleetFilters({ search: 'no matching device' }))
      })
      const configure = screen.getByRole('button', { name: 'Configure RSUs' })
      expect(configure).toBeDisabled()

      act(() => { store.dispatch(setFleetFilters({ search: otherIp })) })
      fireEvent.click(configure)
      expect(await screen.findByText('No RSUs in the selected area match the current filters.')).toBeInTheDocument()
      act(() => { toast.remove('rsu-geometry-empty') })
      fireEvent.click(configure)
      await waitFor(() => expect(store.getState().config.value.configList).toEqual([otherIp]))
      expect(postRsuGeo).toHaveBeenCalledTimes(2)
    })

    it('keeps the latest bulk selection when an older geometry request finishes last', async () => {
      type GeoResponse = Awaited<ReturnType<typeof RsuApi.postRsuGeo>>
      let resolveOlder!: (response: GeoResponse) => void
      vi.spyOn(RsuApi, 'postRsuGeo')
        .mockReturnValueOnce(new Promise<GeoResponse>((resolve) => { resolveOlder = resolve }))
        .mockResolvedValueOnce({ status: 200, body: [ip, otherIp] } as GeoResponse)
      const store = await renderMap(false, 2)
      act(() => {
        store.dispatch(updateConfigPoints([[-105, 39], [-104, 39], [-104, 40], [-105, 39]]))
        store.dispatch(setFleetFilters({ search: ip }))
      })
      const configure = screen.getByRole('button', { name: 'Configure RSUs' })
      fireEvent.click(configure)
      act(() => { store.dispatch(setFleetFilters({ search: otherIp })) })
      fireEvent.click(configure)
      await waitFor(() => expect(store.getState().config.value.configList).toEqual([otherIp]))

      await act(async () => { resolveOlder({ status: 200, body: [ip] } as GeoResponse) })
      expect(store.getState().config.value.configList).toEqual([otherIp])
    })
  })

  it('preserves polygon-selection and clear actions in the configuration controls', async () => {
    const store = await renderMap()
    const addPoints = screen.getByRole('checkbox', { name: 'Add Points' })
    const clear = screen.getByRole('button', { name: 'Clear configuration points' })
    expect(clear).toBeDisabled()
    fireEvent.click(addPoints)
    expect(addPoints).toBeChecked()
    act(() => { store.dispatch(updateConfigPoints([[-105, 39], [-104, 39], [-104, 40], [-105, 39]])) })
    expect(clear).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Configure RSUs' })).toBeEnabled()
    fireEvent.click(clear)
    expect(store.getState().config.value.configCoordinates).toEqual([])
    expect(clear).toBeDisabled()
  })
})

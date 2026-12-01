import { selectFleetPanel, setCountsMsgType, setFleetFilters } from '../features/menu/menuSlice'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { Provider } from 'react-redux'
import { ThemeProvider } from '@mui/material'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import MapPage from './Map'
import Menu from '../features/menu/Menu'
import * as AdminTableModule from '../components/AdminTable'
import * as ConfigureRsuModule from '../features/menu/ConfigureRSU'
import RsuMessageForwardingApi from '../apis/intersections/rsu-message-forwarding-api'
import EnvironmentVars from '../EnvironmentVars'
import { setupStore } from '../store'
import { testTheme } from '../styles'
import RsuApi from '../apis/rsu-api'
import { getRsuData, selectRsu } from '../generalSlices/rsuSlice'
import { navigateToRsus, selectActiveLayers } from './mapSlice'
import { MAP_LAYERS_PANEL_ID, RSU_STATUS_PANEL_ID } from './map-layout'
import toast from 'react-hot-toast'
import { clearConfig, geoRsuQuery, updateConfigPoints } from '../generalSlices/configSlice'
import { RsuInfo } from '../models/RsuApi'
import { useGetRsuCountsQuery } from '../features/api/rsuCountsApiSlice'
import { useGetScmsStatusQuery } from '../features/api/scmsApiSlice'
import { useGetRsuLastOnlineQuery, useGetRsuOnlineStatusesQuery } from '../features/api/rsuOnlineStatusApiSlice'

const cameraForBounds = vi.fn((_bounds: import('mapbox-gl').LngLatBounds, options: import('mapbox-gl').CameraForBoundsOptions): import('mapbox-gl').CameraOptions | undefined => ({ center: [-104.9, 39.7], zoom: 15, bearing: options.bearing }))
const jumpTo = vi.fn()

// These tests exercise map and fleet status behavior. Configuration forms have their own tests.
vi.mock('../features/menu/ConfigureRSU', () => ({ default: () => null }))

vi.mock('react-map-gl', async () => {
  const { forwardRef, useImperativeHandle } = await import('react')
  return {
    default: forwardRef(({ children }: any, ref) => {
      useImperativeHandle(ref, () => ({
        getCenter: () => ({ lng: -104.9, lat: 39.7 }),
        getZoom: () => 10,
        getBearing: () => 35,
        getContainer: () => document.querySelector('[data-testid=map-canvas]'),
        cameraForBounds,
        jumpTo,
      }))
      return <div data-testid="map-canvas">{children}</div>
    }),
    Popup: ({ children }: any) => <div data-testid="rsu-popup">{children}</div>,
    Source: ({ id, data, children }: any) => <div data-testid={id} data-source={JSON.stringify(data)}>{children}</div>,
    Layer: () => null,
    useMap: () => ({}),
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
  useGetRsuCountsQuery: vi.fn(),
  useGetRsuCountsByIpQuery: () => ({ data: [] }),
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
  await act(async () => {
    render(<ThemeProvider theme={testTheme}><Provider store={store}><MapPage />{withMenu && <Menu />}</Provider></ThemeProvider>)
  })
  expect(store.getState().rsu.value.rsuData).toHaveLength(count)
  return store
}

const markerColor = () => JSON.parse(screen.getByTestId('rsu-source').getAttribute('data-source')!)
  .features[0].properties.display_color

const mockReducedMotion = (matches: boolean) => {
  vi.stubGlobal('matchMedia', vi.fn((media: string) => ({
    media,
    matches: matches && media.includes('prefers-reduced-motion'),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })))
}

const renderRealConfiguration = async () => {
  const configuration = await vi.importActual<typeof ConfigureRsuModule>('../features/menu/ConfigureRSU')
  vi.spyOn(ConfigureRsuModule, 'default').mockImplementation(configuration.default)
  vi.spyOn(RsuMessageForwardingApi, 'cached').mockResolvedValue(null)
}

describe('main map device health', () => {
  beforeEach(() => {
    mockReducedMotion(true)
    cameraForBounds.mockClear()
    jumpTo.mockClear()
    EnvironmentVars.ENABLE_RSU_FEATURES = true
    vi.spyOn(RsuApi, 'getRsuInfo').mockResolvedValue({ rsuList: [rsu] })
    vi.spyOn(RsuApi, 'getWzdxData').mockResolvedValue({ features: [] } as any)
    vi.mocked(useGetRsuCountsQuery).mockReturnValue({ currentData: [] } as any)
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

  it('hides map controls and stops placement while preserving configuration', async () => {
    const store = await renderMap()
    const viewer = screen.getByLabelText('RSU Viewer')
    fireEvent.click(screen.getByLabelText('SCMS Status'))
    fireEvent.click(screen.getByLabelText('Add Points'))
    const coordinates = [[-105, 39], [-104, 39], [-104, 40], [-105, 39]]
    act(() => {
      store.dispatch(updateConfigPoints(coordinates))
      store.dispatch(selectRsu(rsu))
    })
    fireEvent.click(viewer)
    expect(screen.queryByLabelText('RSU Health')).not.toBeInTheDocument()
    expect(screen.queryByTestId('rsu-source')).not.toBeInTheDocument()
    expect(useGetRsuOnlineStatusesQuery).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({ skip: true }))
    expect(useGetScmsStatusQuery).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({ skip: true }))
    expect(screen.queryByText('RSU Configuration')).not.toBeInTheDocument()
    expect(screen.queryByTestId('rsu-popup')).not.toBeInTheDocument()
    expect(store.getState().config.value.configCoordinates).toEqual(coordinates)
    fireEvent.click(viewer)
    expect(screen.getByLabelText('Add Points')).not.toBeChecked()
    expect(useGetRsuOnlineStatusesQuery).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({ skip: false }))
    expect(useGetScmsStatusQuery).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({ skip: false }))
    expect(screen.getByLabelText('SCMS Status')).toBeChecked()
    expect(screen.getByLabelText('Clear configuration points')).toBeEnabled()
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
      // Verify the rows passed to the table without rendering it for each filter change.
      const table = vi.spyOn(AdminTableModule, 'default').mockReturnValue(null)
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
      expect(table.mock.lastCall?.[0].data?.map((row) => row.rsu)).toEqual([ip])
      fireEvent.change(filters.getByRole('textbox', { name: 'Search RSUs' }), { target: { value: otherIp } })
      expect(mapIps()).toEqual([])
      expect(table.mock.lastCall?.[0].data).toEqual([])
      fireEvent.click(filters.getByRole('button', { name: 'Clear filters' }))
      expect(mapIps()).toEqual([ip, otherIp])
      expect(table.mock.lastCall?.[0].data?.map((row) => row.rsu)).toEqual([ip, otherIp])
    })

    it('restores RSU Status and its filters when a map selection closes', async () => {
      vi.spyOn(AdminTableModule, 'default').mockReturnValue(null)
      const store = await renderMap(true, 2)
      const statusButton = screen.getByRole('button', { name: 'RSU Status' })
      await act(async () => {
        store.dispatch(setFleetFilters({ search: otherIp }))
        fireEvent.click(statusButton)
      })
      expect(statusButton).toHaveAttribute('aria-expanded', 'true')
      expect(screen.getByLabelText('Search RSUs')).toHaveValue(otherIp)

      act(() => { store.dispatch(selectRsu(rsu)) })
      expect(screen.getByTestId('rsu-popup')).toBeInTheDocument()
      expect(screen.queryByLabelText('Search RSUs')).not.toBeInTheDocument()
      expect(statusButton).toHaveAttribute('aria-expanded', 'false')

      act(() => { store.dispatch(selectRsu(null)) })
      expect(screen.queryByTestId('rsu-popup')).not.toBeInTheDocument()
      expect(statusButton).toHaveAttribute('aria-expanded', 'true')
      expect(screen.getByLabelText('Search RSUs')).toHaveValue(otherIp)
      expect(mapIps()).toEqual([otherIp])
    })

    it('limits bulk configuration to polygon matches visible through fleet filters', async () => {
      const notify = vi.spyOn(toast, 'error').mockImplementation(() => '')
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
      await act(async () => { fireEvent.click(configure) })
      expect(notify).toHaveBeenCalledWith('No RSUs in the selected area match the current filters.', { id: 'rsu-geometry-empty' })
      await act(async () => { fireEvent.click(configure) })
      expect(store.getState().config.value.configList).toEqual([otherIp])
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
      await act(async () => { fireEvent.click(configure) })
      expect(store.getState().config.value.configList).toEqual([otherIp])

      await act(async () => { resolveOlder({ status: 200, body: [ip] } as GeoResponse) })
      expect(store.getState().config.value.configList).toEqual([otherIp])
    })
  })

  it('opens Message Counts immediately from a selected RSU and switches to RSU Status', async () => {
    vi.spyOn(AdminTableModule, 'default').mockReturnValue(null)
    const store = await renderMap(true)
    act(() => { store.dispatch(selectRsu(rsu)) })
    expect(screen.getByTestId('rsu-popup')).toBeInTheDocument()

    const counts = screen.getByText('Message Counts', { selector: 'button' })
    fireEvent.click(counts)
    expect(screen.queryByTestId('rsu-popup')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Select start date')).toBeVisible()
    expect(counts).toHaveAttribute('aria-expanded', 'true')

    fireEvent.click(screen.getByText('RSU Status', { selector: 'button' }))
    expect(screen.queryByLabelText('Select start date')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Search RSUs')).toBeVisible()
  })

  it('restores RSU Status after device selection without queuing Message Counts', async () => {
    vi.spyOn(AdminTableModule, 'default').mockReturnValue(null)
    const store = await renderMap(true)
    act(() => { store.dispatch(setFleetFilters({ search: ip })) })
    fireEvent.click(screen.getByText('RSU Status', { selector: 'button' }))

    act(() => { store.dispatch(selectRsu(rsu)) })
    expect(screen.queryByLabelText('Search RSUs')).not.toBeInTheDocument()
    fireEvent.click(screen.getByLabelText('Heatmap', { exact: true }))
    act(() => { store.dispatch(selectRsu(null)) })

    expect(screen.getByLabelText('Search RSUs')).toHaveValue(ip)
    expect(screen.queryByLabelText('Select start date')).not.toBeInTheDocument()
  })

  it('clears table and heatmap data from the previous message query while loading', async () => {
    const count = { rsu_ip: ip, road: 'I-25', ode_input_count: 100, ode_output_count: 95 }
    vi.mocked(useGetRsuCountsQuery).mockImplementation((args) => (
      typeof args !== 'symbol' && args.message === 'BSM' ? { currentData: [count] } : { data: [count], isFetching: true }
    ) as any)
    const store = await renderMap(true)
    fireEvent.click(screen.getByLabelText('Heatmap', { exact: true }))
    expect(screen.getByText('RSU Configuration').compareDocumentPosition(screen.getByLabelText('Heatmap Data')))
      .toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    const heatmapCounts = () => JSON.parse(screen.getByTestId('heatmap-layer').getAttribute('data-source')!).features
    expect(heatmapCounts()).toHaveLength(1)
    expect(within(screen.getByRole('table', { name: 'Fleet message counts' })).getByText('95')).toBeVisible()

    act(() => { store.dispatch(setCountsMsgType('SPAT')) })
    expect(screen.getByText('SPAT ingest counts')).toBeVisible()
    expect(heatmapCounts()).toHaveLength(0)
    const table = within(screen.getByRole('table', { name: 'Fleet message counts' }))
    expect(table.queryByText('95')).not.toBeInTheDocument()
    expect(table.getByText('Loading message counts')).toBeVisible()
  })

  it.each([
    [{ currentData: [{ rsu_ip: ip, ode_input_count: 0, ode_output_count: 2 }] }, 'No ingested messages in this range'],
    [{ currentData: [{ rsu_ip: '10.0.0.99', ode_input_count: 100 }] }, 'No RSU locations match the ingest counts'],
    [{ isError: true }, 'Unable to load counts'],
  ])('shows Heatmap Data independently of RSU Viewer (%s)', async (query, notice) => {
    vi.mocked(useGetRsuCountsQuery).mockReturnValue(query as any)
    await renderMap()
    fireEvent.click(screen.getByLabelText('RSU Viewer'))
    const cluster = screen.getByLabelText('Heatmap Cluster', { exact: true })
    fireEvent.click(cluster)

    const heatmapData = within(screen.getByLabelText('Heatmap Data'))
    expect(heatmapData.getByText('BSM ingest counts')).toBeVisible()
    expect(heatmapData.getByText(notice)).toBeVisible()
    expect(screen.queryByLabelText('RSU Health')).not.toBeInTheDocument()
    expect(JSON.parse(screen.getByTestId('heatmap-cluster').getAttribute('data-source')!).features).toHaveLength(0)

    fireEvent.click(cluster)
    expect(screen.queryByLabelText('Heatmap Data')).not.toBeInTheDocument()
  })

  it('distinguishes loading and failed RSU locations and plots counts after recovery', async () => {
    vi.mocked(useGetRsuCountsQuery).mockReturnValue({
      currentData: [{ rsu_ip: ip, ode_input_count: 100 }],
    } as any)
    const store = await renderMap()
    fireEvent.click(screen.getByLabelText('Heatmap', { exact: true }))
    const summary = within(screen.getByLabelText('Heatmap Data'))

    act(() => { store.dispatch(getRsuData.pending('refresh', undefined)) })
    expect(summary.getByText('Loading RSU locations')).toBeVisible()

    act(() => { store.dispatch(getRsuData.rejected(new Error('offline'), 'refresh', undefined)) })
    expect(summary.getByText('Unable to load RSU locations')).toBeVisible()

    await act(async () => { await store.dispatch(getRsuData()) })
    expect(summary.queryByRole('status')).not.toBeInTheDocument()
    expect(JSON.parse(screen.getByTestId('heatmap-layer').getAttribute('data-source')!).features).toHaveLength(1)
  })

  it('restores Message Counts after inspecting a device and lets it close while the heatmap stays visible', async () => {
    const store = await renderMap(true)
    const heatmap = screen.getByLabelText('Heatmap', { exact: true })
    fireEvent.click(heatmap)
    expect(screen.getByLabelText('Select start date')).toBeVisible()

    act(() => { store.dispatch(selectRsu(rsu)) })
    expect(screen.queryByLabelText('Select start date')).not.toBeInTheDocument()
    act(() => { store.dispatch(selectRsu(null)) })
    expect(screen.getByLabelText('Select start date')).toBeVisible()

    fireEvent.click(screen.getByText('Message Counts', { selector: 'button' }))
    expect(heatmap).toBeChecked()
    expect(screen.getByText('BSM ingest counts')).toBeVisible()
    expect(screen.queryByLabelText('Select start date')).not.toBeInTheDocument()
  })

  it('restores the fleet panel after bulk configuration without letting the heatmap replace it', async () => {
    vi.spyOn(AdminTableModule, 'default').mockReturnValue(null)
    const store = await renderMap(true)
    fireEvent.click(screen.getByText('RSU Status', { selector: 'button' }))
    act(() => {
      store.dispatch(geoRsuQuery.pending('polygon-selection', {}))
      store.dispatch(geoRsuQuery.fulfilled({ status: 200, body: [ip], message: '' }, 'polygon-selection', {}))
    })

    const status = screen.getByText('RSU Status', { selector: 'button' })
    const counts = screen.getByText('Message Counts', { selector: 'button' })
    expect(status).toBeDisabled()
    expect(counts).toBeDisabled()
    expect(screen.queryByLabelText('Search RSUs')).not.toBeInTheDocument()
    fireEvent.click(screen.getByLabelText('Heatmap', { exact: true }))
    act(() => { store.dispatch(clearConfig()) })

    expect(status).toBeEnabled()
    expect(counts).toBeEnabled()
    expect(screen.getByLabelText('Search RSUs')).toBeVisible()
    expect(screen.queryByLabelText('Select start date')).not.toBeInTheDocument()
  })

  it('leaves the fleet panel closed when Heatmap is enabled during bulk configuration started from the map', async () => {
    const store = await renderMap(true)
    act(() => {
      store.dispatch(geoRsuQuery.pending('polygon-selection', {}))
      store.dispatch(geoRsuQuery.fulfilled({ status: 200, body: [ip], message: '' }, 'polygon-selection', {}))
    })
    fireEvent.click(screen.getByLabelText('Heatmap', { exact: true }))
    act(() => { store.dispatch(clearConfig()) })

    expect(selectFleetPanel(store.getState())).toBeNull()
    expect(screen.queryByLabelText('Select start date')).not.toBeInTheDocument()
  })

  it('makes a closing fleet panel inert until its exit animation completes', async () => {
    vi.spyOn(AdminTableModule, 'default').mockReturnValue(null)
    mockReducedMotion(false)
    await renderMap(true)
    const status = screen.getByText('RSU Status', { selector: 'button' })

    vi.useFakeTimers()
    try {
      fireEvent.click(status)
      act(() => { vi.advanceTimersByTime(150) })
      const panel = document.getElementById('rsu-status-panel')!
      expect(panel).not.toHaveAttribute('inert')

      fireEvent.click(status)
      expect(panel).toHaveAttribute('inert')
      expect(panel).toHaveAttribute('aria-hidden', 'true')
      act(() => { vi.advanceTimersByTime(150) })
      expect(panel).not.toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it.each([
    ['V2X Message Viewer', 'Add Point'],
    ['HAAS Alert Viewer', 'HAAS Alert Query Options'],
  ])('animates the %s controls when toggling the layer', async (layer, content) => {
    mockReducedMotion(false)
    await renderMap()
    const toggle = screen.getByLabelText(layer)

    vi.useFakeTimers()
    try {
      fireEvent.click(toggle)
      const panel = screen.getByText(content, { exact: true }).closest('.map-control-container')!
      expect(panel.parentElement).toHaveClass('map-query-panels')
      expect(panel).not.toHaveAttribute('inert')
      act(() => { vi.advanceTimersByTime(150) })

      fireEvent.click(toggle)
      expect(panel).toHaveAttribute('inert')
      expect(panel).toHaveAttribute('aria-hidden', 'true')
      expect(screen.queryByTestId('haas-alert-source')).not.toBeInTheDocument()
      act(() => { vi.advanceTimersByTime(150) })
      expect(panel).not.toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it.each(['single', 'bulk'] as const)('keeps %s configuration visible and inert during exit', async (selection) => {
    mockReducedMotion(false)
    await renderRealConfiguration()
    const store = await renderMap(true)

    vi.useFakeTimers()
    try {
      act(() => {
        if (selection === 'single') {
          store.dispatch(selectRsu(rsu))
        } else {
          store.dispatch(geoRsuQuery.pending('polygon-selection', {}))
          store.dispatch(geoRsuQuery.fulfilled({ status: 200, body: [ip], message: '' }, 'polygon-selection', {}))
        }
        vi.advanceTimersByTime(150)
      })

      const close = selection === 'single'
        ? screen.getByTestId('CloseIcon').closest('button')!
        : screen.getByLabelText('Clear selected RSUs')
      const panel = close.closest('.map-control-container')!
      fireEvent.click(close)

      expect(panel).toHaveAttribute('inert')
      expect(panel).toContainElement(close)
      act(() => { vi.advanceTimersByTime(150) })
      expect(panel).not.toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('reveals the hidden RSU layer from the fleet status panel', async () => {
    vi.spyOn(AdminTableModule, 'default').mockReturnValue(null)
    await renderMap(true)
    const viewer = screen.getByLabelText('RSU Viewer')
    fireEvent.click(viewer)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'RSU Status' })) })
    expect(screen.queryByTestId('rsu-source')).not.toBeInTheDocument()

    const panel = within(document.getElementById(RSU_STATUS_PANEL_ID)!)
    expect(panel.getByLabelText('Search RSUs')).toBeVisible()
    expect(viewer).not.toBeChecked()
    fireEvent.click(panel.getByText('Show on map', { selector: 'button' }))
    expect(viewer).toBeChecked()
    expect(screen.getByTestId('rsu-source')).toBeInTheDocument()
  })

  it('fits only the filtered RSU results', async () => {
    vi.spyOn(AdminTableModule, 'default').mockReturnValue(null)
    const other: RsuInfo = {
      ...rsu,
      id: 2,
      geometry: { type: 'Point', coordinates: [-104.3, 40.1] },
      properties: { ...rsu.properties, ipv4_address: '10.0.0.2', milepost: 2 },
    }
    vi.mocked(RsuApi.getRsuInfo).mockResolvedValue({ rsuList: [rsu, other] })
    await renderMap(true, 2)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'RSU Status' })) })

    const panel = within(document.getElementById(RSU_STATUS_PANEL_ID)!)
    const fit = panel.getByRole('button', { name: 'Fit to results' })
    fireEvent.click(fit)
    expect(cameraForBounds.mock.calls[0][0].toArray()).toEqual([rsu.geometry.coordinates, other.geometry.coordinates])
    cameraForBounds.mockClear()

    const search = panel.getByLabelText('Search RSUs')
    fireEvent.change(search, { target: { value: 'no match' } })
    expect(fit).toBeDisabled()
    fireEvent.change(search, { target: { value: ip } })
    expect(cameraForBounds).not.toHaveBeenCalled()

    fireEvent.click(fit)
    expect(cameraForBounds.mock.calls[0][0].toArray()).toEqual([rsu.geometry.coordinates, rsu.geometry.coordinates])
    expect(jumpTo).toHaveBeenLastCalledWith({ center: [-104.9, 39.7], zoom: 15, bearing: 35 })
  })

  it.each([
    { width: 375, top: 100, fits: true },
    { width: 320, top: 125, fits: false },
  ])('respects the overlay space on a compact map ($width px wide)', async ({ width, top, fits }) => {
    await renderMap(true)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'RSU Status' })) })

    const canvas = screen.getByTestId('map-canvas')
    const panel = document.getElementById(RSU_STATUS_PANEL_ID)!
    const layers = document.getElementById(MAP_LAYERS_PANEL_ID)!
    const notify = vi.spyOn(toast, 'error')
    const rectangles = [
      vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, top, width, 800 - top)),
      vi.spyOn(panel, 'getBoundingClientRect').mockReturnValue(new DOMRect(25, 420, width - 50, 364)),
      vi.spyOn(layers, 'getBoundingClientRect').mockReturnValue(new DOMRect(25, 144, 280, 440)),
    ]

    try {
      fireEvent.click(screen.getByLabelText('Locate I-25 Mile 1 on map'))
      if (fits) {
        expect(cameraForBounds).toHaveBeenLastCalledWith(expect.anything(), {
          padding: { top: 32, left: 321, right: 32, bottom: 396 },
          maxZoom: 15,
          bearing: 35,
        })
      } else {
        expect(cameraForBounds).not.toHaveBeenCalled()
        expect(notify).toHaveBeenCalledWith(expect.stringContaining('Cannot locate the RSU: not enough visible map space'))
      }
      const data = JSON.parse(screen.getByTestId('rsu-source').getAttribute('data-source')!)
      expect(data.features[0].properties.located).toBe(fits ? true : undefined)
      expect(screen.queryByTestId('rsu-popup')).not.toBeInTheDocument()
      expect(screen.getByRole('textbox', { name: 'Search RSUs' })).toBeVisible()
    } finally {
      notify.mockRestore()
      rectangles.forEach((rectangle) => rectangle.mockRestore())
    }
  })

  it('clears the located highlight when the device is filtered out or the panel closes', async () => {
    const store = await renderMap(true)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'RSU Status' })) })

    const locate = () => fireEvent.click(screen.getByLabelText('Locate I-25 Mile 1 on map'))
    const locatedId = () => store.getState().map.value.locatedRsuId
    locate()
    expect(locatedId()).toBe(rsu.id)
    act(() => { store.dispatch(setFleetFilters({ search: 'no match' })) })
    expect(locatedId()).toBeUndefined()

    act(() => { store.dispatch(setFleetFilters({ search: '' })) })
    expect(locatedId()).toBeUndefined()
    locate()
    expect(locatedId()).toBe(rsu.id)
    await act(async () => { fireEvent.click(screen.getByLabelText('Close RSU Status')) })
    expect(screen.queryByLabelText('Close RSU Status')).not.toBeInTheDocument()
    expect(locatedId()).toBeUndefined()
  })

  it('keeps the camera in place when results cannot fit the visible map', async () => {
    const store = await renderMap()
    const notify = vi.spyOn(toast, 'error')
    cameraForBounds.mockReturnValueOnce(undefined)
    jumpTo.mockClear()

    try {
      act(() => { store.dispatch(navigateToRsus({ coordinates: [[-104.9, 39.7]] })) })
      expect(cameraForBounds).toHaveBeenCalledTimes(1)
      expect(jumpTo).not.toHaveBeenCalled()
      expect(notify).toHaveBeenCalledWith(expect.stringContaining('Cannot fit the RSU results: not enough visible map space'))
      expect(store.getState().map.value.rsuNavigation).toBeNull()
    } finally {
      notify.mockRestore()
    }
  })

  it('preserves polygon-selection and clear actions in the configuration controls', async () => {
    const store = await renderMap()
    const configuration = within(screen.getByLabelText('RSU Configuration'))
    expect(configuration.getByRole('heading', { name: 'RSU Configuration' })).toBeVisible()
    const addPoints = configuration.getByLabelText('Add Points')
    const clear = configuration.getByLabelText('Clear configuration points')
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

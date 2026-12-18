import React, { useEffect, useState, useMemo } from 'react'
import cdotDark from '../styles/mapbox-styles/cdot-dark.json'
import mainLight from '../styles/mapbox-styles/main-light.json'
import mainDark from '../styles/mapbox-styles/main-dark.json'
import intersectionStyle from '../styles/intersectionMapStyle.json'

const mapStyles: { [key: string]: any } = {
  'mapbox-styles/cdot-dark.json': cdotDark,
  'mapbox-styles/main-light.json': mainLight,
  'mapbox-styles/main-dark.json': mainDark,
  'intersectionMapStyle.json': intersectionStyle,
}
import { CircleLayer, FillLayer, LineLayer, LngLatBounds } from 'mapbox-gl' // This is a dependency of react-map-gl even if you didn't explicitly install it
import Map, { Popup, Source, Layer, MapRef } from 'react-map-gl'
import { Container } from 'reactstrap'
import EnvironmentVars from '../EnvironmentVars'
import dayjs from 'dayjs'
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider'
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs'
import { DateTimePicker } from '@mui/x-date-pickers/DateTimePicker'
import Slider from '@mui/material/Slider'
import {
  selectRsuData,
  selectLoading as selectRsuLoading,
  selectRsuInventoryFailed,
  selectSelectedRsu,
  selectRsuIpv4,
  selectAddGeoMsgPoint,
  selectGeoMsgStart,
  selectGeoMsgEnd,
  selectGeoMsgData,
  selectGeoMsgCoordinates,
  selectGeoMsgFilter,
  selectGeoMsgFilterStep,
  selectGeoMsgFilterOffset,

  // actions
  selectRsu,
  getRsuData,
  toggleGeoMsgPointSelect,
  clearGeoMsg,
  updateGeoMsgPoints,
  updateGeoMsgDate,
  setGeoMsgDataResult,
  setGeoMsgFilter,
  setGeoMsgFilterStep,
  setGeoMsgFilterOffset,
  changeGeoMsgType,
  selectGeoMsgType,
} from '../generalSlices/rsuSlice'
import { useGetWzdxFeedQuery } from '../features/api/wzdxFeedApi'
import { selectIsAdminOrAbove, selectIsSuperUser, selectOrganizationName } from '../generalSlices/userSlice'
import {
  selectConfigCoordinates,
  toggleConfigPointSelect,
  selectAddConfigPoint,
  updateConfigPoints,
  geoRsuQuery,
  clearConfig,
  selectConfigList,
  clearFirmware,
} from '../generalSlices/configSlice'
import ClearIcon from '@mui/icons-material/Clear'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import {
  Button,
  FormGroup,
  IconButton,
  Switch,
  Tooltip,
  Accordion,
  AccordionSummary,
  AccordionDetails,
  Typography,
  FormControlLabel,
  Checkbox,
  useTheme,
  Paper,
  Select,
  MenuItem,
  alpha,
  FormControl,
  RadioGroup,
  Radio,
  InputLabel,
  Box,
  Divider,
  Grid2,
} from '@mui/material'
import './css/MsgMap.css'
import './css/Map.css'
import { WZDxFeature } from '../models/wzdx/WzdxWorkZoneFeed42'
import {
  selectIntersections,
  selectSelectedIntersection,
  setSelectedIntersectionId,
} from '../generalSlices/intersectionSlice'
import { useDispatch, useSelector } from 'react-redux'
import { AnyAction, ThunkDispatch } from '@reduxjs/toolkit'
import { RootState } from '../store'
import { headerTabHeight } from '../styles/index'
import {
  finishRsuNavigation,
  getClusterColorStops,
  getClusterLabelSizeStops,
  getClusterRadiusStops,
  getHeatmapCountsStops,
  RSU_LAYER_ID,
  clearLocatedRsu,
  selectActiveLayers,
  selectLocatedRsuId,
  selectRsuNavigation,
  selectViewState,
  setMapViewState,
  toggleLayerActive,
} from './mapSlice'
import { MAP_LAYERS_PANEL_ID, RSU_STATUS_COMPACT_WIDTH, RSU_STATUS_PANEL_ID } from './map-layout'
import {
  selectVisibleFleetPanel,
  selectFleetPanel,
  selectFleetFilters,
  setFleetPanel,
  type FleetPanel,
} from '../features/menu/menuSlice'
import { MapLayer } from '../models/MapLayer'
import { toast } from 'react-hot-toast'
import RoomOutlined from '@mui/icons-material/RoomOutlined'
import { selectHaasLocationData } from '../generalSlices/haasAlertSlice'
import { HaasLocationProperties } from '../models/haas/HaasWebsocketLocation'
import { HaasAlertQueryOptions, HaasAlertVisualization } from '../components/HaasAlertVisualization'
import { MapPanelTransition } from '../features/menu/MapPanelTransition'
import { Feature, Point } from 'geojson'
import { PrimaryButton } from '../styles/components/PrimaryButton'
import { ConditionalRenderRsu, ConditionalRenderRsuStatusMonitor, evaluateFeatureFlags } from '../feature-flags'
import { DateTime } from 'luxon'
import RsuStatusDialog from '../features/adminRsuTab/RsuStatusDialog'
import { selectToken } from '../generalSlices/userSlice'

import { MessageType } from '../models/MessageTypes'
import { useFleetMessageCounts } from '../features/menu/useFleetMessageCounts'
import { HeatmapCountsSummary } from '../features/menu/HeatmapCountsSummary'
import { RSU_POINT_LAYER_ID, RsuMapLayer } from '../components/map-layers/RsuMapLayer'
import {
  INTERSECTION_ICON_ID,
  INTERSECTION_POINT_LAYER_ID,
  IntersectionMapLayer,
} from '../components/map-layers/IntersectionMapLayer'
import {
  WZDX_ICON_ID,
  WZDX_LINE_LAYER_ID,
  WZDX_POINT_LAYER_ID,
  WzdxMapLayer,
} from '../components/map-layers/WzdxMapLayer'
import { attentionGroups, hasActiveFleetFilters, useFleetDevices } from '../features/rsu-health/fleet-filters'
import { mapOverlayHeadingSx } from '../styles/map-overlay-heading'
import { useRsuHealth } from '../features/rsu-health/useRsuHealth'
import { RsuHealthControls } from '../features/rsu-health/RsuHealthControls'
import { useGetGeoMsgDataMutation } from '../features/api/geoMsgApiSlice'

import {
  getOnlineStatus,
  getScmsStatus,
  getStatusLabel,
  getStatusColor,
  getStatusTextColor,
  getStatusMarkerColor,
  getScmsExpirationDisplay,
  getLastOnlineDisplay,
} from '../utils/rsu-status'

const MILLISECONDS_PER_MINUTE = 60000
const EMPTY_WZDX_FEATURES: WZDxFeature[] = []
const EMPTY_WZDX_DATA = { type: 'FeatureCollection' as const, features: EMPTY_WZDX_FEATURES }
const HEATMAP_LAYER_ID = 'heatmap-layer'
const HEATMAP_CLUSTER_LAYER_ID = 'heatmap-cluster'

const MAP_CLICK_LAYER_IDS = ['geoMsgPointLayer', RSU_POINT_LAYER_ID, INTERSECTION_POINT_LAYER_ID, WZDX_POINT_LAYER_ID]

const serializeTimestampAsUtc = (value: string): string => {
  const dateTime = DateTime.fromISO(value)
  if (!dateTime.isValid) throw new Error(`Invalid timestamp: ${value}`)
  return dateTime.toUTC().toISO({ suppressMilliseconds: true }) ?? dateTime.toUTC().toISO()!
}

const getGeoMsgApiErrorMessage = (error: unknown): string => {
  if (typeof error === 'string') return error
  if (error instanceof Error) return error.message
  if (error && typeof error === 'object') {
    const apiError = error as { data?: { detail?: unknown; title?: unknown }; error?: unknown; status?: unknown }
    if (typeof apiError.data?.detail === 'string') return apiError.data.detail
    if (typeof apiError.data?.title === 'string') return apiError.data.title
    if (typeof apiError.error === 'string') return apiError.error
    if (typeof apiError.status === 'number' || typeof apiError.status === 'string') {
      return String(apiError.status)
    }
  }
  return 'Unknown error'
}

const breakLine = (value: string) => {
  const lines = []
  let remainingData = ''
  const maxLineLength = 40
  for (let i = 0; i < value.length; i += maxLineLength) {
    let data = remainingData + value.substring(i, i + maxLineLength)
    const index = data.lastIndexOf(' ')
    if (data[0] === ' ') {
      data = data.substring(1, data.length)
      remainingData = data.substring(index, data.length)
    } else if (data?.[i + maxLineLength + 1] === ' ') {
      remainingData = data.substring(index + 1, data.length)
    } else if (data[index] === ' ') {
      remainingData = data.substring(index + 1, data.length)
    }
    lines.push(data.substring(0, index))
  }
  return lines.join('\n')
}

const WzdxPopupTable = ({ feature }: { feature: WZDxFeature }) => {
  const data = [
    ['road_name', feature.properties.core_details.road_names[0]],
    ['direction', feature.properties.core_details.direction],
    ['vehicle_impact', feature.properties.vehicle_impact],
    ['workers_present', feature.properties.worker_presence?.are_workers_present?.toString()],
    ['description', breakLine(feature.properties.core_details.description)],
    ['start_date', feature.properties.start_date],
    ['end_date', feature.properties.end_date],
  ]

  return (
    <div className="container">
      <table id="simple-board">
        <tbody>
          {data.map((row, rowIndex) => (
            <tr key={row[0]} id={`row${rowIndex}`}>
              {row.map((cell, cellIndex) => {
                const cellId = `cell${rowIndex}-${cellIndex}`
                return rowIndex === 0 ? (
                  <th key={cellId} id={cellId} style={{ minWidth: '120px' }}>
                    {cell}
                  </th>
                ) : (
                  <td key={cellId} id={cellId} style={{ minWidth: '120px' }}>
                    <pre>{cell}</pre>
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const calculateTimeWindow = (baseDate: string | Date, offset: number, step: number) => {
  const start = new Date(new Date(baseDate).getTime() + MILLISECONDS_PER_MINUTE * offset * step)
  const end = new Date(start.getTime() + MILLISECONDS_PER_MINUTE * step)
  return { start, end }
}

const fleetPanelActions = [
  { panel: 'rsuStatus', label: 'RSU Status' },
  { panel: 'messageCounts', label: 'Message Counts' },
] as const

type LegendProps = {
  layers: MapLayer[]
  activeLayers: string[]
  onToggleLayer: (id: string) => void
  rsuLayerSummary?: React.ReactNode
}

const Legend = React.memo(({ layers, activeLayers, onToggleLayer, rsuLayerSummary }: LegendProps) => (
  <FormGroup>
    {layers
      .filter((layer) => evaluateFeatureFlags(layer.tag))
      .map((layer) => (
        <div key={layer.id}>
          <div style={{ fontSize: 'small', display: 'flex', alignItems: 'center' }}>
            <FormControlLabel
              label={<Typography>{layer.label}</Typography>}
              control={<Checkbox checked={activeLayers.includes(layer.id)} onChange={() => onToggleLayer(layer.id)} />}
            />
          </div>
          {layer.id === RSU_LAYER_ID && rsuLayerSummary}
        </div>
      ))}
  </FormGroup>
))

Legend.displayName = 'Legend'

function MapPage() {
  const dispatch: ThunkDispatch<RootState, void, AnyAction> = useDispatch()
  const [getGeoMsgData, { isLoading: isGeoMsgLoading }] = useGetGeoMsgDataMutation()

  const theme = useTheme()

  const mapRef = React.useRef<MapRef>(null)
  const intersectionIconLoadingRef = React.useRef(false)
  const wzdxIconLoadingRef = React.useRef(false)
  const organization = useSelector(selectOrganizationName)
  const isSuperUser = useSelector(selectIsSuperUser)
  const rsuData = useSelector(selectRsuData)
  const rsuLoading = useSelector(selectRsuLoading)
  const rsuInventoryFailed = useSelector(selectRsuInventoryFailed)
  const selectedRsu = useSelector(selectSelectedRsu)
  const rsuIpv4 = useSelector(selectRsuIpv4)
  const activeLayers = useSelector(selectActiveLayers)
  const rsuLayerVisible = activeLayers.includes(RSU_LAYER_ID)
  const health = useRsuHealth(organization, rsuIpv4 ?? '', rsuLayerVisible)
  const { onlineStatusQuery, scmsStatusQuery, lastOnlineQuery } = health
  const addConfigPoint = useSelector(selectAddConfigPoint)
  const configCoordinates = useSelector(selectConfigCoordinates)
  const geoMsgType = useSelector(selectGeoMsgType)

  const heatmapVisible = activeLayers.includes(HEATMAP_LAYER_ID) || activeLayers.includes(HEATMAP_CLUSTER_LAYER_ID)
  const heatmapCounts = useFleetMessageCounts(heatmapVisible)
  const { counts: rsuCounts, message: countsMsgType } = heatmapCounts

  const geoMsgData = useSelector(selectGeoMsgData)
  const geoMsgCoordinates = useSelector(selectGeoMsgCoordinates)
  const addGeoMsgPoint = useSelector(selectAddGeoMsgPoint)
  const startGeoMsgDate = useSelector(selectGeoMsgStart)
  const endGeoMsgDate = useSelector(selectGeoMsgEnd)

  const filter = useSelector(selectGeoMsgFilter)
  const filterStep = useSelector(selectGeoMsgFilterStep)
  const filterOffset = useSelector(selectGeoMsgFilterOffset)

  const haasLocationData = useSelector(selectHaasLocationData)
  const [selectedHaasIncident, setSelectedHaasIncident] = useState<Feature<Point, HaasLocationProperties> | null>(null)

  const intersectionsList = useSelector(selectIntersections)
  const selectedIntersection = useSelector(selectSelectedIntersection)

  // Mapbox local state variables
  const viewState = useSelector(selectViewState)
  const [lastClickTime, setLastClickTime] = useState<number>(0)
  const rsuNavigation = useSelector(selectRsuNavigation)
  const locatedRsuId = useSelector(selectLocatedRsuId)

  // WZDx feed is only fetched when ENABLE_WZDX_FEATURE is true/enabled
  const { data: wzdxData } = useGetWzdxFeedQuery(undefined, {
    skip: !EnvironmentVars.ENABLE_WZDX_FEATURES
  })
  const wzdxFeatures = wzdxData?.features ?? EMPTY_WZDX_FEATURES
  const safeWzdxData = wzdxData?.features ? wzdxData : EMPTY_WZDX_DATA

  // RSU layer local state variables
  const [displayType, setDisplayType] = useState('online')

  const syncMapToViewState = React.useCallback(() => {
    const map = mapRef.current
    if (!map) return

    const center = map.getCenter()
    const cameraChanged =
      Math.abs(center.lat - viewState.latitude) > 1e-7 ||
      Math.abs(center.lng - viewState.longitude) > 1e-7 ||
      Math.abs(map.getZoom() - viewState.zoom) > 1e-7

    if (cameraChanged) {
      map.jumpTo({ center: [viewState.longitude, viewState.latitude], zoom: viewState.zoom })
    }
  }, [viewState])

  const ensureIntersectionIcon = React.useCallback(() => {
    const map = mapRef.current
    if (!map || map.hasImage(INTERSECTION_ICON_ID) || intersectionIconLoadingRef.current) return

    intersectionIconLoadingRef.current = true
    map.loadImage('/icons/intersection_icon.png', (error, image) => {
      intersectionIconLoadingRef.current = false
      if (error) {
        console.error('Unable to load intersection map icon:', error)
        return
      }
      if (image && !map.hasImage(INTERSECTION_ICON_ID)) {
        map.addImage(INTERSECTION_ICON_ID, image)
      }
    })
  }, [])

  const ensureWzdxIcon = React.useCallback(() => {
    const map = mapRef.current
    if (!map || map.hasImage(WZDX_ICON_ID) || wzdxIconLoadingRef.current) return

    wzdxIconLoadingRef.current = true
    map.loadImage('/workzone_icon.png', (error, image) => {
      wzdxIconLoadingRef.current = false
      if (error) {
        console.error('Unable to load WZDx map icon:', error)
        return
      }
      if (image && !map.hasImage(WZDX_ICON_ID)) {
        map.addImage(WZDX_ICON_ID, image)
      }
    })
  }, [])

  const ensureMapIcons = React.useCallback(() => {
    ensureIntersectionIcon()
    ensureWzdxIcon()
  }, [ensureIntersectionIcon, ensureWzdxIcon])

  // Camera movement is uncontrolled while the user interacts with the map. Redux updates still drive external
  // camera changes
  useEffect(() => {
    syncMapToViewState()
  }, [syncMapToViewState])

  const frameRsus = React.useCallback(() => {
    const map = mapRef.current
    if (!map || !rsuNavigation) return

    const [first, ...rest] = rsuNavigation.coordinates
    if (!first) return

    const bounds = new LngLatBounds(first, first)
    for (const coordinate of rest) bounds.extend(coordinate)

    const container = map.getContainer().getBoundingClientRect()
    const panel = document.getElementById(RSU_STATUS_PANEL_ID)?.getBoundingClientRect()
    const padding = { top: 32, left: 32, right: 32, bottom: 32 }

    let hasVisibleSpace = true
    if (panel && panel.width && panel.height) {
      const layers = document.getElementById(MAP_LAYERS_PANEL_ID)?.getBoundingClientRect()
      if (window.innerWidth <= RSU_STATUS_COMPACT_WIDTH) {
        padding.bottom = Math.max(32, container.bottom - panel.top + 16)
        if (layers?.width && layers.height) {
          const usableBottom = container.bottom - padding.bottom
          const rightWidth = Math.max(0, container.right - padding.right - layers.right - 16)
          const rightHeight = Math.max(0, usableBottom - container.top - padding.top)
          const belowHeight = Math.max(0, usableBottom - layers.bottom - 16)
          const fullWidth = Math.max(0, container.width - padding.left - padding.right)
          if (rightWidth * rightHeight > 0 && rightWidth * rightHeight >= belowHeight * fullWidth) {
            padding.left = Math.max(padding.left, layers.right - container.left + 16)
          } else if (belowHeight > 0) {
            padding.top = Math.max(padding.top, layers.bottom - container.top + 16)
          } else if (layers.top - container.top > 24) {
            padding.top = 12
            padding.bottom = Math.max(padding.bottom, container.bottom - layers.top + 12)
          } else {
            hasVisibleSpace = false
          }
        }
      } else {
        padding.right = Math.max(32, container.right - panel.left + 16)
        if (layers?.width) padding.left = Math.max(32, layers.right - container.left + 16)
      }
    }

    const camera = hasVisibleSpace
      ? map.cameraForBounds(bounds, { padding, maxZoom: 15, bearing: map.getBearing() })
      : undefined
    if (camera) {
      map.jumpTo(camera)
    } else {
      const action = rsuNavigation.rsuId === undefined ? 'Cannot fit the RSU results' : 'Cannot locate the RSU'
      toast.error(`${action}: not enough visible map space. Try collapsing Map Layers or widening the window.`)
    }

    dispatch(finishRsuNavigation(Boolean(camera)))
  }, [dispatch, rsuNavigation])

  useEffect(() => {
    frameRsus()
  }, [frameRsus])

  // Add these new state variables near the other source states
  const [previewPoint, setPreviewPoint] = useState<GeoJSON.Feature<GeoJSON.Point> | null>(null)

  useEffect(() => {
    if (!addGeoMsgPoint && !addConfigPoint) {
      setPreviewPoint(null)
    }
  }, [addGeoMsgPoint, addConfigPoint])

  const [geoMsgPointSource, setGeoMsgPointSource] = useState<GeoJSON.FeatureCollection<GeoJSON.Geometry>>({
    type: 'FeatureCollection',
    features: [],
  })

  // baseDate is only used to set the startDate from a Date object
  const [baseDate] = useState(new Date(startGeoMsgDate))

  const [msgViewerSliderStartDate, setMsgViewerSliderStartDate] = useState(
    new Date(baseDate.getTime() + MILLISECONDS_PER_MINUTE * filterOffset * filterStep)
  )
  const [msgViewerSliderEndDate, setMsgViewerSliderEndDate] = useState(
    new Date(msgViewerSliderStartDate.getTime() + MILLISECONDS_PER_MINUTE * filterStep)
  )

  // stepOptions is used to set the step options for the message viewer
  const stepOptions = [
    { value: 1, label: '1 minute' },
    { value: 5, label: '5 minutes' },
    { value: 15, label: '15 minutes' },
    { value: 30, label: '30 minutes' },
    { value: 60, label: '60 minutes' },
  ]

  function stepValueToOption(val: number) {
    for (let i = 0; i < stepOptions.length; i++) {
      if (stepOptions[i].value === val) {
        return stepOptions[i]
      }
    }
  }

  // WZDx layer local state variables
  const [selectedWZDxMarker, setSelectedWZDxMarker] = useState<{
    feature: WZDxFeature
    coordinates: [number, number]
  } | null>(null)
  const [pageOpen] = useState(true)
  const isAdminOrAbove = useSelector(selectIsAdminOrAbove)

  const mbStyle = mapStyles[theme.palette.custom.mapStyleFilePath] || mapStyles['mapbox-styles/cdot-dark.json']

  // useEffects for Mapbox
  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        dispatch(selectRsu(null))
        dispatch(clearFirmware())
        setSelectedWZDxMarker(null)
      }
    }
    window.addEventListener('keydown', listener)

    return () => {
      window.removeEventListener('keydown', listener)
    }
  }, [selectedRsu, dispatch])

  // useEffects for RSU layer
  useEffect(() => {
    dispatch(getRsuData())
    dispatch(selectRsu(null))
    dispatch(clearFirmware())
  }, [organization, dispatch])

  // useEffects for BSM layer
  useEffect(() => {
    const { start: localStartDate, end: localEndDate } = calculateTimeWindow(startGeoMsgDate, filterOffset, filterStep)

    setMsgViewerSliderStartDate(localStartDate)
    setMsgViewerSliderEndDate(localEndDate)
  }, [startGeoMsgDate, filterOffset, filterStep])

  const dateChanged = React.useCallback(
    (e: Date, type: 'start' | 'end') => {
      try {
        const date = DateTime.fromISO(e.toISOString())
        date.setZone(DateTime.local().zoneName)
        dispatch(updateGeoMsgDate({ type, date: date.toString() }))
      } catch (err) {
        if (err instanceof Error) {
          console.error('Encountered issue updating date: ', err instanceof Error ? err.message : err)
        }
      }
    },
    [dispatch]
  )

  useEffect(() => {
    if (!startGeoMsgDate) {
      dateChanged(new Date(), 'start')
    }
    if (!endGeoMsgDate) {
      dateChanged(new Date(), 'end')
    }
  }, [dispatch, startGeoMsgDate, endGeoMsgDate, wzdxFeatures.length, dateChanged])

  const createPointFeature = (point: number[]): GeoJSON.Feature<GeoJSON.Geometry> => {
    return {
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [...point],
      },
      properties: {},
    }
  }

  const isDateInRange = (date: Date, startDate: Date, endDate: Date): boolean => {
    return date >= startDate && date <= endDate
  }

  // Effect for handling polygon updates msg-viewer-layer

  const geoMsgPolygonPointSource = useMemo(() => {
    if (!activeLayers.includes('msg-viewer-layer')) return null

    return {
      type: 'FeatureCollection',
      features: geoMsgCoordinates.map((point) => createPointFeature(point)),
    } as GeoJSON.FeatureCollection<GeoJSON.Geometry>
  }, [geoMsgCoordinates, activeLayers])

  const geoMsgPolygonSource = useMemo(() => {
    if (!activeLayers.includes('msg-viewer-layer')) return null

    // Get coordinates including preview point if it exists
    let polygonCoords = [...geoMsgCoordinates]
    if (previewPoint && addGeoMsgPoint) {
      const previewCoords = previewPoint.geometry.coordinates

      if (polygonCoords.length >= 3 && polygonCoords[0] === polygonCoords[polygonCoords.length - 1]) {
        // For completed polygon: Remove closing point, add preview, then close
        polygonCoords = polygonCoords.slice(0, -1)
        polygonCoords.push(previewCoords)
        polygonCoords.push(polygonCoords[0])
      } else if (polygonCoords.length === 2) {
        // For two points: Draw triangle with preview point
        polygonCoords.push(previewCoords)
        polygonCoords.push(polygonCoords[0])
      } else if (polygonCoords.length === 1) {
        // For one point: Draw line to preview point
        polygonCoords = [[...polygonCoords[0]], [...previewCoords]] // Create a fresh array with both points
      }
    } else if (polygonCoords.length >= 3) {
      // Close the polygon if we have 3+ points and no preview
      polygonCoords.push(polygonCoords[0])
    }

    const polygonSource = {
      type: 'Feature',
      geometry: {
        type: polygonCoords.length === 2 ? 'LineString' : 'Polygon', // Use LineString for 2 points
        coordinates: polygonCoords.length === 2 ? polygonCoords : [polygonCoords],
      },
      properties: {},
    } as GeoJSON.Feature<GeoJSON.Geometry>

    return polygonSource
  }, [geoMsgCoordinates, activeLayers, addGeoMsgPoint, previewPoint])

  const configPolygonPointSource = useMemo(
    () =>
      ({
        type: 'FeatureCollection',
        features: configCoordinates.map(createPointFeature),
      }) as GeoJSON.FeatureCollection<GeoJSON.Geometry>,
    [configCoordinates]
  )

  const configPolygonSource = useMemo(() => {
    // Get coordinates including preview point if it exists
    let polygonCoords = [...configCoordinates]
    if (previewPoint && addConfigPoint) {
      const previewCoords = previewPoint.geometry.coordinates

      if (polygonCoords.length >= 3 && polygonCoords[0] === polygonCoords[polygonCoords.length - 1]) {
        // For completed polygon: Remove closing point, add preview, then close
        polygonCoords = polygonCoords.slice(0, -1)
        polygonCoords.push(previewCoords)
        polygonCoords.push(polygonCoords[0])
      } else if (polygonCoords.length === 2) {
        // For two points: Draw triangle with preview point
        polygonCoords.push(previewCoords)
        polygonCoords.push(polygonCoords[0])
      } else if (polygonCoords.length === 1) {
        // For one point: Draw line to preview point
        polygonCoords = [[...polygonCoords[0]], [...previewCoords]] // Create a fresh array with both points
      }
    } else if (polygonCoords.length >= 3) {
      // Close the polygon if we have 3+ points and no preview
      polygonCoords.push(polygonCoords[0])
    }

    return {
      type: 'Feature',
      properties: {},
      geometry: {
        type: polygonCoords.length === 2 ? 'LineString' : 'Polygon', // Use LineString for 2 points
        coordinates: polygonCoords.length === 2 ? polygonCoords : [polygonCoords],
      },
    } as GeoJSON.Feature<GeoJSON.Geometry>
  }, [configCoordinates, addConfigPoint, previewPoint])

  // Helper function to calculate the maximum offset based on the start and end dates and the step
  const calculateMaxOffset = (start: string | Date, end: string | Date, step: number) => {
    return Math.floor((new Date(end).getTime() - new Date(start).getTime()) / (step * MILLISECONDS_PER_MINUTE))
  }

  const geoMsgFilterMaxOffset = useMemo(() => {
    return calculateMaxOffset(startGeoMsgDate, endGeoMsgDate, filterStep)
  }, [startGeoMsgDate, endGeoMsgDate, filterStep])

  // Helper function to calculate data availability for each time window...
  // in the v2x message viewer slider.
  const calculateDataAvailability = useMemo(() => {
    if (!geoMsgData || geoMsgData.length === 0) return []

    const availability: { offset: number; count: number }[] = []

    // Calculate data for each possible offset
    for (let offset = 0; offset <= geoMsgFilterMaxOffset; offset++) {
      const { start: windowStart, end: windowEnd } = calculateTimeWindow(startGeoMsgDate, offset, filterStep)

      // Count messages in this time window
      const messageCount = geoMsgData.filter((message) => {
        const messageDate = new Date(message.properties.timeStamp)
        return isDateInRange(messageDate, windowStart, windowEnd)
      }).length

      if (messageCount > 0) {
        availability.push({ offset, count: messageCount })
      }
    }

    return availability
  }, [geoMsgData, startGeoMsgDate, filterStep, geoMsgFilterMaxOffset])

  const heatMapData = useMemo(() => {
    const countsByIp: Record<string, number> = Object.fromEntries(
      (rsuCounts ?? []).map((c) => [c.rsu_ip, c.ode_input_count ?? 0])
    )
    return {
      type: 'FeatureCollection' as const,
      features:
        rsuData
          ?.map(
            (rsu) =>
              ({
                type: 'Feature',
                geometry: {
                  type: 'Point',
                  coordinates: [rsu.geometry.coordinates[0], rsu.geometry.coordinates[1]],
                },
                properties: {
                  ipv4_address: rsu.properties.ipv4_address,
                  count: countsByIp[rsu.properties.ipv4_address] ?? 0,
                },
              }) as GeoJSON.Feature<GeoJSON.Geometry>
          )
          ?.filter((feature) => feature.properties.count > 0) ?? [],
    }
  }, [rsuData, rsuCounts])

  const fleetFilters = useSelector(selectFleetFilters)
  const { devices, visibleDevices } = useFleetDevices(rsuData, fleetFilters, onlineStatusQuery, scmsStatusQuery)
  const visibleFleetPanel = useSelector(selectVisibleFleetPanel)
  const fleetPanel = useSelector(selectFleetPanel)
  const selectedConfigRsus = useSelector(selectConfigList)
  const bulkConfigurationActive = Boolean(selectedConfigRsus?.length)
  const activeAttention = attentionGroups.find(({ id }) => id === fleetFilters.attention)
  const hasFleetFilters = hasActiveFleetFilters(fleetFilters)

  useEffect(() => {
    if (locatedRsuId === undefined) return
    if (fleetPanel !== 'rsuStatus' || !visibleDevices.some(({ rsu }) => rsu.id === locatedRsuId)) {
      dispatch(clearLocatedRsu())
    }
  }, [dispatch, fleetPanel, locatedRsuId, visibleDevices])

  const rsuPointData = useMemo<GeoJSON.FeatureCollection<GeoJSON.Point>>(
    () => ({
      type: 'FeatureCollection',
      features: visibleDevices.map(({ rsu, online, scms }) => ({
        type: 'Feature',
        id: rsu.id,
        geometry: rsu.geometry,
        properties: {
          ipv4_address: rsu.properties.ipv4_address,
          ...(locatedRsuId === rsu.id ? { located: true } : {}),
          display_color: getStatusMarkerColor(displayType === 'online' ? online : scms),
        },
      })),
    }),
    [displayType, locatedRsuId, visibleDevices]
  )

  const intersectionPointData = useMemo<GeoJSON.FeatureCollection<GeoJSON.Point>>(
    () => ({
      type: 'FeatureCollection',
      features: intersectionsList
        .filter((intersection) => intersection.latitude !== 0)
        .map((intersection) => ({
          type: 'Feature',
          id: intersection.intersectionID,
          properties: {
            intersectionId: intersection.intersectionID,
            intersectionName: intersection.intersectionID,
          },
          geometry: {
            type: 'Point',
            coordinates: [intersection.longitude, intersection.latitude],
          },
        })),
    }),
    [intersectionsList]
  )

  const addGeoMsgPointToCoordinates = (point: { lat: number; lng: number }) => {
    const pointArray = [point.lng, point.lat]
    if (geoMsgCoordinates.length > 1) {
      if (geoMsgCoordinates[0] === geoMsgCoordinates.slice(-1)[0]) {
        const tmp = [...geoMsgCoordinates]
        tmp.pop()
        dispatch(updateGeoMsgPoints([...tmp, pointArray, geoMsgCoordinates[0]]))
      } else {
        dispatch(updateGeoMsgPoints([...geoMsgCoordinates, pointArray, geoMsgCoordinates[0]]))
      }
    } else {
      dispatch(updateGeoMsgPoints([...geoMsgCoordinates, pointArray]))
    }
  }

  const addConfigPointToCoordinates = (point: { lat: number; lng: number }) => {
    const pointArray = [point.lng, point.lat]
    if (configCoordinates?.length > 1) {
      if (configCoordinates[0] === configCoordinates.slice(-1)[0]) {
        const tmp = [...configCoordinates]
        tmp.pop()
        dispatch(updateConfigPoints([...tmp, pointArray, configCoordinates[0]]))
      } else {
        dispatch(updateConfigPoints([...configCoordinates, pointArray, configCoordinates[0]]))
      }
    } else {
      dispatch(updateConfigPoints([...configCoordinates, pointArray]))
    }
  }

  const heatmapStops = useMemo(() => {
    return getHeatmapCountsStops(countsMsgType, heatMapData)
  }, [countsMsgType, heatMapData])

  const clusterColorStops = useMemo(() => {
    return getClusterColorStops(countsMsgType, heatMapData)
  }, [countsMsgType, heatMapData])

  const clusterRadiusStops = useMemo(() => {
    return getClusterRadiusStops(countsMsgType, heatMapData)
  }, [countsMsgType, heatMapData])

  const clusterLabelSizeStops = useMemo(() => {
    return getClusterLabelSizeStops(countsMsgType, heatMapData)
  }, [countsMsgType, heatMapData])

  function closePopup() {
    setSelectedWZDxMarker(null)
  }

  const selectedOnlineStatus = getOnlineStatus(rsuIpv4, onlineStatusQuery)
  const selectedScmsStatus = getScmsStatus(rsuIpv4, scmsStatusQuery)

  const handleRsuDisplayTypeChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const value = event.target.value
    if (value === 'online' || value === 'scms') setDisplayType(value)
  }

  const MAP_LAYERS: Record<string, MapLayer> = {
    RSU: {
      id: RSU_LAYER_ID,
      label: 'RSU Viewer',
      type: 'symbol',
      tag: 'rsu',
    },
    HEATMAP: {
      id: HEATMAP_LAYER_ID,
      label: 'Heatmap',
      type: 'heatmap',
      maxzoom: 14,
      source: 'heatMapData',
      filter: ['all', ['has', 'count'], ['>', ['get', 'count'], 0]],
      paint: {
        'heatmap-weight': {
          property: 'count',
          type: 'exponential',
          stops: heatmapStops,
        },
        'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 0, 0, 9, 1, 10, 2],
        'heatmap-color': [
          'interpolate',
          ['linear'],
          ['heatmap-density'],
          0,
          'rgba(33,102,172,0)',
          0.2,
          'rgb(103,169,207)',
          0.4,
          'rgb(209,229,240)',
          0.6,
          'rgb(253,219,199)',
          0.8,
          'rgb(239,138,98)',
          0.9,
          'rgb(255,201,101)',
        ],
        'heatmap-opacity': ['interpolate', ['linear'], ['zoom'], 10, 1, 13, 0.6, 14, 0],
      },
      tag: 'rsu',
    },
    HEATMAP_CLUSTER: {
      id: HEATMAP_CLUSTER_LAYER_ID,
      label: 'Heatmap Cluster',
      type: 'circle',
      tag: 'rsu',
    },
    MSG_VIEWER: {
      id: 'msg-viewer-layer',
      label: 'V2X Message Viewer',
      type: 'symbol',
      tag: 'rsu',
    },
    WZDX: {
      id: WZDX_LINE_LAYER_ID,
      label: 'WZDx Viewer',
      type: 'line',
      tag: 'wzdx',
    },
    INTERSECTION: {
      id: 'intersection-layer',
      label: 'Intersections',
      type: 'symbol',
      tag: 'intersection',
    },
    HAAS_ALERT: {
      id: 'haas-alert-layer',
      label: 'HAAS Alert Viewer',
      type: 'circle',
      tag: 'haas',
    },
  }

  // Effect for handling point source updates msg-viewer-layer
  useEffect(() => {
    // if the msg-viewer-layer is not active, exit the effect
    if (!activeLayers.includes(MAP_LAYERS.MSG_VIEWER.id)) return

    const pointSourceFeatures: Array<GeoJSON.Feature<GeoJSON.Geometry>> = []

    // Handle case when we have message data
    if ((geoMsgData?.length ?? 0) > 0) {
      // Filter messages within the selected time range and preserve properties
      geoMsgData.forEach((message) => {
        const messageDate = new Date(message['properties']['timeStamp'])
        if (isDateInRange(messageDate, msgViewerSliderStartDate, msgViewerSliderEndDate)) {
          // Create a new feature with all original properties
          const feature: GeoJSON.Feature<GeoJSON.Geometry> = {
            type: 'Feature',
            geometry: message.geometry,
            properties: {
              ...message.properties,
            },
          }
          pointSourceFeatures.push(feature)
        }
      })
    }

    setGeoMsgPointSource((prevPointSource) => ({
      ...prevPointSource,
      features: pointSourceFeatures,
    }))
  }, [geoMsgData, msgViewerSliderStartDate, msgViewerSliderEndDate, activeLayers, filter, MAP_LAYERS.MSG_VIEWER.id])

  const toggleLayer = (id: string) => {
    dispatch(toggleLayerActive(id))
    if (activeLayers.includes(id)) {
      switch (id) {
        case MAP_LAYERS.RSU.id:
          dispatch(selectRsu(null))
          dispatch(clearFirmware())
          if (addConfigPoint) dispatch(toggleConfigPointSelect())
          break
        case MAP_LAYERS.WZDX.id:
          setSelectedWZDxMarker(null)
          break
        case MAP_LAYERS.HAAS_ALERT.id:
          setSelectedHaasIncident(null)
          break
      }
    } else {
      switch (id) {
        case MAP_LAYERS.HEATMAP.id:
        case MAP_LAYERS.HEATMAP_CLUSTER.id:
          if (!visibleFleetPanel && !selectedRsu && !bulkConfigurationActive) {
            dispatch(setFleetPanel('messageCounts'))
          }
          break
      }
    }
  }

  const toggleFleetPanel = (panel: FleetPanel) => {
    if (bulkConfigurationActive) return

    if (selectedRsu) {
      dispatch(selectRsu(null))
      dispatch(clearFirmware())
    }

    dispatch(setFleetPanel(visibleFleetPanel === panel ? null : panel))
  }

  const handleButtonToggle = (event: React.SyntheticEvent<Element, Event>, origin: 'config' | 'msgViewer') => {
    // Deselect any selected RSU when toggling point select tools
    dispatch(selectRsu(null))
    dispatch(clearFirmware())

    // Toggle the corresponding point select tool based on the origin
    if (origin === 'config') {
      dispatch(toggleConfigPointSelect())
      if (addGeoMsgPoint) dispatch(toggleGeoMsgPointSelect())
    } else if (origin === 'msgViewer') {
      dispatch(toggleGeoMsgPointSelect())
      if (addConfigPoint) dispatch(toggleConfigPointSelect())
    }
  }

  const messageViewerTypes = EnvironmentVars.getMessageViewerTypes()
  const messageTypeOptions = messageViewerTypes.map((type) => {
    return { value: type, label: type }
  })

  // Added logic to open RsuStatusDialog from Map popup
  const [statusDialogOpen, setStatusDialogOpen] = useState(false)
  const [selectedRsuIp, setSelectedRsuIp] = useState<string | null>(null)

  const token = useSelector(selectToken)

  const handlePopupClick = (rsuIp: string) => {
    setSelectedRsuIp(rsuIp)
    setStatusDialogOpen(true)
  }

  const handleGeoMsgDataSubmit = async () => {
    if (isGeoMsgLoading) return
    if (addGeoMsgPoint) {
      toast.error('Please complete the polygon (double click to close) before submitting')
      return
    }
    if (!evaluateFeatureFlags('rsu')) return
    if (!startGeoMsgDate || !endGeoMsgDate || geoMsgCoordinates.length <= 2) return

    const firstPoint = geoMsgCoordinates[0]
    const lastPoint = geoMsgCoordinates[geoMsgCoordinates.length - 1]
    if (firstPoint[0] !== lastPoint[0] || firstPoint[1] !== lastPoint[1]) {
      toast.error('Please complete the polygon (double click to close) before submitting')
      return
    }

    let requestBody
    try {
      if (!geoMsgType) throw new Error('Please select a message type')
      requestBody = {
        msg_type: geoMsgType,
        start: serializeTimestampAsUtc(startGeoMsgDate),
        end: serializeTimestampAsUtc(endGeoMsgDate),
        geometry: geoMsgCoordinates,
      }
    } catch (error) {
      toast.error(`Query failed: ${getGeoMsgApiErrorMessage(error)}`)
      dispatch(setGeoMsgDataResult([]))
      return
    }

    const responsePromise = getGeoMsgData(requestBody).unwrap()
    toast.promise(responsePromise, {
      loading: `Retrieving ${requestBody.msg_type} Data`,
      success: (features) =>
        Array.isArray(features)
          ? `Retrieved ${features.length.toLocaleString()} messages`
          : 'No data returned from API',
      error: (error) => `Query failed: ${getGeoMsgApiErrorMessage(error)}`,
    })

    try {
      const features = await responsePromise
      if (!Array.isArray(features)) {
        toast.error('No data returned from API')
        dispatch(setGeoMsgDataResult([]))
        return
      }

      if (features.length === 0) {
        toast.error('No messages found for the selected criteria')
        dispatch(setGeoMsgDataResult([]))
        return
      }

      const uniqueIds = Array.from(new Set(features.map((feature) => feature.properties?.id)))
      const idToColorIndex = new globalThis.Map(uniqueIds.map((id, index) => [id, index % 10]))
      const coloredFeatures = features.map((feature) => ({
        ...feature,
        properties: {
          ...feature.properties,
          colorIndex: idToColorIndex.get(feature.properties?.id),
        },
      }))

      dispatch(setGeoMsgDataResult(coloredFeatures))
    } catch (error) {
      console.error(error)
      dispatch(setGeoMsgDataResult([]))
    }
  }

  return (
    <div className="container">
      <Box id={MAP_LAYERS_PANEL_ID} className="menu-container map-control-container" sx={{ fontFamily: theme.typography.fontFamily, bgcolor: 'background.paper' }}>
        <Accordion
          style={{ backgroundColor: theme.palette.background.paper }}
          disableGutters={true}
          sx={{ '&.accordion': { marginBottom: 0 } }}
          defaultExpanded
          elevation={0}
        >
          <AccordionSummary
            expandIcon={<ExpandMoreIcon style={{ color: theme.palette.text.primary }} />}
            aria-controls="panel1-content"
            id="panel1-header"
          >
            <Typography component="span" className="museo-slab" variant="subtitle2" sx={mapOverlayHeadingSx} color={theme.palette.text.primary}>
              Map Layers
            </Typography>
          </AccordionSummary>
          <AccordionDetails>
            <Legend
              layers={Object.values(MAP_LAYERS)}
              activeLayers={activeLayers}
              onToggleLayer={toggleLayer}
              rsuLayerSummary={hasFleetFilters && rsuLayerVisible && (
                <Box sx={{ pl: 3.5, pb: 0.5 }}>
                  <Typography variant="caption" display="block">
                    {`${activeAttention ? activeAttention.label + ' · ' : ''}Showing ${visibleDevices.length} of ${devices.length} RSUs`}
                  </Typography>
                </Box>
              )}
            />
          </AccordionDetails>
        </Accordion>
        <ConditionalRenderRsu>
          {rsuLayerVisible && (
            <>
              <Divider />
              <RsuHealthControls health={health}>
                <FormControl component="fieldset" fullWidth>
                  <Typography component="legend" variant="body2" color="text.secondary">Status View</Typography>
                  <RadioGroup aria-label="RSU status view" value={displayType} onChange={handleRsuDisplayTypeChange}>
                    {[
                      { key: 'online', label: <Typography>Online Status</Typography> },
                      { key: 'scms', label: <Typography>SCMS Status</Typography> },
                    ].map((val) => (
                      <FormControlLabel
                        value={val.key}
                        key={val.key}
                        control={
                          <Radio
                            size="small"
                            sx={{
                              color: theme.palette.text.primary,
                              '&.Mui-checked': {
                                color: theme.palette.primary.main,
                              },
                            }}
                          />
                        }
                        label={val.label}
                      />
                    ))}
                  </RadioGroup>
                </FormControl>
              </RsuHealthControls>
            </>
          )}
        </ConditionalRenderRsu>

        <ConditionalRenderRsu>
          {isAdminOrAbove && rsuLayerVisible && (
            <Box component="section" aria-label="RSU Configuration" sx={{ px: 2, pt: 1, pb: 2 }}>
              <Typography component="h3" className="museo-slab" variant="subtitle2" sx={mapOverlayHeadingSx}>
                RSU Configuration
              </Typography>
              <FormGroup row sx={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'nowrap', gap: 1, mb: 1 }}>
                <FormControlLabel
                  control={<Switch checked={addConfigPoint} />}
                  label={<Typography>Add Points</Typography>}
                  onChange={(e) => handleButtonToggle(e, 'config')}
                  sx={{ m: 0, minWidth: 0 }}
                />
                <Tooltip title="Clear Points">
                  <div>
                    {/* prevents warning of Tooltip not wanting to wrap a disabled button element */}
                    <IconButton
                      aria-label="Clear configuration points"
                      disabled={configCoordinates.length == 0}
                      onClick={() => {
                        dispatch(clearConfig())
                      }}
                      size="large"
                    >
                      <ClearIcon />
                    </IconButton>
                  </div>
                </Tooltip>
              </FormGroup>
              <FormGroup row sx={{ justifyContent: 'center', alignItems: 'center' }}>
                <Button
                  variant="outlined"
                  color="info"
                  sx={{
                    '&.Mui-disabled': {
                      backgroundColor: alpha(theme.palette.primary.light, 0.5),
                    },
                    width: '100%',
                  }}
                  disabled={configCoordinates.length < 3 || visibleDevices.length === 0}
                  onClick={() => {
                    dispatch(geoRsuQuery({
                      vendor: fleetFilters.vendor || undefined,
                      visibleIps: hasFleetFilters
                        ? visibleDevices.map(({ rsu }) => rsu.properties.ipv4_address)
                        : undefined,
                    }))
                  }}
                >
                  Configure RSUs
                </Button>
                {!isSuperUser && (
                  <Typography variant="caption" color="textSecondary" sx={{ mt: 1, textAlign: 'center' }}>
                    Only RSUs owned by your organization will be selected.
                  </Typography>
                )}
              </FormGroup>
            </Box>
          )}
        </ConditionalRenderRsu>

        {heatmapVisible && (
          <>
            {(!rsuLayerVisible || isAdminOrAbove) && <Divider />}
            <HeatmapCountsSummary
              query={heatmapCounts}
              hasInput={heatMapData.features.length > 0}
              inventoryLoading={rsuLoading}
              inventoryFailed={rsuInventoryFailed}
            />
          </>
        )}
      </Box>
      <ConditionalRenderRsu>
        <Box sx={{ position: 'absolute', zIndex: 90, top: headerTabHeight + 25, right: 25, display: 'flex', gap: 2 }}>
          {fleetPanelActions.map(({ panel, label }) => (
            <Tooltip key={panel} title={bulkConfigurationActive ? `Close bulk configuration to open ${label}` : ''}>
              <span style={{ display: 'inline-flex' }}>
                <PrimaryButton
                  aria-expanded={visibleFleetPanel === panel}
                  endIcon={<ExpandMoreIcon />}
                  sx={{ '&[aria-expanded="true"] .MuiButton-endIcon': { transform: 'rotate(180deg)' } }}
                  disabled={bulkConfigurationActive}
                  className="museo-slab capital-case"
                  onClick={() => toggleFleetPanel(panel)}
                >
                  {label}
                </PrimaryButton>
              </span>
            </Tooltip>
          ))}
        </Box>
      </ConditionalRenderRsu>
      <Container
        fluid={true}
        style={{
          width: '100%',
          height: `calc(100vh - ${headerTabHeight}px)`,
          display: 'flex',
        }}
      >
        <Map
          initialViewState={viewState}
          ref={mapRef}
          mapboxAccessToken={EnvironmentVars.MAPBOX_TOKEN}
          mapStyle={mbStyle}
          style={{ width: '100%', height: '100%' }}
          onLoad={() => {
            syncMapToViewState()
            ensureMapIcons()
            frameRsus()
          }}
          onStyleData={ensureMapIcons}
          onMoveEnd={(evt) => dispatch(setMapViewState(evt.viewState))}
          onMouseMove={
            addGeoMsgPoint || addConfigPoint
              ? (e) => {
                  const point: GeoJSON.Feature<GeoJSON.Point> = {
                    type: 'Feature',
                    geometry: {
                      type: 'Point',
                      coordinates: [e.lngLat.lng, e.lngLat.lat],
                    },
                    properties: {},
                  }
                  setPreviewPoint(point)
                }
              : undefined
          }
          onClick={(e) => {
            // Prevent double click from triggering single click
            const clickTime = new Date().getTime()
            if (clickTime - lastClickTime < 300) {
              return
            }
            setLastClickTime(clickTime)

            const map = mapRef.current
            const clickableLayerIds = map ? MAP_CLICK_LAYER_IDS.filter((layerId) => map.getLayer(layerId)) : []
            const clickedFeatures =
              map && clickableLayerIds.length > 0
                ? map.queryRenderedFeatures(e.point, { layers: clickableLayerIds })
                : []

            const clickedIntersectionFeature = clickedFeatures.find(
              (feature) => feature.layer.id === INTERSECTION_POINT_LAYER_ID
            )
            if (clickedIntersectionFeature) {
              const intersectionId = Number(clickedIntersectionFeature.properties?.intersectionId)
              if (Number.isFinite(intersectionId)) {
                dispatch(setSelectedIntersectionId(intersectionId))
              }
              return
            }

            const clickedWzdxFeature = clickedFeatures.find((feature) => feature.layer.id === WZDX_POINT_LAYER_ID)
            if (clickedWzdxFeature) {
              const featureIndex = Number(clickedWzdxFeature.id)
              if (Number.isInteger(featureIndex) && wzdxFeatures[featureIndex]) {
                setSelectedWZDxMarker({
                  feature: wzdxFeatures[featureIndex],
                  coordinates: [e.lngLat.lng, e.lngLat.lat],
                })
                dispatch(selectRsu(null))
                dispatch(clearFirmware())
              }
              return
            }

            const clickedRsuFeature = clickedFeatures.find((feature) => feature.layer.id === RSU_POINT_LAYER_ID)
            if (clickedRsuFeature && !addConfigPoint && !addGeoMsgPoint) {
              const clickedRsu = (rsuData ?? []).find(
                (rsu) => rsu.properties.ipv4_address === clickedRsuFeature.properties?.ipv4_address
              )
              if (clickedRsu) {
                dispatch(selectRsu(clickedRsu))
                setSelectedWZDxMarker(null)
                dispatch(clearFirmware())
              }
            } else if (selectedRsu) {
              // The popup no longer receives a DOM-marker click to stop propagation, so close it explicitly on map clicks.
              dispatch(selectRsu(null))
              dispatch(clearFirmware())
            }

            if (addGeoMsgPoint) {
              addGeoMsgPointToCoordinates(e.lngLat)
            }
            if (addConfigPoint) {
              addConfigPointToCoordinates(e.lngLat)
            }
          }}
          onDblClick={(e) => {
            e.preventDefault() // Prevent map zoom
            if (addGeoMsgPoint) {
              dispatch(toggleGeoMsgPointSelect())
            }
            if (addConfigPoint) {
              dispatch(toggleConfigPointSelect())
            }
          }}
        >
          {/* Add preview sources and layers */}
          {activeLayers.includes(MAP_LAYERS.MSG_VIEWER.id) ||
            (rsuLayerVisible && previewPoint && (
              <Source id="preview-point" type="geojson" data={previewPoint}>
                <Layer
                  id="preview-point-layer"
                  type="circle"
                  paint={{
                    'circle-radius': 5,
                    'circle-color': addGeoMsgPoint ? 'rgba(255, 164, 0, 0.5)' : 'rgba(255, 0, 0, 0.5)',
                    'circle-stroke-width': 2,
                    'circle-stroke-color': addGeoMsgPoint ? 'rgb(255, 164, 0)' : 'rgb(255, 0, 0)',
                  }}
                />
              </Source>
            ))}

          {rsuLayerVisible && (
            <div>
              {configCoordinates.length >= 1 ? (
                <Source id={MAP_LAYERS.RSU.id + '-fill'} type="geojson" data={configPolygonSource}>
                  <Layer {...getConfigOutlineLayer(addConfigPoint)} />
                  <Layer {...configFillLayer} />
                </Source>
              ) : null}
              {addConfigPoint && (
                <Source id={MAP_LAYERS.RSU.id + '-polygon-points'} type="geojson" data={configPolygonPointSource}>
                  <Layer {...configPointLayer} />
                </Source>
              )}
            </div>
          )}
          {activeLayers.includes(MAP_LAYERS.HEATMAP.id) && (
            <Source id={MAP_LAYERS.HEATMAP.id} type="geojson" data={heatMapData}>
              <Layer {...MAP_LAYERS.HEATMAP} />
            </Source>
          )}
          {activeLayers.includes(MAP_LAYERS.HEATMAP_CLUSTER.id) && (
            <Source
              id={MAP_LAYERS.HEATMAP_CLUSTER.id}
              type="geojson"
              data={heatMapData}
              cluster={true}
              clusterMaxZoom={14}
              clusterRadius={50}
              clusterProperties={{
                sum_count: ['+', ['get', 'count']],
              }}
            >
              {/* Clusters */}
              <Layer
                id="clusters"
                type="circle"
                filter={['has', 'point_count']}
                paint={{
                  'circle-color': ['interpolate', ['linear'], ['get', 'sum_count'], ...clusterColorStops.flat()],
                  'circle-radius': ['interpolate', ['linear'], ['get', 'sum_count'], ...clusterRadiusStops.flat()],
                  'circle-stroke-width': 3,
                  'circle-stroke-color': '#000',
                }}
              />
              {/* Cluster count labels */}
              <Layer
                id="cluster-count"
                type="symbol"
                filter={['has', 'point_count']}
                layout={{
                  'text-field': '{sum_count}',
                  'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'],
                  'text-size': 14,
                }}
                paint={{
                  'text-color': '#ffffff',
                  'text-halo-color': '#000000',
                  'text-halo-width': 2,
                }}
              />
              {/* Individual RSU points (when zoomed in) - sized by count */}
              <Layer
                id="unclustered-point"
                type="circle"
                filter={['!', ['has', 'point_count']]}
                paint={{
                  'circle-radius': 20,
                  'circle-color': ['interpolate', ['linear'], ['get', 'count'], ...clusterColorStops.flat()],
                  'circle-stroke-width': 3,
                  'circle-stroke-color': '#ffffff',
                  'circle-opacity': 0.8,
                }}
              />
              {/* Individual point count labels */}
              <Layer
                id="unclustered-point-label"
                type="symbol"
                filter={['!', ['has', 'point_count']]}
                layout={{
                  'text-field': ['to-string', ['get', 'count']],
                  'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'],
                  'text-size': ['interpolate', ['linear'], ['get', 'count'], ...clusterLabelSizeStops.flat()],
                  'text-allow-overlap': true,
                  'text-ignore-placement': true,
                }}
                paint={{
                  'text-color': '#ffffff',
                  'text-halo-color': '#000000',
                  'text-halo-width': 2,
                }}
              />
            </Source>
          )}
          {activeLayers.includes(MAP_LAYERS.MSG_VIEWER.id) && (
            <div>
              {geoMsgCoordinates.length >= 1 ? (
                <Source id={MAP_LAYERS.MSG_VIEWER.id + '-fill'} type="geojson" data={geoMsgPolygonSource}>
                  <Layer {...getGeoMsgOutlineLayer(addGeoMsgPoint)} />
                  <Layer {...geoMsgFillLayer} />
                </Source>
              ) : null}
              {addGeoMsgPoint && (
                <Source
                  id={MAP_LAYERS.MSG_VIEWER.id + '-polygon-points'}
                  type="geojson"
                  data={geoMsgPolygonPointSource}
                >
                  <Layer {...geoMsgPolygonPointLayer} />
                </Source>
              )}
              {filter && (
                <Source id={MAP_LAYERS.MSG_VIEWER.id + '-geo-msg-points'} type="geojson" data={geoMsgPointSource}>
                  <Layer {...geoMsgPointLayer} />
                </Source>
              )}
            </div>
          )}
          {activeLayers.includes(MAP_LAYERS.WZDX.id) && <WzdxMapLayer data={safeWzdxData} />}
          {selectedWZDxMarker ? (
            <Popup
              latitude={selectedWZDxMarker.coordinates[1]}
              longitude={selectedWZDxMarker.coordinates[0]}
              {...{ altitude: 12, offsetTop: -25 }} // TODO: Make sure this does something
              onClose={closePopup}
              maxWidth={'500px'}
            >
              <WzdxPopupTable feature={selectedWZDxMarker.feature} />
            </Popup>
          ) : null}
          {activeLayers.includes(MAP_LAYERS.INTERSECTION.id) && selectedIntersection && (
            <Popup
              latitude={selectedIntersection.latitude}
              longitude={selectedIntersection.longitude}
              closeOnClick={false}
              closeButton={false}
            >
              <div>SELECTED {selectedIntersection.intersectionID}</div>
            </Popup>
          )}
          {activeLayers.includes(MAP_LAYERS.INTERSECTION.id) && <IntersectionMapLayer data={intersectionPointData} />}
          {selectedRsu ? (
            <Popup
              latitude={selectedRsu.geometry.coordinates[1]}
              longitude={selectedRsu.geometry.coordinates[0]}
              closeOnClick={false}
              onClose={() => {
                if (pageOpen) {
                  dispatch(selectRsu(null))
                  dispatch(clearFirmware())
                }
              }}
              maxWidth="350px"
              className="rsu-popup"
            >
              <Box sx={{ width: 350, maxWidth: 'calc(100vw - 32px)' }}>
                {/* Reserve the right edge for Mapbox's absolute-positioned close button. */}
                <Box
                  sx={{
                    display: 'grid',
                    gridTemplateColumns: 'minmax(0, 1fr) auto',
                    gap: '4px 8px',
                    color: theme.palette.text.secondary,
                    backgroundColor: theme.palette.background.paper,
                    padding: '8px 40px 8px 16px',
                  }}
                >
                  <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: '4px', minWidth: 0 }}>
                    <RoomOutlined color="info" fontSize="medium" sx={{ flexShrink: 0 }} />
                    <Typography fontSize="medium" color={theme.palette.text.primary} className="museo-slab">
                      {selectedRsu.properties.primary_route} Milepost {selectedRsu.properties.milepost}
                    </Typography>
                  </Box>
                  <Box
                    sx={{
                      color: theme.palette.getContrastText(getStatusColor(selectedOnlineStatus, theme)),
                      backgroundColor: getStatusColor(selectedOnlineStatus, theme),
                      padding: '0 8px',
                      height: '1.5rem',
                      display: 'flex',
                      alignItems: 'center',
                      borderRadius: '1rem',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <Typography fontSize="medium">{getStatusLabel(selectedOnlineStatus)}</Typography>
                  </Box>
                  <Typography fontSize="small" sx={{ gridColumn: '1 / -1', whiteSpace: 'nowrap' }}>{rsuIpv4}</Typography>
                </Box>

                {/* Body Section */}
                <Grid2
                  container
                  columnSpacing={1}
                  rowSpacing={1}
                  sx={{
                    color: theme.palette.text.secondary,
                    backgroundColor: theme.palette.background.default,
                    paddingY: '10px',
                  }}
                >
                  <Grid2 size={5} justifyContent="flex-start">
                    <Typography fontSize="medium" sx={{ ml: '16px' }}>
                      Last Online:
                    </Typography>
                  </Grid2>
                  <Grid2 size={6} justifyContent="flex-start">
                    <Typography fontSize="medium">{getLastOnlineDisplay(lastOnlineQuery)}</Typography>
                  </Grid2>
                  <Grid2 size={5} justifyContent="flex-start">
                    <Typography fontSize="medium" sx={{ ml: '16px' }}>
                      SCMS Health:
                    </Typography>
                  </Grid2>
                  <Grid2 size={6} justifyContent="flex-start">
                    <Grid2 container>
                      <Grid2 size={12} justifyContent="flex-start">
                        <Typography sx={{ color: getStatusTextColor(selectedScmsStatus, theme) }}>
                          {getStatusLabel(selectedScmsStatus)}
                        </Typography>
                      </Grid2>
                      <Grid2 size={12}>
                        <Typography fontSize="small">
                          {getScmsExpirationDisplay(rsuIpv4, scmsStatusQuery)}
                        </Typography>
                      </Grid2>
                    </Grid2>
                  </Grid2>
                </Grid2>

                {/* Footer Section */}
                <Box
                  sx={{
                    color: theme.palette.text.secondary,
                    backgroundColor: theme.palette.background.default,
                    borderRadius: '4px',
                    paddingY: '10px',
                  }}
                >
                  <Divider />
                  <Typography fontSize="small" sx={{ margin: '10px 0px 0px 16px' }}>
                    {selectedRsu.properties.manufacturer_name} #
                    {selectedRsu.properties.serial_number ? selectedRsu.properties.serial_number : 'Unknown'}
                  </Typography>
                  <Typography fontSize="small" sx={{ margin: '4px 16px 0px', overflowWrap: 'anywhere' }}>
                    Firmware: {selectedRsu.properties.firmware_version || 'Unknown'}
                  </Typography>
                </Box>
                <ConditionalRenderRsuStatusMonitor>
                  <Button onClick={() => handlePopupClick(selectedRsu.properties.ipv4_address)}>
                    View RSU Status Charts
                  </Button>
                </ConditionalRenderRsuStatusMonitor>
              </Box>
            </Popup>
          ) : null}
          {activeLayers.includes(MAP_LAYERS.HAAS_ALERT.id) && haasLocationData.data && (
            <HaasAlertVisualization
              haasLocationData={haasLocationData}
              theme={theme}
              selectedIncident={selectedHaasIncident}
              onIncidentClose={() => setSelectedHaasIncident(null)}
            />
          )}
          {rsuLayerVisible && <RsuMapLayer data={rsuPointData} />}
        </Map>
      </Container>

      <Box className="map-query-panels">
        <MapPanelTransition open={activeLayers.includes(MAP_LAYERS.MSG_VIEWER.id)} sx={{ overflow: 'visible' }}>
          {filter && geoMsgData.length > 0 ? (
            <div className="filterControl" style={{ backgroundColor: theme.palette.custom.mapLegendBackground }}>
              <div id="timeContainer" style={{ textAlign: 'center' }}>
                <p id="timeHeader">
                  {msgViewerSliderStartDate.toLocaleString([], dateTimeOptions)} -{' '}
                  {msgViewerSliderEndDate.toLocaleTimeString([], dateTimeOptions)}
                </p>
              </div>
              <div id="sliderContainer" style={{ margin: '5px 10px' }}>
                <Slider
                  min={0}
                  max={geoMsgFilterMaxOffset}
                  value={filterOffset}
                  onChange={(_: Event, value: number | number[]) => {
                    dispatch(setGeoMsgFilterOffset(value as number))
                  }}
                  step={1}
                  valueLabelDisplay="auto"
                  valueLabelFormat={() => {
                    const { start, end } = calculateTimeWindow(startGeoMsgDate, filterOffset, filterStep)
                    return `${start.toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })} - ${end.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                  }}
                  marks={calculateDataAvailability.map(({ offset }) => ({
                    value: offset,
                    label: '', // No numbers, just bars
                  }))}
                  style={{ width: '100%' }}
                />
              </div>
              <div id="controlContainer">
                <Select
                  id="stepSelect"
                  onChange={(e) => {
                    const newStep = Number(e.target.value)
                    const maxOffset = geoMsgFilterMaxOffset

                    // Adjust offset if it would exceed the new maximum
                    if (filterOffset > maxOffset) {
                      dispatch(setGeoMsgFilterOffset(maxOffset))
                    }

                    dispatch(setGeoMsgFilterStep(newStep))
                  }}
                  value={stepValueToOption(filterStep)?.value?.toString()}
                >
                  {stepOptions.map((option) => {
                    return (
                      <MenuItem value={option.value} key={option.value}>
                        {option.label}
                      </MenuItem>
                    )
                  })}
                </Select>

                <Button variant="contained" size="small" onClick={() => dispatch(setGeoMsgFilter(false))}>
                  <Typography fontSize="small">New Search</Typography>
                </Button>
              </div>
            </div>
          ) : filter && geoMsgData.length === 0 ? (
            <div className="filterControl" style={{ backgroundColor: theme.palette.custom.mapLegendBackground }}>
              <div id="timeContainer">
                <Typography fontSize="small">
                  No data found for the selected date range. Please try a new search with a different date range.
                </Typography>
              </div>
              <div id="controlContainer">
                <Button variant="contained" onClick={() => dispatch(setGeoMsgFilter(false))}>
                  New Search
                </Button>
              </div>
            </div>
          ) : (
            <Paper className="control" style={{ backgroundColor: theme.palette.custom.mapLegendBackground }}>
              <div className="buttonContainer">
                <Button
                  variant="outlined"
                  color="info"
                  size="small"
                  onClick={(e) => handleButtonToggle(e, 'msgViewer')}
                  sx={{
                    position: 'absolute',
                    top: '10px',
                    left: '10px',
                  }}
                  className="museo-slab capital-case"
                >
                  Add Point
                </Button>
                <Button
                  variant="outlined"
                  color="info"
                  size="small"
                  sx={{
                    position: 'absolute',
                    top: '10px',
                    right: '10px',
                  }}
                  onClick={() => {
                    dispatch(clearGeoMsg())
                  }}
                  className="museo-slab capital-case"
                >
                  Clear
                </Button>
              </div>
              <div
                style={{
                  marginBottom: '12px',
                }}
              >
                <FormControl fullWidth>
                  <InputLabel htmlFor="message-type">Message Type</InputLabel>
                  <Select
                    id="message-type"
                    label="Message Type"
                    value={geoMsgType}
                    sx={{ width: '100%' }}
                    onChange={(event) => dispatch(changeGeoMsgType(event.target.value as MessageType))}
                  >
                    {messageTypeOptions.map((option) => {
                      return (
                        <MenuItem value={option.value} key={option.value}>
                          {option.label}
                        </MenuItem>
                      )
                    })}
                  </Select>
                </FormControl>
              </div>
              <div style={{ marginBottom: 15 }}>
                <LocalizationProvider dateAdapter={AdapterDayjs}>
                  <DateTimePicker
                    label="Select start date"
                    value={dayjs(startGeoMsgDate)}
                    maxDateTime={dayjs(endGeoMsgDate)}
                    onChange={(e) => {
                      if (e !== null) {
                        dateChanged(e.toDate(), 'start')
                      }
                    }}
                  />
                </LocalizationProvider>
              </div>
              <div style={{ marginBottom: 15 }}>
                <LocalizationProvider dateAdapter={AdapterDayjs}>
                  <DateTimePicker
                    label="Select end date"
                    value={dayjs(endGeoMsgDate === '' ? new Date() : endGeoMsgDate)}
                    minDateTime={startGeoMsgDate === '' ? null : dayjs(startGeoMsgDate)}
                    maxDateTime={dayjs(new Date())}
                    onChange={(e) => {
                      if (e !== null) {
                        dateChanged(e.toDate(), 'end')
                      }
                    }}
                  />
                </LocalizationProvider>
              </div>
              <div>
                <Button
                  variant="contained"
                  size="small"
                  disabled={isGeoMsgLoading}
                  onClick={handleGeoMsgDataSubmit}
                  className="museo-slab capital-case"
                >
                  Submit
                </Button>
              </div>
            </Paper>
          )}
        </MapPanelTransition>
        <MapPanelTransition open={activeLayers.includes(MAP_LAYERS.HAAS_ALERT.id) && Boolean(haasLocationData.data)}>
          <HaasAlertQueryOptions theme={theme} />
        </MapPanelTransition>
      </Box>
      <RsuStatusDialog
        open={statusDialogOpen}
        onClose={() => setStatusDialogOpen(false)}
        rsuIp={selectedRsuIp}
        token={token}
      />
    </div>
  )
}

const configFillLayer: FillLayer = {
  id: 'configFill',
  type: 'fill',
  source: 'polygonSource',
  layout: {},
  paint: {
    'fill-color': '#0080ff',
    'fill-opacity': 0.2,
  },
}

const getConfigOutlineLayer = (isEditing: boolean): LineLayer => ({
  id: 'configMsgOutline',
  type: 'line',
  source: 'polygonSource',
  layout: {},
  paint: {
    'line-color': '#000',
    'line-width': 3,
    'line-dasharray': isEditing ? [2, 2] : undefined,
  },
})

const configPointLayer: CircleLayer = {
  id: 'configPointLayer',
  type: 'circle',
  source: 'pointSource',
  paint: {
    'circle-radius': 5,
    'circle-color': 'rgb(255, 0, 0)',
  },
}

const geoMsgFillLayer: FillLayer = {
  id: 'geoMsgFill',
  type: 'fill',
  source: 'polygonSource',
  layout: {},
  paint: {
    'fill-color': '#0080ff',
    'fill-opacity': 0.2,
  },
}

const getGeoMsgOutlineLayer = (isEditing: boolean): LineLayer => ({
  id: 'geoMsgOutline',
  type: 'line',
  source: 'polygonSource',
  layout: {},
  paint: {
    'line-color': '#000',
    'line-width': 3,
    'line-dasharray': isEditing ? [2, 2] : undefined,
  },
})

const geoMsgPolygonPointLayer: CircleLayer = {
  id: 'geoMsgPolygonPointLayer',
  type: 'circle',
  source: 'pointSource',
  paint: {
    'circle-radius': 5,
    'circle-color': 'rgb(255, 164, 0)',
  },
}

const geoMsgPointLayer: CircleLayer = {
  id: 'geoMsgPointLayer',
  type: 'circle',
  source: 'pointSource',
  paint: {
    'circle-radius': 5,
    'circle-color': [
      'match',
      ['get', 'colorIndex'],
      0,
      '#FF0000',
      1,
      '#00FF00',
      2,
      '#0000FF',
      3,
      '#FFFF00',
      4,
      '#FF00FF',
      5,
      '#00FFFF',
      6,
      '#FFA500',
      7,
      '#800080',
      8,
      '#A52A2A',
      9,
      '#008000',
      '#999999',
    ],
  },
}

const dateTimeOptions: Intl.DateTimeFormatOptions = {
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
}

export default MapPage

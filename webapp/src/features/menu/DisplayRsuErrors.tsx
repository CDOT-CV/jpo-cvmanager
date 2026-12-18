import { useLayoutEffect, useRef, useState } from 'react'
import { useSelector, useDispatch } from 'react-redux'

import { selectRsuData } from '../../generalSlices/rsuSlice'

import { AnyAction, ThunkDispatch } from '@reduxjs/toolkit'
import MaterialTable from '@material-table/core'
import { RootState } from '../../store'
import { emptyFleetFilters, hasActiveFleetFilters, useFleetDevices } from '../rsu-health/fleet-filters'
import { useRsuHealth } from '../rsu-health/useRsuHealth'
import { RsuHealthSummary } from '../rsu-health/RsuHealthSummary'
import { selectOrganizationName } from '../../generalSlices/userSlice'

import GpsFixedSharp from '@mui/icons-material/GpsFixedSharp'
import ArrowBackIcon from '@mui/icons-material/ArrowBack'
import FitScreenIcon from '@mui/icons-material/FitScreen'
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined'

import AdminTable from '../../components/AdminTable'
import { StatusRetryAlert } from '../../components/StatusRetryAlert'
import { clearLocatedRsu, navigateToRsus, revealRsuLayer, RSU_LAYER_ID, selectActiveLayers } from '../../pages/mapSlice'
import { Box, Button, IconButton, MenuItem, Stack, TextField, Tooltip, Typography, useTheme } from '@mui/material'
import { RsuInfo } from '../../models/RsuApi'
import { useReactToPrint } from 'react-to-print'
import { SideBarHeader } from '../../styles/components/SideBarHeader'
import { selectFleetFilters, setFleetFilters, setFleetPanel } from './menuSlice'
import toast from 'react-hot-toast'
import { useSendRsuErrorSummaryEmailMutation } from '../api/emailApiSlice'
import { selectEmail } from '../../generalSlices/userSlice'

import {
  getOnlineStatus,
  getScmsStatus,
  getStatusLabel,
  getStatusColor,
  getStatusTextColor,
  getScmsExpirationDisplay,
  getLastOnlineDisplay,
  shouldIncludeInRsuErrorReport,
} from '../../utils/rsu-status'

const DisplayRsuErrors = ({ initialSelectedRsu }: { initialSelectedRsu?: RsuInfo }) => {
  const dispatch: ThunkDispatch<RootState, void, AnyAction> = useDispatch()
  const rsuData = useSelector(selectRsuData)
  const organization = useSelector(selectOrganizationName)
  const [selectedRSU, setSelectedRSU] = useState<RsuInfo | undefined>(initialSelectedRsu)
  const detailsTrigger = useRef<HTMLButtonElement | null>(null)
  const backButton = useRef<HTMLButtonElement | null>(null)
  const searchInput = useRef<HTMLInputElement | null>(null)

  useLayoutEffect(() => {
    if (!detailsTrigger.current) return
    if (selectedRSU) {
      backButton.current?.focus()
    } else {
      const target = detailsTrigger.current.isConnected ? detailsTrigger.current : searchInput.current
      target?.focus()
      detailsTrigger.current = null
    }
  }, [selectedRSU])
  const selectedRsuIp = selectedRSU?.properties.ipv4_address ?? ''
  const health = useRsuHealth(organization, selectedRsuIp)
  const { onlineStatusQuery, scmsStatusQuery, lastOnlineQuery } = health
  const rsuLayerVisible = useSelector(selectActiveLayers).includes(RSU_LAYER_ID)
  const filters = useSelector(selectFleetFilters)
  const { devices, visibleDevices, counts, vendors } = useFleetDevices(rsuData, filters, onlineStatusQuery, scmsStatusQuery)
  const visibleIps = new Set(visibleDevices.map(({ rsu }) => rsu.properties.ipv4_address))
  const showRsusOnMap = (rsus: RsuInfo[], rsuId?: number) => {
    const coordinates = rsus.flatMap(({ geometry }) => {
      const [lng, lat] = geometry.coordinates
      const valid = Number.isFinite(lng) && Number.isFinite(lat) && Math.abs(lat) <= 90
      return valid ? [[lng, lat] as [number, number]] : []
    })
    if (!coordinates.length) {
      dispatch(clearLocatedRsu())
      return
    }

    dispatch(revealRsuLayer())
    dispatch(navigateToRsus({ coordinates, rsuId }))
  }

  const contentRef = useRef(null)
  const errorRef = useRef(null)
  const userEmail = useSelector(selectEmail)
  const handlePrint = useReactToPrint({ contentRef })
  const handleErrorPrint = useReactToPrint({ contentRef: errorRef })
  const [submitRsuErrorSummary] = useSendRsuErrorSummaryEmailMutation()

  const theme = useTheme()

  const getRSUOnlineStatus = (ip: string) => getOnlineStatus(ip, onlineStatusQuery)
  const getRSUSCMSStatus = (ip: string) => getScmsStatus(ip, scmsStatusQuery)
  const getRSUSCMSExpirationDisplay = (ip: string) => getScmsExpirationDisplay(ip, scmsStatusQuery)
  const getRSULastOnline = () => getLastOnlineDisplay(lastOnlineQuery)

  const getRSUSCMSDisplay = (ip: string) => {
    const status = getRSUSCMSStatus(ip)
    const expiration = getRSUSCMSExpirationDisplay(ip)
    const expirationDate = scmsStatusQuery.currentData?.[ip]?.expiration
    const expired = status === 'unhealthy' && expirationDate && new Date(expirationDate).getTime() < Date.now()
    return `SCMS ${getStatusLabel(status)}${expired ? ' (RSU SCMS certificate expired)' : ''} (Certificate expiration: ${expiration})`
  }

  const sendRsuErrorSummaryEmail = (rsu: string, online_status: string, scms_status: string) => {
    const messageTable = `
        <table>
            <tr>
                <th>Online Status</th>
                <th>SCMS Status</th>
            </tr>
            <tr>
                <td>${'RSU ' + online_status}</td>
                <td>${scms_status}</td>
            </tr>
        </table>
    `

    const message = `
        <p>Below is the error summary for RSU ${rsu} at ${new Date().toISOString()} UTC:</p>
        <p>${health.summary.join('<br />')}</p>
        ${messageTable}
    `

    const data: RsuErrorSummaryEmailContents = {
      subject: `RSU Error Summary for ${rsu}`,
      message: message,
    }

    toast.promise(submitRsuErrorSummary(data).unwrap(), {
      loading: `Sending RSU error summary email to ${userEmail}...`,
      success: `RSU error summary email sent successfully to ${userEmail}!`,
      error: `Failed to send RSU error summary email to ${userEmail}`,
    })
  }

  // Create RSU Errors Table Data
  const rsuTableData = devices.map(({ rsu, online, scms }) => {
    return {
      id: rsu.properties.ipv4_address,
      device: rsu,
      rsu: rsu.properties.ipv4_address,
      road: rsu.properties.primary_route,
      online_status: online,
      scms_status: scms,
      cert_expiration: getRSUSCMSExpirationDisplay(rsu.properties.ipv4_address),
      milepost: rsu.properties.milepost,
      primary_route: rsu.properties.primary_route,
    }
  })

  const healthErrors = health.feeds.map(({ label, query }) => (
    <StatusRetryAlert key={label} statusName={label} query={query} canRetry={health.canRetry} />
  ))

  const statusHeader = (
    <SideBarHeader
      mapHeading
      closeButtonLabel="Close RSU Status"
      onClick={() => dispatch(setFleetPanel(null))}
      title={selectedRSU ? `${selectedRSU.properties.ipv4_address} Status` : 'RSU Status'}
    >
      <RsuHealthSummary health={health} />
    </SideBarHeader>
  )

  const containerStyle = {
    display: 'flex',
    flexDirection: 'column' as const,
    width: '100%',
    minHeight: 0,
    backgroundColor: theme.palette.custom.mapLegendBackground,
    borderRadius: '4px',
  }

  return (
    <div style={containerStyle}>
      <Stack spacing={1} sx={{ px: 1, pb: 1, flexShrink: 0 }}>
        {statusHeader}
        {healthErrors}
      </Stack>
      {selectedRSU && (
        <Stack direction="column" spacing={1} sx={{ px: 1, width: '100%', overflowY: 'auto' }}>
          <Button
            size="small"
            color="primary"
            startIcon={<ArrowBackIcon />}
            ref={backButton}
            sx={{ alignSelf: 'flex-start', textTransform: 'none', color: theme.palette.mode === 'dark' ? 'primary.light' : 'primary.main' }}
            onClick={() => setSelectedRSU(undefined)}
          >
            Back to RSU list
          </Button>
          <Box component="dl" sx={{ px: 1, pt: 2, pb: 1, display: 'grid', gridTemplateColumns: 'max-content minmax(0, 1fr)', gap: 1 }}>
            {[
              ['Online Status', getStatusLabel(getRSUOnlineStatus(selectedRsuIp))],
              ['Last Online', getRSULastOnline()],
              ['SCMS Status', getStatusLabel(getRSUSCMSStatus(selectedRsuIp))],
              ['Certificate Expiration', getRSUSCMSExpirationDisplay(selectedRsuIp)],
            ].map(([label, value]) => (
              <Box key={label} sx={{ display: 'contents' }}>
                <Typography component="dt" variant="body2" color="text.secondary">{label}</Typography>
                <Typography component="dd" variant="body2" sx={{ m: 0 }}>{value}</Typography>
              </Box>
            ))}
          </Box>
          <Box sx={{ px: 1, pb: 1 }}>
            <Button
              variant="outlined"
              color="info"
              size="small"
              fullWidth
              disabled={health.isPending}
              onClick={() => {
                const lastOnlineStatus =
                  getStatusLabel(getRSUOnlineStatus(selectedRSU.properties.ipv4_address)) +
                  ' (Last Online: ' + getRSULastOnline() + ')'

                sendRsuErrorSummaryEmail(
                  selectedRSU.properties.ipv4_address,
                  lastOnlineStatus,
                  getRSUSCMSDisplay(selectedRSU.properties.ipv4_address)
                )
              }}
              className="capital-case museo-slab"
            >
              Send Error Summary Email
            </Button>
          </Box>
        </Stack>
      )}
      <Stack
        direction="column"
        spacing={1}
        sx={{
          px: 1,
          minHeight: 0,
          display: selectedRSU ? 'none' : 'flex',
          '& .MuiTablePagination-toolbar': { flex: '1 0 auto', pl: 2 },
          '& .MuiTablePagination-spacer': { display: 'none' },
          '& .MuiTablePagination-input': { mr: 'auto' },
        }}
      >
        <Stack direction="row" gap={1} flexWrap="wrap" alignItems="center" sx={{ px: 1, flexShrink: 0 }}>
          {rsuLayerVisible ? (
            <Button
              size="small"
              variant="outlined"
              color="info"
              startIcon={<FitScreenIcon />}
              disabled={!visibleDevices.length}
              sx={{ textTransform: 'none' }}
              onClick={() => showRsusOnMap(visibleDevices.map(({ rsu }) => rsu))}
            >
              Fit to results
            </Button>
          ) : (
            <Button
              size="small"
              variant="outlined"
              color="info"
              sx={{ textTransform: 'none' }}
              onClick={() => dispatch(revealRsuLayer())}
            >
              Show on map
            </Button>
          )}
          <Stack direction="row" gap={1} flexWrap="wrap" role="group" aria-label="Fleet reports" sx={{ ml: 'auto' }}>
            <Button size="small" variant="outlined" color="info" className="capital-case museo-slab" onClick={() => handlePrint()}>
              Print Fleet Summary
            </Button>
            <Button size="small" variant="outlined" color="info" className="capital-case museo-slab" onClick={() => handleErrorPrint()}>
              Print Fleet Errors
            </Button>
          </Stack>
        </Stack>
        <Stack component="section" aria-label="Fleet filters" spacing={0.5} sx={{ px: 1, pt: 1, flexShrink: 0 }}>
          <Stack direction="row" gap={0.5} flexWrap="wrap" alignItems="center" aria-label="Filter by health" role="group">
            {counts.map(({ id, label, count }) => (
              <Button
                key={id}
                size="small"
                variant={filters.attention === id ? 'contained' : 'outlined'}
                aria-pressed={filters.attention === id}
                sx={{ textTransform: 'none' }}
                onClick={() => dispatch(setFleetFilters({ attention: filters.attention === id ? '' : id }))}
              >
                {label} ({count})
              </Button>
            ))}
            <Tooltip describeChild title="An RSU can count in more than one category.">
              <IconButton aria-label="About health filter counts" size="small">
                <InfoOutlinedIcon sx={{ fontSize: 16 }} />
              </IconButton>
            </Tooltip>
          </Stack>
          <Stack direction="row" spacing={1} sx={{ pt: 1 }}>
            <TextField
              fullWidth
              size="small"
              label="Search RSUs"
              inputRef={searchInput}
              placeholder="Search"
              value={filters.search}
              onChange={(event) => dispatch(setFleetFilters({ search: event.target.value }))}
            />
            <TextField
              select
              size="small"
              label="Vendor"
              sx={{ minWidth: 140 }}
              value={filters.vendor}
              onChange={(event) => dispatch(setFleetFilters({ vendor: event.target.value }))}
            >
              <MenuItem value="">All Vendors</MenuItem>
              {[...new Set([...vendors, filters.vendor].filter(Boolean))].map((vendor) => (
                <MenuItem key={vendor} value={vendor}>{vendor}</MenuItem>
              ))}
            </TextField>
          </Stack>
          <Stack direction="row" justifyContent="flex-end" sx={{ pt: 0.5 }}>
            <Button
              size="small"
              sx={{ textTransform: 'none' }}
              disabled={!hasActiveFleetFilters(filters) && !filters.search}
              onClick={() => dispatch(setFleetFilters(emptyFleetFilters))}
            >
              Clear filters
            </Button>
          </Stack>
        </Stack>
        <AdminTable
          mapPanelStyle
          toolbar={false}
          search={false}
          actions={[]}
          columns={[
            {
              title: 'Location',
              field: 'milepost',
              align: 'center',
              width: '30%',
              render: (rowData) => (
                <Button
                  onClick={() => showRsusOnMap([rowData.device], rowData.device.id)}
                  variant="text"
                  endIcon={<GpsFixedSharp />}
                  color="info"
                  title="Locate on map"
                  aria-label={`Locate ${rowData.primary_route} Mile ${rowData.milepost} on map`}
                  sx={{ textTransform: 'none' }}
                >
                  {`${rowData.primary_route} Mile ${rowData.milepost}`}
                </Button>
              ),
            },
            {
              title: 'Online Status',
              field: 'online_status',
              align: 'center',
              render: (rowData) => (
                <Box
                  style={{
                    color: theme.palette.getContrastText(getStatusColor(rowData.online_status, theme)),
                    backgroundColor: getStatusColor(rowData.online_status, theme),
                    minWidth: '4rem',
                    padding: '0 8px',
                    height: '1.5rem',
                    display: 'flex',
                    justifyContent: 'center',
                    alignItems: 'center',
                    borderRadius: '1rem',
                  }}
                >
                  <Typography fontSize="medium">{getStatusLabel(rowData.online_status)}</Typography>
                </Box>
              ),
            },
            {
              title: 'SCMS Status',
              field: 'scms_status',
              align: 'center',
              render: (rowData) => (
                <>
                  <Typography
                    fontSize="medium"
                    sx={{
                      color: getStatusTextColor(rowData.scms_status, theme),
                    }}
                  >
                    {getStatusLabel(rowData.scms_status)}
                  </Typography>
                  <Typography fontSize="small" sx={{ color: theme.palette.text.primary }}>
                    {(rowData.cert_expiration as string).split(', ').map((part, index) => (
                      <Box key={part} component="span" sx={{ display: 'block', whiteSpace: index === 1 ? 'nowrap' : undefined }}>
                        {part}
                      </Box>
                    ))}
                  </Typography>
                </>
              ),
            },
            {
              title: 'RSU IP',
              field: 'rsu',
              align: 'center',
              render: (rowData) => (
                <Stack alignItems="center">
                  <Typography variant="body2">{rowData.rsu}</Typography>
                  <Button
                    size="small"
                    aria-label={`View details for ${rowData.rsu}`}
                    sx={{ px: 0, minWidth: 0, textTransform: 'none' }}
                    onClick={(event) => {
                      detailsTrigger.current = event.currentTarget
                      setSelectedRSU(rowData.device)
                    }}
                  >
                    Details
                  </Button>
                </Stack>
              ),
            },
          ]}
          data={rsuTableData.filter(({ rsu }) => visibleIps.has(rsu))}
          title=""
          selection={false}
          defaultPageSize={5}
          tableLayout="auto"
          pageSizeOptions={[5, 10, 25]}
        />
      </Stack>
      <div style={{ display: 'none' }}>
        <div
          ref={contentRef}
          style={{
            margin: '50px',
            fontFamily: 'Arial Helvetica Sans-Serif',
            height: '100vh',
          }}
        >
          <h1 style={{ textAlign: 'center', marginBottom: '10px', color: 'black' }}>RSU Summary</h1>
          <p style={{ color: 'black' }}>{health.summary.join(' | ')}</p>
          <br />
          <p style={{ color: 'black' }}>
            Below is the generated RSU summary report for all RSUs at {new Date().toISOString()} UTC:
          </p>
          <div style={{ marginTop: '25px' }}>
            <MaterialTable
              columns={[
                {
                  title: 'RSU',
                  field: 'rsu',
                  render: (rowData) => <p style={{ color: 'black', fontWeight: 'bold' }}>{rowData.rsu}</p>,
                },
                {
                  title: 'Road',
                  field: 'road',
                  render: (rowData) => <p style={{ color: 'black', fontWeight: 'bold' }}>{rowData.road}</p>,
                },
                {
                  title: 'Online Status',
                  field: 'online_status',
                  render: (rowData) => (
                    <Typography
                      fontSize="medium"
                      sx={{
                        color: getStatusTextColor(rowData.online_status, theme, 'print'),
                        fontWeight: 'bold',
                      }}
                    >
                      {getStatusLabel(rowData.online_status)}
                    </Typography>
                  ),
                },
                {
                  title: 'SCMS Status',
                  field: 'scms_status',
                  render: (rowData) => (
                    <>
                      <Typography
                        fontSize="medium"
                        sx={{
                          color: getStatusTextColor(rowData.scms_status, theme, 'print'),
                          fontWeight: 'bold',
                        }}
                      >
                        {getStatusLabel(rowData.scms_status)}
                      </Typography>
                      <Typography fontSize="small" sx={{ color: 'black' }}>
                        {rowData.cert_expiration}
                      </Typography>
                    </>
                  ),
                },
              ].map((column) => ({
                ...column,
                cellStyle: {
                  borderRight: '1px solid black', // Add column lines
                },
              }))}
              actions={[]}
              data={rsuTableData}
              title=""
              options={{
                toolbar: false,
                search: false,
                paging: false,
                rowStyle: {
                  overflowWrap: 'break-word',
                  border: `1px solid black`, // Add cell borders
                },
              }}
              style={{
                backgroundColor: 'white',
                color: 'black',
                fontFamily: 'Arial Helvetica Sans-Serif',
                border: 'none',
              }}
            />
          </div>
        </div>
        <div
          ref={errorRef}
          style={{
            margin: '50px',
            fontFamily: 'Arial Helvetica Sans-Serif',
            height: '100vh',
          }}
        >
          <h1 style={{ textAlign: 'center', marginBottom: '10px', color: 'black' }}>RSU Error Summary</h1>
          <p style={{ color: 'black' }}>{health.summary.join(' | ')}</p>
          <br />
          <p style={{ color: 'black' }}>
            {`Below is the generated RSU Error summary report at ${new Date().toISOString()} UTC. ` +
              'Devices with offline, unstable, SCMS unhealthy, or unknown health statuses are included. ' +
              'Unknown indicates missing health information, not a confirmed device failure. Loading and unavailable statuses alone do not qualify; ' +
              'see the full report for all devices.'}
          </p>
          <div style={{ marginTop: '25px' }}>
            <MaterialTable
              columns={[
                {
                  title: 'RSU',
                  field: 'rsu',
                  render: (rowData) => <p style={{ color: 'black', fontWeight: 'bold' }}>{rowData.rsu}</p>,
                },
                {
                  title: 'Road',
                  field: 'road',
                  render: (rowData) => <p style={{ color: 'black', fontWeight: 'bold' }}>{rowData.road}</p>,
                },
                {
                  title: 'Online Status',
                  field: 'online_status',
                  render: (rowData) => (
                    <Typography
                      fontSize="medium"
                      sx={{
                        color: getStatusTextColor(rowData.online_status, theme, 'print'),
                        fontWeight: 'bold',
                      }}
                    >
                      {getStatusLabel(rowData.online_status)}
                    </Typography>
                  ),
                },
                {
                  title: 'SCMS Status',
                  field: 'scms_status',
                  render: (rowData) => (
                    <>
                      <Typography
                        fontSize="medium"
                        sx={{
                          color: getStatusTextColor(rowData.scms_status, theme, 'print'),
                          fontWeight: 'bold',
                        }}
                      >
                        {getStatusLabel(rowData.scms_status)}
                      </Typography>
                      <Typography fontSize="small" sx={{ color: 'black' }}>
                        {rowData.cert_expiration}
                      </Typography>
                    </>
                  ),
                },
              ].map((column) => ({
                ...column,
                cellStyle: {
                  borderRight: '1px solid black', // Add column lines
                },
              }))}
              actions={[]}
              data={
                rsuTableData !== undefined
                  ? rsuTableData.filter((row) => shouldIncludeInRsuErrorReport(row.online_status, row.scms_status))
                  : []
              }
              title=""
              options={{
                toolbar: false,
                search: false,
                paging: false,
                rowStyle: {
                  overflowWrap: 'break-word',
                  border: `1px solid black`, // Add cell borders
                },
              }}
              style={{
                backgroundColor: 'white',
                color: 'black',
                fontFamily: 'Arial Helvetica Sans-Serif',
                border: 'none',
              }}
            />
          </div>
        </div>
      </div>
    </div>
  )
}

export default DisplayRsuErrors

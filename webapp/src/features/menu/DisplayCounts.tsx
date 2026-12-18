import React, { useMemo } from 'react'
import { useDispatch } from 'react-redux'
import dayjs from 'dayjs'
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider'
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs'

import { DateTimePicker } from '@mui/x-date-pickers/DateTimePicker'
import {
  setCountsEndDate,
  setCountsMsgType,
  setCountsStartDate,
  setFleetPanel,
} from './menuSlice'

import { AnyAction, ThunkDispatch } from '@reduxjs/toolkit'
import { RootState } from '../../store'
import { CountsListElement } from '../../models/Rsu'
import { MessageType } from '../../models/MessageTypes'
import {
  Alert, Box, FormControl, InputLabel, MenuItem, Paper, Select, Stack, Table,
  TableBody, TableCell, TableContainer, TableHead, TableRow, TableSortLabel, Typography,
} from '@mui/material'
import { mapPanelTableFrameSx, mapPanelTableSortSx, mapPanelTableSx } from '../../styles/map-panel-table'
import { SideBarHeader } from '../../styles/components/SideBarHeader'
import { getRsuCountsErrorMessage } from '../api/rsuCountsApiSlice'
import { useFleetMessageCounts } from './useFleetMessageCounts'
import { formatCount } from './rsuCountTable'
import EnvironmentVars from '../../EnvironmentVars'

const columns = [
  { key: 'rsu', label: 'RSU' },
  { key: 'road', label: 'Road' },
  { key: 'odeInputCount', label: 'Ingested' },
  { key: 'odeOutputCount', label: 'Processed' },
] as const

type SortColumn = typeof columns[number]['key']

const DisplayCounts = () => {
  const dispatch: ThunkDispatch<RootState, void, AnyAction> = useDispatch()
  const {
    message: countsMsgType, startDate, endDate, counts: messageCounts,
    invalidRange, rangeTooLong, hasOrganization, longRange, loading, failed, error,
  } = useFleetMessageCounts()
  const [sort, setSort] = React.useState<{ column: SortColumn; direction: 'asc' | 'desc' }>()

  const messageTypeOptions = useMemo(() => {
    return EnvironmentVars.getMessageTypes().map((type) => ({ value: type, label: type.toUpperCase() }))
  }, [])

  const countList: CountsListElement[] = useMemo(() => {
    return (messageCounts ?? []).map((msgCount) => ({
      key: msgCount.rsu_ip,
      rsu: msgCount.rsu_ip,
      road: msgCount.road || '',
      odeInputCount: msgCount.ode_input_count ?? 0,
      odeOutputCount: msgCount.ode_output_count ?? 0,
    }))
  }, [messageCounts])

  const sortedCountList = useMemo(() => {
    if (!sort) return countList

    return [...countList].sort((a, b) => {
      const left = a[sort.column]
      const right = b[sort.column]
      const order = typeof left === 'number' && typeof right === 'number'
        ? left - right
        : String(left).localeCompare(String(right), undefined, { numeric: true })
      return sort.direction === 'asc' ? order : -order
    })
  }, [countList, sort])

  const sortBy = (column: SortColumn) => {
    setSort((current) => ({ column, direction: current?.column === column && current.direction === 'asc' ? 'desc' : 'asc' }))
  }

  let errorMessage: string | undefined
  if (invalidRange) errorMessage = 'Select a valid time range.'
  else if (rangeTooLong) errorMessage = `Query duration exceeds the maximum of ${EnvironmentVars.MAX_QUERY_DURATION_DAYS} days. Please select a shorter time range.`
  else if (failed) errorMessage = getRsuCountsErrorMessage(error)

  let emptyMessage = 'No data found for the selected range'
  if (!hasOrganization) emptyMessage = 'Select an organization to view counts'
  else if (loading) emptyMessage = 'Loading message counts'

  return (
    <Paper sx={{ pb: 1, px: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      <SideBarHeader
        closeButtonLabel="Close Message Counts"
        mapHeading
        onClick={() => dispatch(setFleetPanel(null))}
        title="Message Counts"
      />
      <Stack direction="column" spacing={2} sx={{ minHeight: 0 }}>
        <Box sx={{ width: '100%', display: 'flex', justifyContent: 'center' }}>
          <LocalizationProvider dateAdapter={AdapterDayjs}>
            <DateTimePicker
              sx={{ width: '90%' }}
              label="Select start date"
              value={dayjs(startDate)}
              maxDateTime={dayjs(endDate)}
              onChange={(e) => {
                if (e && !Number.isNaN(Date.parse(e.toString()))) {
                  dispatch(setCountsStartDate(e.toDate()))
                }
              }}
            />
          </LocalizationProvider>
        </Box>
        <Box sx={{ width: '100%', display: 'flex', justifyContent: 'center' }}>
          <LocalizationProvider dateAdapter={AdapterDayjs}>
            <DateTimePicker
              sx={{ width: '90%' }}
              label="Select end date"
              value={dayjs(endDate)}
              minDateTime={dayjs(startDate)}
              onChange={(e) => {
                if (e && !Number.isNaN(Date.parse(e.toString()))) {
                  dispatch(setCountsEndDate(e.toDate()))
                }
              }}
            />
          </LocalizationProvider>
        </Box>
        <Box sx={{ width: '100%', display: 'flex', justifyContent: 'center' }}>
          <FormControl sx={{ width: '90%' }}>
            <InputLabel id="counts-msg-label">Message Type</InputLabel>
            <Select
              label="Message Type"
              id="counts-msg-dropdown"
              labelId="counts-msg-label"
              value={countsMsgType}
              onChange={(event) => dispatch(setCountsMsgType(event.target.value as MessageType))}
              sx={{
                textAlign: 'left',
              }}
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
        </Box>
        {errorMessage && <Alert severity="error">{errorMessage}</Alert>}
        {!errorMessage && longRange && (
          <Alert severity="warning">Time ranges longer than seven days may take longer to load.</Alert>
        )}
        <TableContainer sx={{ ...mapPanelTableFrameSx, overflowX: 'hidden', overflowY: 'auto', minHeight: 0 }}>
          <Table
            size="small"
            stickyHeader
            aria-label="Fleet message counts"
            sx={{
              ...mapPanelTableSx,
              ...mapPanelTableSortSx,
              tableLayout: 'auto',
              '& .MuiTableSortLabel-icon': { ...mapPanelTableSortSx['& .MuiTableSortLabel-icon'], position: 'static' },
            }}
          >
            <TableHead>
              <TableRow>
                {columns.map(({ key, label }) => (
                  <TableCell key={key} align="center" sortDirection={sort?.column === key ? sort.direction : false}>
                    <TableSortLabel
                      active={sort?.column === key}
                      direction={sort?.column === key ? sort.direction : 'asc'}
                      onClick={() => sortBy(key)}
                    >
                      {label}
                    </TableSortLabel>
                  </TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {sortedCountList.map(({ key, rsu, road, odeInputCount, odeOutputCount }) => (
                <TableRow key={key} hover>
                  <TableCell align="center" sx={{ whiteSpace: 'nowrap' }}>{rsu}</TableCell>
                  <TableCell align="center">{road}</TableCell>
                  <TableCell align="center" sx={{ fontVariantNumeric: 'tabular-nums' }}>{formatCount(odeInputCount)}</TableCell>
                  <TableCell align="center" sx={{ fontVariantNumeric: 'tabular-nums' }}>{formatCount(odeOutputCount)}</TableCell>
                </TableRow>
              ))}
              {!errorMessage && (loading || sortedCountList.length === 0) && (
                <TableRow>
                  <TableCell colSpan={columns.length} align="center">
                    <Typography variant="body2" role={loading ? 'status' : undefined}>
                      {emptyMessage}
                    </Typography>
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
      </Stack>
    </Paper>
  )
}

export default DisplayCounts

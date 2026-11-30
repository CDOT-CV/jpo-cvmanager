import { PayloadAction, createSlice, isAnyOf } from '@reduxjs/toolkit'
import { RootState } from '../../store'
import { MessageType } from '../../models/RsuApi'
import dayjs from 'dayjs'
import { geoRsuQuery } from '../../generalSlices/configSlice'
import { selectRsu } from '../../generalSlices/rsuSlice'
import { changeOrganization, changeOrganizationName, logout } from '../../generalSlices/userSlice'
import { emptyFleetFilters, type FleetFilters } from '../rsu-health/fleet-filters'

export type FleetPanel = 'rsuStatus' | 'messageCounts'

const initialState = {
  countsMsgType: 'BSM' as MessageType,
  countsStartDate: dayjs().subtract(1, 'day').toDate(),
  countsEndDate: dayjs().toDate(),
  activePanel: null as FleetPanel | null,
  fleetFilters: emptyFleetFilters,
}

export const menuSlice = createSlice({
  name: 'menu',
  initialState: {
    loading: false,
    value: initialState,
  },
  reducers: {
    setFleetFilters: (state, action: PayloadAction<Partial<FleetFilters>>) => {
      state.value.fleetFilters = { ...(state.value.fleetFilters ?? emptyFleetFilters), ...action.payload }
    },
    setCountsMsgType: (state, action: PayloadAction<MessageType>) => {
      state.value.countsMsgType = action.payload
    },
    setCountsStartDate: (state, action: PayloadAction<Date>) => {
      state.value.countsStartDate = action.payload
    },
    setCountsEndDate: (state, action: PayloadAction<Date>) => {
      state.value.countsEndDate = action.payload
    },
    setFleetPanel: (state, action: PayloadAction<FleetPanel | null>) => {
      state.value.activePanel = action.payload
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(selectRsu, (state, action) => {
        if (action.payload) state.value.activePanel = null
      })
      .addCase(geoRsuQuery.fulfilled, (state, action) => {
        if (action.payload.body?.length) state.value.activePanel = null
      })
      .addMatcher(isAnyOf(changeOrganization, changeOrganizationName, logout), (state) => {
        state.value.fleetFilters = emptyFleetFilters
      })
  },
})

export const { setFleetFilters, setCountsMsgType, setCountsStartDate, setCountsEndDate, setFleetPanel } = menuSlice.actions

export const selectFleetFilters = (state: RootState) => state.menu.value.fleetFilters ?? emptyFleetFilters

export const selectLoading = (state: RootState) => state.menu.loading
export const selectCountsMsgType = (state: RootState) => state.menu.value.countsMsgType
export const selectFleetPanel = (state: RootState) => state.menu.value.activePanel ?? null
export const selectCountsStartDate = (state: RootState) => state.menu.value.countsStartDate
export const selectCountsEndDate = (state: RootState) => state.menu.value.countsEndDate

export default menuSlice.reducer

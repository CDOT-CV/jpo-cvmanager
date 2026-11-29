/* eslint-disable @typescript-eslint/no-unused-vars */
import { PayloadAction, createAsyncThunk, createSlice, isAnyOf } from '@reduxjs/toolkit'
import { RootState } from '../../store'
import { MessageType } from '../../models/RsuApi'
import dayjs from 'dayjs'
import { changeOrganization, changeOrganizationName, logout } from '../../generalSlices/userSlice'
import { emptyFleetFilters, type FleetFilters } from '../rsu-health/fleet-filters'

const initialState = {
  countsMsgType: 'BSM' as MessageType,
  countsStartDate: dayjs().subtract(1, 'day').toDate(),
  countsEndDate: dayjs().toDate(),
  displayCounts: false,
  displayRsuErrors: false,
  menuSelection: [],
  fleetFilters: emptyFleetFilters,
}

export const toggleMapMenuSelection = createAsyncThunk(
  'menu/toggleMapMenuSelection',
  async (label: string, { getState, dispatch }) => {
    // TODO: Re-factor this to not store list of menuSelection. This should be broken out into separate menu variables if needed
    const currentState = getState() as RootState
    let menuSelection = [...selectMenuSelection(currentState)]
    if (menuSelection.includes(label)) {
      menuSelection = menuSelection.filter((item) => item !== label)
      switch (label) {
        case 'Display Message Counts':
          dispatch(setDisplay(null))
          break
        case 'Display RSU Status':
          dispatch(setDisplay(null))
      }
    } else {
      menuSelection = [...menuSelection, label]
      switch (label) {
        case 'Display Message Counts':
          if (menuSelection.includes('Display RSU Status')) {
            menuSelection = [...menuSelection.filter((item) => item !== 'Display RSU Status')]
          }
          dispatch(setDisplay('displayCounts'))
          break
        case 'Display RSU Status':
          if (menuSelection.includes('Display Message Counts')) {
            menuSelection = [...menuSelection.filter((item) => item !== 'Display Message Counts')]
          }
          dispatch(setDisplay('displayRsuErrors'))
      }
    }
    return menuSelection
  }
)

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
    setDisplay: (state, action: PayloadAction<string>) => {
      state.value.displayCounts = action.payload == 'displayCounts'
      state.value.displayRsuErrors = action.payload == 'displayRsuErrors'
    },
    setMenuSelection: (state, action: PayloadAction<string[]>) => {
      state.value.menuSelection = action.payload
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(toggleMapMenuSelection.fulfilled, (state, action) => {
        state.value.menuSelection = action.payload
      })
      .addMatcher(isAnyOf(changeOrganization, changeOrganizationName, logout), (state) => {
        state.value.fleetFilters = emptyFleetFilters
      })
  },
})

export const { setFleetFilters, setCountsMsgType, setCountsStartDate, setCountsEndDate, setDisplay } = menuSlice.actions

export const selectFleetFilters = (state: RootState) => state.menu.value.fleetFilters ?? emptyFleetFilters

export const selectLoading = (state: RootState) => state.menu.loading
export const selectCountsMsgType = (state: RootState) => state.menu.value.countsMsgType
export const selectDisplayCounts = (state: RootState) => state.menu.value.displayCounts
export const selectDisplayRsuErrors = (state: RootState) => state.menu.value.displayRsuErrors
export const selectMenuSelection = (state: RootState) => state.menu.value.menuSelection
export const selectCountsStartDate = (state: RootState) => state.menu.value.countsStartDate
export const selectCountsEndDate = (state: RootState) => state.menu.value.countsEndDate

export default menuSlice.reducer

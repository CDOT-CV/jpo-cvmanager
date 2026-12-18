import reducer, {
  // reducers
  setFleetFilters,
  setCountsMsgType,
  setCountsStartDate,
  setCountsEndDate,
  setFleetPanel,

  // selectors
  selectLoading,
  selectCountsMsgType,
  selectFleetPanel,
  selectCountsStartDate,
  selectCountsEndDate,
} from './menuSlice'
import { changeOrganization } from '../../generalSlices/userSlice'
import { emptyFleetFilters } from '../rsu-health/fleet-filters'
import { RootState } from '../../store'
import { vi } from 'vitest'

// Mock dayjs to ensure consistent test results
vi.mock('dayjs', async (importOriginal) => {
  const actualDayjs: any = await importOriginal()
  const defaultExport = actualDayjs.default || actualDayjs
  const mockNow = defaultExport('2024-01-15T12:00:00.000Z')

  const dayjsMock = vi.fn((date?: any) => {
    if (date) {
      return defaultExport(date)
    }
    return mockNow
  })

  // Copy all dayjs methods
  Object.keys(defaultExport).forEach((key) => {
    dayjsMock[key] = defaultExport[key]
  })

  return {
    default: dayjsMock,
  }
})

describe('menu reducer', () => {
  it('should handle initial state', () => {
    const expected = {
      loading: false,
      value: {
        countsMsgType: 'BSM',
        countsStartDate: expect.any(Date),
        countsEndDate: expect.any(Date),
        activePanel: null,
        fleetFilters: emptyFleetFilters,
      },
    }

    const actual = reducer(undefined, { type: 'unknown' })
    expect(actual).toEqual(expected)

    // Verify dates are set correctly (yesterday and today)
    const startDate = new Date(actual.value.countsStartDate)
    const endDate = new Date(actual.value.countsEndDate)
    expect(endDate.getTime() - startDate.getTime()).toBe(24 * 60 * 60 * 1000) // 1 day difference
  })
})

describe('reducers', () => {
  const initialState: RootState['menu'] = {
    loading: false,
    value: {
      countsMsgType: 'BSM',
      countsStartDate: new Date('2024-01-14T12:00:00.000Z'),
      countsEndDate: new Date('2024-01-15T12:00:00.000Z'),
      activePanel: null,
      fleetFilters: emptyFleetFilters,
    },
  }

  it('clears fleet filters on organization switch', () => {
    const filtered = reducer(initialState, setFleetFilters({ vendor: 'Acme', attention: 'offline' }))
    expect(reducer(filtered, changeOrganization(2)).value.fleetFilters).toEqual(emptyFleetFilters)
  })

  it('setCountsMsgType reducer updates state correctly', () => {
    const newMsgType = 'SPAT'
    expect(reducer(initialState, setCountsMsgType(newMsgType))).toEqual({
      ...initialState,
      value: { ...initialState.value, countsMsgType: newMsgType },
    })
  })

  it('setCountsMsgType handles different message types', () => {
    const messageTypes = ['BSM', 'SPAT', 'MAP', 'SSM', 'SRM', 'TIM', 'PSM']

    messageTypes.forEach((msgType) => {
      const result = reducer(initialState, setCountsMsgType(msgType as any))
      expect(result.value.countsMsgType).toBe(msgType)
    })
  })

  it('setCountsStartDate reducer updates state correctly', () => {
    const newStartDate = new Date('2024-01-10T12:00:00.000Z')
    expect(reducer(initialState, setCountsStartDate(newStartDate))).toEqual({
      ...initialState,
      value: { ...initialState.value, countsStartDate: newStartDate },
    })
  })

  it('setCountsEndDate reducer updates state correctly', () => {
    const newEndDate = new Date('2024-01-20T12:00:00.000Z')
    expect(reducer(initialState, setCountsEndDate(newEndDate))).toEqual({
      ...initialState,
      value: { ...initialState.value, countsEndDate: newEndDate },
    })
  })

  it('switches between fleet panels and closes the active panel', () => {
    const status = reducer(initialState, setFleetPanel('rsuStatus'))
    const counts = reducer(status, setFleetPanel('messageCounts'))
    expect(status.value.activePanel).toBe('rsuStatus')
    expect(counts.value.activePanel).toBe('messageCounts')
    expect(reducer(counts, setFleetPanel(null)).value.activePanel).toBeNull()
  })
})

describe('selectors', () => {
  const mockStartDate = new Date('2024-01-14T12:00:00.000Z')
  const mockEndDate = new Date('2024-01-15T12:00:00.000Z')

  const initialState = {
    menu: {
      loading: true,
      value: {
        countsMsgType: 'SPAT',
        countsStartDate: mockStartDate,
        countsEndDate: mockEndDate,
        activePanel: 'messageCounts',
      },
    },
  } as RootState

  it('selectLoading returns the correct value', () => {
    expect(selectLoading(initialState)).toBe(true)

    const falseState = {
      ...initialState,
      menu: { ...initialState.menu, loading: false },
    }
    expect(selectLoading(falseState)).toBe(false)
  })

  it('selectCountsMsgType returns the correct value', () => {
    expect(selectCountsMsgType(initialState)).toBe('SPAT')

    const bsmState = {
      ...initialState,
      menu: {
        ...initialState.menu,
        value: { ...initialState.menu.value, countsMsgType: 'BSM' as any },
      },
    }
    expect(selectCountsMsgType(bsmState)).toBe('BSM')
  })

  it('selects the active fleet panel', () => {
    expect(selectFleetPanel(initialState)).toBe('messageCounts')
  })

  it('selectCountsStartDate returns the correct value', () => {
    expect(selectCountsStartDate(initialState)).toEqual(mockStartDate)
  })

  it('selectCountsEndDate returns the correct value', () => {
    expect(selectCountsEndDate(initialState)).toEqual(mockEndDate)
  })

  it('all selectors handle undefined state gracefully', () => {
    const undefinedState = {
      menu: {
        loading: false,
        value: {
          countsMsgType: undefined,
          countsStartDate: undefined,
          countsEndDate: undefined,
          activePanel: undefined,
        },
      },
    } as any

    // Selectors should not throw, but return undefined values
    expect(() => selectLoading(undefinedState)).not.toThrow()
    expect(() => selectCountsMsgType(undefinedState)).not.toThrow()
    expect(selectFleetPanel(undefinedState)).toBeNull()
    expect(() => selectCountsStartDate(undefinedState)).not.toThrow()
    expect(() => selectCountsEndDate(undefinedState)).not.toThrow()
  })
})

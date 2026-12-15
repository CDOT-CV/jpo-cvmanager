import reducer, {
  getCachedSnmpFwdConfigsFromDatabase,
  getRsuMsgConfigsFromRsu,
  submitSnmpSet,
  deleteSnmpSet,
  deleteSnmpRow,
  rebootRsu,
  checkFirmwareUpgrade,
  startFirmwareUpgrade,
  geoRsuQuery,

  // reducers
  clearConfig,
  setDestIp,
  setMsgType,
  toggleConfigPointSelect,
} from './configSlice'
import { changeOrganization } from './userSlice'
import RsuApi from '../apis/rsu-api'
import toast from 'react-hot-toast'
import RsuFirmwareApi from '../apis/intersections/rsu-firmware-api'
import RsuMessageForwardingApi from '../apis/intersections/rsu-message-forwarding-api'
import { MessageForwardingResult } from '../models/RsuMessageForwarding'
import RsuRebootApi from '../apis/intersections/rsu-reboot-api'
import { RootState } from '../store'

describe('config reducer', () => {
  it('should handle initial state', () => {
    expect(reducer(undefined, { type: 'unknown' })).toEqual({
      loading: false,
      value: {
        msgFwdConfig: {},
        errorState: '',
        changeSuccess: false,
        rebootChangeSuccess: false,
      rebootRequestedIp: undefined,
        firmwareUpgradeAvailable: false,
        firmwareUpgradeName: '',
        firmwareUpgradeMsg: '',
        firmwareUpgradeErr: false,
        destIp: '',
        snmpMsgType: 'bsm',
        includeSecurityHeader: false,
        addConfigPoint: false,
        configCoordinates: [],
        configList: [],
        excludedConfigList: [],
        msgFwdConfigType: 'database',
      },
    })
  })
})

describe('async thunks', () => {
  const initialState = {
    loading: false,
    value: {
      msgFwdConfig: null,
      errorState: null,
      changeSuccess: false,
      rebootChangeSuccess: false,
      rebootRequestedIp: undefined,
      firmwareUpgradeAvailable: false,
      firmwareUpgradeName: '',
      firmwareUpgradeMsg: '',
      firmwareUpgradeErr: false,
      destIp: '',
      snmpMsgType: 'bsm',
      includeSecurityHeader: false,
      addConfigPoint: false,
      configCoordinates: null,
      configList: null,
    },
  } as RootState['config']

  beforeAll(() => {
    jest.mock('../apis/rsu-api')
  })

  afterAll(() => {
    jest.unmock('../apis/rsu-api')
  })

  describe('refreshSnmpFwdConfig', () => {
    it('returns and calls the api correctly', async () => {
      const dispatch = jest.fn()
      const getState = jest.fn().mockReturnValue({
        user: {
          value: {
            authLoginData: { token: 'token' },
            organization: { name: 'Org 1' },
          },
        },
      })
      RsuMessageForwardingApi.cached = jest.fn().mockReturnValue({ status: 200, body: { RsuFwdSnmpwalk: 'test' } })

      const rsu_ip = '1.2.3.4'

      const action = getCachedSnmpFwdConfigsFromDatabase(rsu_ip)

      const resp = await action(dispatch, getState, undefined)
      expect(RsuMessageForwardingApi.cached).toHaveBeenCalledWith('token', 'Org 1', rsu_ip)
      expect(resp.payload).toEqual({ msgFwdConfig: 'test', errorState: '' })
    })

    it('Updates the state correctly pending', async () => {
      const loading = true
      const msgFwdConfig = {}
      const rebootChangeSuccess = false
      const changeSuccess = false
      const errorState = ''
      const destIp = ''
      const snmpMsgType = 'bsm'
      const state = reducer(initialState, {
        type: 'config/refreshSnmpFwdConfig/pending',
        meta: { requestId: undefined },
      })
      expect(state).toEqual({
        loading,
        value: {
          ...initialState.value,
          msgFwdConfig,
          errorState,
          rebootChangeSuccess,
          changeSuccess,
          destIp,
          snmpMsgType,
        },
      })
    })

    it('Updates the state correctly fulfilled', async () => {
      const loading = false
      const msgFwdConfig = 'test'
      const errorState = 'error'
      const state = reducer(initialState, {
        type: 'config/refreshSnmpFwdConfig/fulfilled',
        meta: { requestId: undefined },
        payload: { msgFwdConfig, errorState },
      })
      expect(state).toEqual({
        loading,
        value: { ...initialState.value, msgFwdConfig, errorState, msgFwdConfigType: 'database' },
      })
    })

    it('Updates the state correctly rejected', async () => {
      const loading = false
      const state = reducer(initialState, {
        type: 'config/refreshSnmpFwdConfig/rejected',
        meta: { requestId: undefined },
      })
      expect(state).toEqual({
        loading,
        value: {
          ...initialState.value,
          errorState: 'Failed to retrieve cached RSU message forwarding configuration',
          msgFwdConfigType: 'database',
        },
      })
    })
  })

  describe('getRsuMsgFwdFetch', () => {
    it('returns and calls the api correctly', async () => {
      const dispatch = jest.fn()
      const getState = jest.fn().mockReturnValue({
        user: {
          value: {
            authLoginData: { token: 'token' },
            organization: { name: 'Org 1' },
          },
        },
      })
      RsuMessageForwardingApi.live = jest.fn().mockReturnValue({ status: 200, body: { RsuFwdSnmpwalk: 'test' } })

      const rsu_ip = '1.2.3.4'

      const action = getRsuMsgConfigsFromRsu(rsu_ip)

      const resp = await action(dispatch, getState, undefined)
      expect(RsuMessageForwardingApi.live).toHaveBeenCalledWith('token', 'Org 1', rsu_ip)
      expect(resp.payload).toEqual({ msgFwdConfig: 'test', errorState: '' })
    })

    it('returns error when API fails', async () => {
      const dispatch = jest.fn()
      const getState = jest.fn().mockReturnValue({
        user: {
          value: {
            authLoginData: { token: 'token' },
            organization: { name: 'Org 1' },
          },
        },
      })
      RsuMessageForwardingApi.live = jest.fn().mockReturnValue(null)

      const rsu_ip = '1.2.3.4'

      const action = getRsuMsgConfigsFromRsu(rsu_ip)

      const resp = await action(dispatch, getState, undefined)
      expect(resp.payload).toEqual('Failed to fetch RSU message forwarding configuration')
    })

    it('returns error when API throws exception', async () => {
      const dispatch = jest.fn()
      const getState = jest.fn().mockReturnValue({
        user: {
          value: {
            authLoginData: { token: 'token' },
            organization: { name: 'Org 1' },
          },
        },
      })
      RsuMessageForwardingApi.live = jest.fn().mockImplementation(() => {
        throw new Error('Test Exception')
      })

      const rsu_ip = '1.2.3.4'

      const action = getRsuMsgConfigsFromRsu(rsu_ip)

      const resp = await action(dispatch, getState, undefined)
      expect(resp.payload).toEqual('Test Exception')
    })

    it('returns error when API throws a string', async () => {
      const dispatch = jest.fn()
      const getState = jest.fn().mockReturnValue({
        user: {
          value: {
            authLoginData: { token: 'token' },
            organization: { name: 'Org 1' },
          },
        },
      })
      RsuMessageForwardingApi.live = jest.fn().mockImplementation(() => {
        throw 'String Exception'
      })

      const rsu_ip = '1.2.3.4'

      const action = getRsuMsgConfigsFromRsu(rsu_ip)

      const resp = await action(dispatch, getState, undefined)
      expect(resp.payload).toEqual('String Exception')
    })

    it('returns error when API throws an unknown error', async () => {
      const dispatch = jest.fn()
      const getState = jest.fn().mockReturnValue({
        user: {
          value: {
            authLoginData: { token: 'token' },
            organization: { name: 'Org 1' },
          },
        },
      })
      RsuMessageForwardingApi.live = jest.fn().mockImplementation(() => {
        throw 123
      })

      const rsu_ip = '1.2.3.4'

      const action = getRsuMsgConfigsFromRsu(rsu_ip)

      const resp = await action(dispatch, getState, undefined)
      expect(resp.payload).toEqual('An unknown error occurred while fetching RSU message forwarding configuration')
    })

    it('Updates the state correctly pending', async () => {
      const loading = true
      const msgFwdConfig = {}
      const rebootChangeSuccess = false
      const changeSuccess = false
      const errorState = ''
      const destIp = ''
      const snmpMsgType = 'bsm'
      const state = reducer(initialState, {
        type: 'config/getRsuMsgFwdFetch/pending',
        meta: { requestId: undefined },
      })
      expect(state).toEqual({
        loading,
        value: {
          ...initialState.value,
          msgFwdConfig,
          errorState,
          rebootChangeSuccess,
          changeSuccess,
          destIp,
          snmpMsgType,
        },
      })
    })

    it('Updates the state correctly fulfilled', async () => {
      const loading = false
      const msgFwdConfig = 'test'
      const errorState = 'error'
      const state = reducer(initialState, {
        type: 'config/getRsuMsgFwdFetch/fulfilled',
        meta: { requestId: undefined },
        payload: { msgFwdConfig, errorState },
      })
      expect(state).toEqual({
        loading,
        value: { ...initialState.value, msgFwdConfig, errorState, msgFwdConfigType: 'rsu' },
      })
    })

    it('Updates the state correctly rejected', async () => {
      const loading = false
      const state = reducer(initialState, {
        type: 'config/getRsuMsgFwdFetch/rejected',
        meta: { requestId: undefined },
        payload: 'error',
      })
      expect(state).toEqual({
        loading,
        value: { ...initialState.value, errorState: 'error' },
      })
    })
  })

  describe('message forwarding mutations', () => {
    const ips = ['192.0.2.10', '192.0.2.11']
    const result = (overrides: Partial<MessageForwardingResult> = {}): MessageForwardingResult => ({
      execution: {
        taskId: 'task',
        target: 'udp:192.0.2.10:161',
        status: 'SUCCEEDED',
        message: 'Change verified.',
        step: null,
        elapsedMs: 10,
        steps: [],
      },
      writeState: 'VERIFIED',
      changed: true,
      databaseSync: 'UPDATED',
      ...overrides,
    })
    const getState = (security = true) =>
      jest.fn().mockReturnValue({
        user: { value: { authLoginData: { token: 'token' }, organization: { name: 'Org 1' } } },
        config: { value: { destIp: '198.51.100.3', snmpMsgType: 'map', includeSecurityHeader: security } },
      })
    const run = (operation: 'create' | 'delete', selected = ips) =>
      (operation === 'create'
        ? submitSnmpSet(selected)
        : deleteSnmpSet({ ipList: selected, destIp: '198.51.100.3', snmpMsgType: 'map' }))(
        jest.fn(),
        getState(),
        undefined
      )

    afterEach(() => jest.restoreAllMocks())

    describe.each(['create', 'delete'] as const)('%s', (operation) => {
      it('uses the Intersection API with the selected organization and normalized message type', async () => {
        const api = jest.spyOn(RsuMessageForwardingApi, operation).mockResolvedValue({
          status: 200,
          message: '',
          body: Object.fromEntries(ips.map((ip) => [ip, result()])),
        })
        expect((await run(operation)).payload).toMatchObject({ changeSuccess: true, errorState: '' })
        expect(api).toHaveBeenCalledWith('token', 'Org 1', {
          rsu_ips: ips,
          message_type: 'MAP',
          destination_ip: '198.51.100.3',
          ...(operation === 'create' ? { include_security: true } : {}),
        })
      })

      it('reports partial failures even when HTTP status is 200', async () => {
        jest.spyOn(RsuMessageForwardingApi, operation).mockResolvedValue({
          status: 200,
          message: '',
          body: {
            [ips[0]]: result(),
            [ips[1]]: result({
              execution: { ...result().execution, status: 'TIMED_OUT', message: 'Device did not respond.' },
              writeState: 'NOT_SUBMITTED',
              changed: null,
              databaseSync: 'NOT_UPDATED',
            }),
          },
        })
        const outcome = await run(operation)
        expect(outcome.payload).toMatchObject({
          changeSuccess: false,
          errorState: expect.stringContaining('1 of 2 RSUs completed successfully'),
        })
        expect(outcome.payload).toEqual(
          expect.objectContaining({ errorState: expect.stringContaining(`${ips[1]}: Device did not respond.`) })
        )
      })

      it('warns about uncertain writes and database failures rather than claiming success', async () => {
        const api = jest.spyOn(RsuMessageForwardingApi, operation)
        for (const [failure, message] of [
          [
            result({ writeState: 'UNKNOWN', changed: null, databaseSync: 'NOT_UPDATED' }),
            'check RSU state before retrying',
          ],
          [result({ databaseSync: 'FAILED' }), 'Forwarding change verified, but the database update failed'],
        ] as const) {
          api.mockResolvedValue({ status: 200, message: '', body: { [ips[0]]: failure } })
          expect((await run(operation, [ips[0]])).payload).toMatchObject({
            changeSuccess: false,
            errorState: expect.stringContaining(message),
          })
        }
      })

      it('does not treat absent results or transport errors as success', async () => {
        const api = jest.spyOn(RsuMessageForwardingApi, operation)
        for (const response of [
          null,
          { status: 200, body: {}, message: '' },
          { status: 403, body: null, message: 'Not permitted for this organization' },
        ]) {
          api.mockResolvedValue(response)
          expect((await run(operation)).payload).toMatchObject({ changeSuccess: false, errorState: expect.any(String) })
        }
        api.mockRejectedValue(new Error('network disconnected'))
        expect((await run(operation)).payload).toMatchObject({
          changeSuccess: false,
          errorState: expect.stringContaining('check RSU state before retrying'),
        })
      })

      it('supports selections larger than the endpoint limit without repeating targets', async () => {
        const api = jest.spyOn(RsuMessageForwardingApi, operation).mockImplementation(async (_token, _org, body) => ({
          status: 200,
          message: '',
          body: Object.fromEntries(body.rsu_ips.map((ip) => [ip, result()])),
        }))
        const selected = Array.from({ length: 201 }, (_, index) => `192.0.2.${index + 1}`)
        expect((await run(operation, [...selected, selected[0]])).payload).toMatchObject({
          changeSuccess: true,
          errorState: '',
        })
        expect(api.mock.calls.map((call) => call[2].rsu_ips.length)).toEqual([100, 100, 1])
        expect(api.mock.calls.flatMap((call) => call[2].rsu_ips)).toEqual(selected)
      })

      it.each([[401, 0], [403, 0], [401, 1], [403, 1]])(
        'stops after HTTP %i with %i earlier successful batches and marks remaining devices as not attempted',
        async (status, earlierBatches) => {
          const api = jest.spyOn(RsuMessageForwardingApi, operation)
          if (earlierBatches) api.mockImplementationOnce(async (_token, _org, body) => ({
            status: 200, message: '', body: Object.fromEntries(body.rsu_ips.map((ip) => [ip, result()])),
          }))
          api.mockResolvedValue({ status, body: null, message: 'Authorization failed' })
          const selected = Array.from({ length: 201 }, (_, index) => `192.0.2.${index + 1}`)
          const outcome = await run(operation, [...selected, selected[0]])
          const attempted = (earlierBatches + 1) * 100
          expect(api).toHaveBeenCalledTimes(earlierBatches + 1)
          expect(api.mock.calls.flatMap((call) => call[2].rsu_ips)).toEqual(selected.slice(0, attempted))
          expect(outcome.payload).toMatchObject({
            changeSuccess: false,
            errorState: expect.stringContaining('Not attempted after an authorization failure'),
            results: [
              ...selected.slice(0, earlierBatches * 100).map((ip) => ({ ip, success: true, result: result() })),
              ...selected.slice(earlierBatches * 100, attempted).map((ip) => ({ ip, success: false, status })),
              ...selected.slice(attempted).map((ip) => ({ ip, success: false, notAttempted: true })),
            ],
          })
        }
      )

      it('counts both changed and unchanged devices as successful in a mixed batch', async () => {
        jest.spyOn(RsuMessageForwardingApi, operation).mockResolvedValue({
          status: 200,
          message: '',
          body: {
            [ips[0]]: result(),
            [ips[1]]: result({ writeState: 'NOT_SUBMITTED', changed: false }),
          },
        })
        expect((await run(operation)).payload).toMatchObject({
          changeSuccess: true, errorState: '',
          results: [
            { ip: ips[0], success: true, result: { changed: true } },
            { ip: ips[1], success: true, result: { changed: false } },
          ],
        })
      })

      it('does not accept an unchanged device when database synchronization failed', async () => {
        jest.spyOn(RsuMessageForwardingApi, operation).mockResolvedValue({
          status: 200,
          message: '',
          body: {
            [ips[0]]: result({ writeState: 'NOT_SUBMITTED', changed: false, databaseSync: 'FAILED' }),
          },
        })
        expect((await run(operation, [ips[0]])).payload).toMatchObject({
          changeSuccess: false,
          errorState: expect.stringContaining('0 of 1 RSUs completed successfully'),
        })
      })

      it('does not send an empty selection', async () => {
        const api = jest.spyOn(RsuMessageForwardingApi, operation)
        expect((await run(operation, [])).payload).toMatchObject({ changeSuccess: false, errorState: 'No RSUs selected' })
        expect(api).not.toHaveBeenCalled()
      })

      it('waits for each batch to finish and continues without replaying a failed batch', async () => {
        let finishFirst: (value: Awaited<ReturnType<typeof RsuMessageForwardingApi.create>>) => void
        const api = jest.spyOn(RsuMessageForwardingApi, operation)
          .mockImplementationOnce(() => new Promise((resolve) => { finishFirst = resolve }))
          .mockImplementation(async (_token, _org, body) => ({
            status: 200,
            message: '',
            body: Object.fromEntries(body.rsu_ips.map((ip) => [ip, result()])),
          }))
        const selected = Array.from({ length: 101 }, (_, index) => `192.0.2.${index + 1}`)
        const pending = run(operation, selected)
        expect(api).toHaveBeenCalledTimes(1)
        expect(api.mock.calls[0][2].rsu_ips).toEqual(selected.slice(0, 100))

        // Even while the first response is pending, no later batch may be dispatched.
        await Promise.resolve()
        expect(api).toHaveBeenCalledTimes(1)
        finishFirst(null)
        const outcome = await pending
        expect(api).toHaveBeenCalledTimes(2)
        expect(api.mock.calls[1][2].rsu_ips).toEqual(selected.slice(100))
        expect(outcome.payload).toMatchObject({
          changeSuccess: false,
          errorState: expect.stringContaining('1 of 101 RSUs completed successfully'),
        })
        expect(api.mock.calls.flatMap((call) => call[2].rsu_ips)).toEqual(selected)
      })
    })

    it.each(['create', 'delete'] as const)('treats a confirmed %s no-op as success', async (operation) => {
      jest.spyOn(RsuMessageForwardingApi, operation).mockResolvedValue({
        status: 200,
        message: '',
        body: {
          [ips[0]]: result({ writeState: 'NOT_SUBMITTED', changed: false }),
        },
      })
      expect((await run(operation, [ips[0]])).payload).toMatchObject({ changeSuccess: true, errorState: '' })
    })

    it.each(['UPDATED', 'NOT_UPDATED', 'FAILED'] as const)('preserves selected-row write evidence when database sync is %s', async (sync) => {
      const outcome = result({ databaseSync: sync,
        execution: { ...result().execution, status: sync === 'UPDATED' ? 'SUCCEEDED' : 'FAILED' } })
      const api = jest.spyOn(RsuMessageForwardingApi, 'deleteRow').mockResolvedValue({
        status: 200, message: '', body: { [ips[0]]: outcome },
      })
      const action = await deleteSnmpRow({ rsuIp: ips[0], table: 'TRANSMIT', index: 3,
        destIp: '198.51.100.3', port: 80 })(jest.fn(), getState(), undefined)
      expect(deleteSnmpRow.fulfilled.match(action)).toBe(true)
      expect(action.payload).toEqual({
        changeSuccess: sync === 'UPDATED', result: outcome,
        errorState: sync === 'UPDATED' ? '' : expect.stringContaining('Forwarding change verified'),
      })
      expect(api).toHaveBeenCalledWith('token', 'Org 1', ips[0], 'TRANSMIT', 3,
        { destination_ip: '198.51.100.3', destination_port: 80 })
    })

    it('keeps missing replies and uncertain selected-row writes distinguishable', async () => {
      const api = jest.spyOn(RsuMessageForwardingApi, 'deleteRow')
      const runRow = () => deleteSnmpRow({ rsuIp: ips[0], table: 'TRANSMIT', index: 1,
        destIp: '198.51.100.3', port: 44920 })(jest.fn(), getState(), undefined)
      api.mockResolvedValueOnce(null)
      expect((await runRow()).payload).toEqual({ changeSuccess: false, result: undefined,
        errorState: expect.stringContaining('check RSU state before retrying') })
      api.mockResolvedValueOnce({ status: 200, message: '', body: { [ips[0]]:
        result({ writeState: 'UNKNOWN', changed: null, databaseSync: 'NOT_UPDATED' }) } })
      expect((await runRow()).payload).toEqual(expect.objectContaining({ changeSuccess: false,
        errorState: expect.stringContaining('Write not confirmed'),
        result: expect.objectContaining({ writeState: 'UNKNOWN', changed: null }) }))
      api.mockRejectedValueOnce(new Error('Connection lost'))
      const rejected = await runRow()
      expect(deleteSnmpRow.rejected.match(rejected)).toBe(true)
      expect(api).toHaveBeenCalledTimes(3)
    })

    it('sends a disabled security header as false', async () => {
      const api = jest.spyOn(RsuMessageForwardingApi, 'create').mockResolvedValue(null)
      await submitSnmpSet(ips)(jest.fn(), getState(false), undefined)
      expect(api).toHaveBeenCalledWith('token', 'Org 1', expect.objectContaining({ include_security: false }))
    })

    describe.each(['submitSnmpSet', 'deleteSnmpSet'])('%s reducer', (name) => {
      it('clears stale outcomes while pending and stores the returned outcome', () => {
        const pending = reducer(
          { ...initialState, value: { ...initialState.value, changeSuccess: true, errorState: 'old error' } },
          { type: `config/${name}/pending` }
        )
        expect(pending.loading).toBe(true)
        expect(pending.value.changeSuccess).toBe(false)
        expect(pending.value.errorState).toBe('')
        const state = reducer(pending, {
          type: `config/${name}/fulfilled`,
          payload: { changeSuccess: false, errorState: 'offline' },
        })
        expect(state.loading).toBe(false)
        expect(state.value.changeSuccess).toBe(false)
        expect(state.value.errorState).toBe('offline')
      })

      it('keeps a rejection readable and clears loading', () => {
        const state = reducer(initialState, { type: `config/${name}/rejected`, error: { message: 'Request rejected' } })
        expect(state.loading).toBe(false)
        expect(state.value.changeSuccess).toBe(false)
        expect(state.value.errorState).toBe('Request rejected')
      })
    })
  })

  describe('geoRsuQuery', () => {
    const ring = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 0],
    ]
    // Tracks the request ID from the pending action, as the reducer would, so the thunk treats the query as the latest one
    const setup = (unwrap: () => Promise<unknown>, superUser = false) => {
      let geometryRequestId: string | undefined
      const unsubscribe = jest.fn()
      const dispatch = jest.fn((action) => {
        if (typeof action === 'function') return { unwrap, unsubscribe }
        if (action.type === geoRsuQuery.pending.type) geometryRequestId = action.meta.requestId
        return action
      })
      const getState = () =>
        ({
          user: {
            value: {
              authLoginData: { token: 'token', data: { super_user: superUser } },
              organization: { name: 'Org 1', organization: 1 },
            },
          },
          config: { value: { configCoordinates: ring, geometryRequestId } },
        }) as unknown as RootState
      return { dispatch, getState, unsubscribe }
    }
    const ownership =
      (...owners: [string, string][]) =>
      () =>
        Promise.resolve(
          owners.map(([ip, owner_organization]) => ({
            ip,
            owner_organization,
            owner_organization_id: owner_organization === 'Org 1' ? 1 : 2,
          }))
        )
    let toastError: jest.SpyInstance

    beforeEach(() => {
      toastError = jest.spyOn(toast, 'error').mockReturnValue('id')
    })

    afterEach(() => {
      toastError.mockRestore()
    })

    it('keeps only RSUs owned by the organization', async () => {
      const api = jest
        .spyOn(RsuApi, 'postRsuGeo')
        .mockResolvedValue({ status: 200, body: ['10.0.0.1', '10.0.0.2'] } as any)
      const { dispatch, getState, unsubscribe } = setup(ownership(['10.0.0.1', 'Org 1'], ['10.0.0.2', 'Org 2']))
      try {
        const result = await geoRsuQuery({})(dispatch, getState, undefined)
        expect(result.type).toBe('config/geoRsuQuery/fulfilled')
        expect((result.payload as any).body).toEqual(['10.0.0.1'])
        expect((result.payload as any).excluded).toEqual([{ ip: '10.0.0.2', owner_organization: 'Org 2' }])
        expect(unsubscribe).toHaveBeenCalled()
        expect(toastError).not.toHaveBeenCalled()
      } finally {
        api.mockRestore()
      }
    })

    it('stores excluded RSUs on fulfil and clears them with the selection', () => {
      const fulfilled = geoRsuQuery.fulfilled(
        { status: 200, body: ['10.0.0.1'], excluded: [{ ip: '10.0.0.2', owner_organization: 'Org 2' }] } as any,
        'req-1',
        {}
      )
      const base = reducer(undefined, { type: 'init' })
      const selected = reducer({ ...base, value: { ...base.value, geometryRequestId: 'req-1' } }, fulfilled)
      expect(selected.value.configList).toEqual(['10.0.0.1'])
      expect(selected.value.excludedConfigList).toEqual([{ ip: '10.0.0.2', owner_organization: 'Org 2' }])
      const cleared = reducer(selected, clearConfig())
      expect(cleared.value.excludedConfigList).toEqual([])
    })

    it('clears the selection and drops an in-flight area lookup when the organization changes', () => {
      const base = reducer(undefined, { type: 'init' })
      const pending = reducer(
        {
          ...base,
          value: {
            ...base.value,
            configCoordinates: ring,
            configList: ['10.0.0.9'],
            excludedConfigList: [{ ip: '10.0.0.8' }],
          },
        },
        geoRsuQuery.pending('req-1', {})
      )
      const switched = reducer(pending, changeOrganization(2))
      expect(switched.loading).toBe(false)
      expect(switched.value.geometryRequestId).toBeUndefined()
      expect(switched.value.configCoordinates).toEqual([])
      expect(switched.value.configList).toEqual([])
      expect(switched.value.excludedConfigList).toEqual([])
      // The response for the previous organization arrives after the switch and must not open the bulk panel
      const late = reducer(
        switched,
        geoRsuQuery.fulfilled({ status: 200, body: ['10.0.0.1'], excluded: [] } as any, 'req-1', {})
      )
      expect(late.value.configList).toEqual([])
    })

    it('blames ownership, not the filters, when filtered RSUs belong to another organization', async () => {
      const api = jest
        .spyOn(RsuApi, 'postRsuGeo')
        .mockResolvedValue({ status: 200, body: ['10.0.0.1', '10.0.0.2'] } as any)
      const { dispatch, getState } = setup(ownership(['10.0.0.1', 'Org 1'], ['10.0.0.2', 'Org 2']))
      try {
        await geoRsuQuery({ visibleIps: ['10.0.0.2'] })(dispatch, getState, undefined)
        expect(toastError).toHaveBeenCalledWith('No RSUs owned by your organization were found in the selected area.', {
          id: 'rsu-geometry-empty',
        })
      } finally {
        api.mockRestore()
      }
    })

    it('says the filters matched nothing when no RSU in the area passes them', async () => {
      const api = jest.spyOn(RsuApi, 'postRsuGeo').mockResolvedValue({ status: 200, body: ['10.0.0.1'] } as any)
      const { dispatch, getState } = setup(ownership(['10.0.0.1', 'Org 1']))
      try {
        await geoRsuQuery({ visibleIps: ['10.0.0.5'] })(dispatch, getState, undefined)
        expect(toastError).toHaveBeenCalledWith('No RSUs in the selected area match the current filters.', {
          id: 'rsu-geometry-empty',
        })
      } finally {
        api.mockRestore()
      }
    })

    it('rejects and tells the user when RSU ownership cannot be verified', async () => {
      const api = jest.spyOn(RsuApi, 'postRsuGeo').mockResolvedValue({ status: 200, body: ['10.0.0.1'] } as any)
      const { dispatch, getState, unsubscribe } = setup(() => Promise.reject(new Error('boom')))
      try {
        const result = await geoRsuQuery({})(dispatch, getState, undefined)
        expect(result.type).toBe('config/geoRsuQuery/rejected')
        expect(result.payload).toBe('Failed to verify RSU ownership')
        expect(unsubscribe).toHaveBeenCalled()
        expect(toastError).toHaveBeenCalledWith('Failed to verify RSU ownership', { id: 'rsu-geometry-error' })
      } finally {
        api.mockRestore()
      }
    })

    it('tells the user when no RSUs in the area are owned by the organization', async () => {
      const api = jest.spyOn(RsuApi, 'postRsuGeo').mockResolvedValue({ status: 200, body: ['10.0.0.2'] } as any)
      const { dispatch, getState } = setup(ownership(['10.0.0.2', 'Org 2']))
      try {
        const result = await geoRsuQuery({})(dispatch, getState, undefined)
        expect((result.payload as any).body).toEqual([])
        expect(toastError).toHaveBeenCalledWith('No RSUs owned by your organization were found in the selected area.', {
          id: 'rsu-geometry-empty',
        })
      } finally {
        api.mockRestore()
      }
    })

    it('reports a failed area query', async () => {
      const api = jest.spyOn(RsuApi, 'postRsuGeo').mockResolvedValue({ status: 500, message: 'boom' } as any)
      const { dispatch, getState } = setup(ownership())
      try {
        const result = await geoRsuQuery({})(dispatch, getState, undefined)
        expect(result.type).toBe('config/geoRsuQuery/rejected')
        expect(toastError).toHaveBeenCalledWith('boom', { id: 'rsu-geometry-error' })
      } finally {
        api.mockRestore()
      }
    })

    it('returns every RSU in the area for a super user without checking ownership', async () => {
      const api = jest
        .spyOn(RsuApi, 'postRsuGeo')
        .mockResolvedValue({ status: 200, body: ['10.0.0.1', '10.0.0.2'] } as any)
      const { dispatch, getState } = setup(() => Promise.reject(new Error('should not be called')), true)
      try {
        const result = await geoRsuQuery({})(dispatch, getState, undefined)
        expect(result.type).toBe('config/geoRsuQuery/fulfilled')
        expect((result.payload as any).body).toEqual(['10.0.0.1', '10.0.0.2'])
        expect((result.payload as any).excluded).toEqual([])
        expect(dispatch.mock.calls.some(([action]) => typeof action === 'function')).toBe(false)
      } finally {
        api.mockRestore()
      }
    })

    it('does not mention ownership to a super user when the area is empty', async () => {
      const api = jest.spyOn(RsuApi, 'postRsuGeo').mockResolvedValue({ status: 200, body: [] } as any)
      const { dispatch, getState } = setup(ownership(), true)
      try {
        await geoRsuQuery({})(dispatch, getState, undefined)
        expect(toastError).toHaveBeenCalledWith('No RSUs found in the selected area.', { id: 'rsu-geometry-empty' })
      } finally {
        api.mockRestore()
      }
    })
  })

  describe('rebootRsu', () => {
    it('awaits acceptance from the Intersection API', async () => {
      const dispatch = jest.fn()
      const getState = jest.fn().mockReturnValue({
        user: { value: { authLoginData: { token: 'token' }, organization: { name: 'Org 1' } } },
      })
      let finish: (value: { requestId: string; status: 'ACCEPTED' }) => void
      const api = jest.spyOn(RsuRebootApi, 'reboot').mockImplementation(
        () => new Promise((resolve) => {
          finish = resolve
        })
      )
      try {
        const promise = rebootRsu('192.0.2.10')(dispatch, getState, undefined)
        expect(dispatch).toHaveBeenCalledTimes(1)
        expect(api).toHaveBeenCalledWith('token', 'Org 1', '192.0.2.10')
        finish({ requestId: 'test-request', status: 'ACCEPTED' })
        const result = await promise
        expect(result.type).toBe('config/rebootRsu/fulfilled')
        expect(result.payload).toEqual({ rsuIp: '192.0.2.10', requestId: 'test-request', status: 'ACCEPTED' })
      } finally {
        api.mockRestore()
      }
    })

    it('rejects failed admission rather than showing success', async () => {
      const api = jest.spyOn(RsuRebootApi, 'reboot').mockRejectedValue(new Error('Reboot capacity is busy'))
      try {
        const result = await rebootRsu('192.0.2.10')(jest.fn(), () => ({
          user: { value: { authLoginData: { token: 'token' }, organization: { name: 'Org 1' } } },
        }) as RootState, undefined)
        expect(result.type).toBe('config/rebootRsu/rejected')
      } finally {
        api.mockRestore()
      }
    })

    it('rejects a missing target without sending a reboot request', async () => {
      const api = jest.spyOn(RsuRebootApi, 'reboot')
      try {
        const result = await rebootRsu('')(jest.fn(), () => ({
          user: { value: { authLoginData: { token: 'token' }, organization: { name: 'Org 1' } } },
        }) as RootState, undefined)
        expect(result.type).toBe('config/rebootRsu/rejected')
        expect(api).not.toHaveBeenCalled()
      } finally {
        api.mockRestore()
      }
    })

    it('Updates the state correctly pending', async () => {
      const loading = true
      const rebootChangeSuccess = false
      const state = reducer(initialState, {
        type: 'config/rebootRsu/pending',
      })
      expect(state).toEqual({ loading, value: { ...initialState.value, rebootChangeSuccess } })
    })

    it('Updates the state correctly fulfilled', () => {
      const state = reducer(initialState, {
        type: 'config/rebootRsu/fulfilled',
        payload: { rsuIp: '192.0.2.10', requestId: 'test-request', status: 'ACCEPTED' },
      })
      expect(state).toEqual({
        loading: false,
        value: { ...initialState.value, rebootChangeSuccess: true, rebootRequestedIp: '192.0.2.10' },
      })
    })

    it('Updates the state correctly rejected', async () => {
      const loading = false
      const rebootChangeSuccess = false
      const state = reducer(initialState, {
        type: 'config/rebootRsu/rejected',
      })
      expect(state).toEqual({ loading, value: { ...initialState.value, rebootChangeSuccess } })
    })
  })

  describe('checkFirmwareUpgrade', () => {
    it('returns and calls the api correctly', async () => {
      const dispatch = jest.fn()
      const getState = jest.fn().mockReturnValue({
        user: {
          value: {
            authLoginData: { token: 'token' },
            organization: { name: 'Org 1' },
          },
        },
      })
      RsuFirmwareApi.postRsuUpgradeData = jest.fn().mockReturnValue({
        status: 200,
        body: {
          upgrade_available: true,
          upgrade_id: 42,
          upgrade_name: 'RSU Firmware v2.0',
          upgrade_version: '2.0',
        },
      })

      const arg = ['1.2.3.4']

      const action = checkFirmwareUpgrade(arg)

      const resp = await action(dispatch, getState, undefined)
      expect(RsuFirmwareApi.postRsuUpgradeData).toHaveBeenCalledWith(
        'token',
        {
          rsu_ip: arg[0],
          args: {},
        },
        '/check'
      )
      expect(resp.payload).toEqual({ firmwareUpgradeAvailable: true, firmwareUpgradeName: 'RSU Firmware v2.0' })
    })

    it('rejects when multiple RSUs are provided', async () => {
      const dispatch = jest.fn()
      const getState = jest.fn().mockReturnValue({
        user: {
          value: {
            authLoginData: { token: 'token' },
            organization: { name: 'Org 1' },
          },
        },
      })
      RsuFirmwareApi.postRsuUpgradeData = jest.fn()

      const action = checkFirmwareUpgrade(['1.2.3.4', '5.6.7.8'])
      const resp = await action(dispatch, getState, undefined)

      expect(resp.type).toBe('config/checkFirmwareUpgrade/rejected')
      expect(resp.payload).toBe('Firmware upgrade availability check requires exactly one RSU')
      expect(RsuFirmwareApi.postRsuUpgradeData).not.toHaveBeenCalled()
    })

    it('Updates the state correctly pending', async () => {
      const loading = true
      const firmwareUpgradeAvailable = false
      const firmwareUpgradeName = ''
      const firmwareUpgradeErr = false
      const state = reducer(initialState, {
        type: 'config/checkFirmwareUpgrade/pending',
      })
      expect(state).toEqual({
        loading,
        value: { ...initialState.value, firmwareUpgradeAvailable, firmwareUpgradeName, firmwareUpgradeErr },
      })
    })

    it('Updates the state correctly fulfilled', async () => {
      const loading = false
      const firmwareUpgradeAvailable = false
      const firmwareUpgradeName = ''
      const firmwareUpgradeMsg = 'Firmware is up to date!'
      const state = reducer(initialState, {
        type: 'config/checkFirmwareUpgrade/fulfilled',
        payload: { firmwareUpgradeAvailable, firmwareUpgradeName },
      })
      expect(state).toEqual({
        loading,
        value: { ...initialState.value, firmwareUpgradeAvailable, firmwareUpgradeName, firmwareUpgradeMsg },
      })
    })

    it('Updates the state correctly rejected', async () => {
      const loading = false
      const firmwareUpgradeAvailable = false
      const firmwareUpgradeName = ''
      const firmwareUpgradeMsg = 'An error occurred while checking for an upgrade'
      const firmwareUpgradeErr = true
      const state = reducer(initialState, {
        type: 'config/checkFirmwareUpgrade/rejected',
      })
      expect(state).toEqual({
        loading,
        value: {
          ...initialState.value,
          firmwareUpgradeAvailable,
          firmwareUpgradeName,
          firmwareUpgradeMsg,
          firmwareUpgradeErr,
        },
      })
    })

    it('handles 404 EntityNotFoundException from backend (RSU not found)', async () => {
      const dispatch = jest.fn()
      const getState = jest.fn().mockReturnValue({
        user: {
          value: {
            authLoginData: { token: 'token' },
            organization: { name: 'Org 1' },
          },
        },
      })
      RsuFirmwareApi.postRsuUpgradeData = jest.fn().mockReturnValue({
        __isErrorResponse: true,
        status: 404,
        body: {
          detail: 'Provided RSU IP does not have complete RSU data: 1.2.3.4',
        },
        message: 'Provided RSU IP does not have complete RSU data: 1.2.3.4',
      })

      const arg = ['1.2.3.4']
      const action = checkFirmwareUpgrade(arg)
      const resp = await action(dispatch, getState, undefined)

      expect(resp.type).toBe('config/checkFirmwareUpgrade/rejected')
      expect(resp.payload).toBe('Provided RSU IP does not have complete RSU data: 1.2.3.4')
    })

    it('handles 409 FirmwareUpgradeUnavailableException from backend (already up to date)', async () => {
      const dispatch = jest.fn()
      const getState = jest.fn().mockReturnValue({
        user: {
          value: {
            authLoginData: { token: 'token' },
            organization: { name: 'Org 1' },
          },
        },
      })
      RsuFirmwareApi.postRsuUpgradeData = jest.fn().mockReturnValue({
        __isErrorResponse: true,
        status: 409,
        body: {
          detail: "Requested RSU '1.2.3.4' is already up to date with the latest firmware",
        },
        message: "Requested RSU '1.2.3.4' is already up to date with the latest firmware",
      })

      const arg = ['1.2.3.4']
      const action = checkFirmwareUpgrade(arg)
      const resp = await action(dispatch, getState, undefined)

      expect(resp.type).toBe('config/checkFirmwareUpgrade/rejected')
      expect(resp.payload).toBe("Requested RSU '1.2.3.4' is already up to date with the latest firmware")
    })
  })

  describe('startFirmwareUpgrade', () => {
    it('returns and calls the api correctly', async () => {
      const dispatch = jest.fn()
      const getState = jest.fn().mockReturnValue({
        user: {
          value: {
            authLoginData: { token: 'token' },
            organization: { name: 'Org 1' },
          },
        },
      })
      RsuFirmwareApi.postRsuUpgradeData = jest.fn().mockReturnValue({
        status: 200,
        body: {
          '1.2.3.4': {
            code: 200,
            data: {
              message: 'started',
            },
          },
        },
      })

      const arg = ['1.2.3.4']

      const action = startFirmwareUpgrade(arg)

      const resp = await action(dispatch, getState, undefined)
      expect(RsuFirmwareApi.postRsuUpgradeData).toHaveBeenCalledWith(
        'token',
        {
          rsu_ips: arg,
          args: {},
        },
        ''
      )
      expect(resp.payload).toEqual({ message: 'Firmware upgrade started successfully.', statusCode: 200,
        results: [{ ip: '1.2.3.4', success: true, detail: 'Upgrade start accepted' }] })
    })

    it('returns a concise single-rsu failure message', async () => {
      const dispatch = jest.fn()
      const getState = jest.fn().mockReturnValue({
        user: {
          value: {
            authLoginData: { token: 'token' },
            organization: { name: 'Org 1' },
          },
        },
      })
      RsuFirmwareApi.postRsuUpgradeData = jest.fn().mockReturnValue({
        status: 200,
        body: {
          '1.2.3.4': {
            code: 500,
            data: 'device is unreachable',
          },
        },
      })

      const arg = ['1.2.3.4']
      const action = startFirmwareUpgrade(arg)
      const resp = await action(dispatch, getState, undefined)

      expect(resp.payload).toEqual({ message: 'Firmware upgrade failed to start.', statusCode: 500,
        results: [{ ip: '1.2.3.4', success: false, detail: 'device is unreachable' }] })
    })

    it('returns an informational message when a single RSU is already up to date', async () => {
      const dispatch = jest.fn()
      const getState = jest.fn().mockReturnValue({
        user: {
          value: {
            authLoginData: { token: 'token' },
            organization: { name: 'Org 1' },
          },
        },
      })
      RsuFirmwareApi.postRsuUpgradeData = jest.fn().mockReturnValue({
        status: 200,
        body: {
          '1.2.3.4': {
            code: 409,
            data: "Requested RSU '1.2.3.4' is already up to date with the latest firmware",
          },
        },
      })

      const arg = ['1.2.3.4']
      const action = startFirmwareUpgrade(arg)
      const resp = await action(dispatch, getState, undefined)

      expect(resp.payload).toEqual({ message: 'Selected RSU is already up to date.', statusCode: 200,
        results: [{ ip: '1.2.3.4', success: true, detail: 'Already up to date' }] })
    })

    it('excludes up-to-date RSUs from multi-rsu failed list', async () => {
      const dispatch = jest.fn()
      const getState = jest.fn().mockReturnValue({
        user: {
          value: {
            authLoginData: { token: 'token' },
            organization: { name: 'Org 1' },
          },
        },
      })

      const arg = ['10.0.0.78', '10.0.0.79', '10.0.0.80']
      RsuFirmwareApi.postRsuUpgradeData = jest.fn().mockReturnValue({
        status: 200,
        body: {
          '10.0.0.78': {
            code: 409,
            data: "Requested RSU '10.0.0.78' is already up to date with the latest firmware",
          },
          '10.0.0.79': {
            code: 200,
            data: { message: 'started' },
          },
          '10.0.0.80': {
            code: 500,
            data: 'device unreachable',
          },
        },
      })

      const action = startFirmwareUpgrade(arg)
      const resp = await action(dispatch, getState, undefined)

      expect(resp.payload).toEqual({
        message: 'Firmware upgrade started for 1 RSUs. 1 RSUs already up to date. Failed: 10.0.0.80',
        statusCode: 500,
        results: [
          { ip: '10.0.0.78', success: true, detail: 'Already up to date' },
          { ip: '10.0.0.79', success: true, detail: 'Upgrade start accepted' },
          { ip: '10.0.0.80', success: false, detail: 'device unreachable' },
        ],
      })
    })

    it('Updates the state correctly pending', async () => {
      const loading = true
      const firmwareUpgradeErr = false
      const state = reducer(initialState, {
        type: 'config/startFirmwareUpgrade/pending',
      })
      expect(state).toEqual({
        loading,
        value: { ...initialState.value, firmwareUpgradeErr },
      })
    })

    it('Updates the state correctly fulfilled', async () => {
      const loading = false
      const firmwareUpgradeAvailable = false
      const firmwareUpgradeName = ''
      const firmwareUpgradeMsg = 'Firmware is up to date!'
      const firmwareUpgradeErr = false
      const statusCode = 201
      const state = reducer(initialState, {
        type: 'config/startFirmwareUpgrade/fulfilled',
        payload: { message: firmwareUpgradeMsg, statusCode },
      })
      expect(state).toEqual({
        loading,
        value: {
          ...initialState.value,
          firmwareUpgradeAvailable,
          firmwareUpgradeName,
          firmwareUpgradeMsg,
          firmwareUpgradeErr,
        },
      })
    })

    it('Updates the state correctly rejected', async () => {
      const loading = false
      const firmwareUpgradeAvailable = false
      const firmwareUpgradeName = ''
      const firmwareUpgradeMsg = 'An error occurred while starting the firmware upgrade'
      const firmwareUpgradeErr = true
      const state = reducer(initialState, {
        type: 'config/startFirmwareUpgrade/rejected',
      })
      expect(state).toEqual({
        loading,
        value: {
          ...initialState.value,
          firmwareUpgradeAvailable,
          firmwareUpgradeName,
          firmwareUpgradeMsg,
          firmwareUpgradeErr,
        },
      })
    })

    it('handles 404 per-RSU result from backend (RSU not found)', async () => {
      const dispatch = jest.fn()
      const getState = jest.fn().mockReturnValue({
        user: {
          value: {
            authLoginData: { token: 'token' },
            organization: { name: 'Org 1' },
          },
        },
      })
      RsuFirmwareApi.postRsuUpgradeData = jest.fn().mockReturnValue({
        status: 200,
        body: {
          '1.2.3.4': {
            code: 404,
            data: 'Provided RSU IP does not have complete RSU data: 1.2.3.4',
          },
        },
      })

      const arg = ['1.2.3.4']
      const action = startFirmwareUpgrade(arg)
      const resp = await action(dispatch, getState, undefined)

      expect(resp.type).toBe('config/startFirmwareUpgrade/fulfilled')
      expect(resp.payload).toEqual({ message: 'Firmware upgrade failed to start.', statusCode: 404,
        results: [{ ip: '1.2.3.4', success: false, detail: 'Provided RSU IP does not have complete RSU data: 1.2.3.4' }] })
    })

    it('handles 501 per-RSU result when firmware manager is not supported', async () => {
      const dispatch = jest.fn()
      const getState = jest.fn().mockReturnValue({
        user: {
          value: {
            authLoginData: { token: 'token' },
            organization: { name: 'Org 1' },
          },
        },
      })
      RsuFirmwareApi.postRsuUpgradeData = jest.fn().mockReturnValue({
        status: 200,
        body: {
          '1.2.3.4': {
            code: 501,
            data: 'The firmware manager is not supported for this CV Manager deployment',
          },
        },
      })

      const arg = ['1.2.3.4']
      const action = startFirmwareUpgrade(arg)
      const resp = await action(dispatch, getState, undefined)

      expect(resp.type).toBe('config/startFirmwareUpgrade/fulfilled')
      expect(resp.payload).toEqual({ message: 'Firmware upgrade failed to start.', statusCode: 501,
        results: [{ ip: '1.2.3.4', success: false, detail: 'The firmware manager is not supported for this CV Manager deployment' }] })
    })

    it('handles multi-rsu response with mixed success and error codes', async () => {
      const dispatch = jest.fn()
      const getState = jest.fn().mockReturnValue({
        user: {
          value: {
            authLoginData: { token: 'token' },
            organization: { name: 'Org 1' },
          },
        },
      })
      RsuFirmwareApi.postRsuUpgradeData = jest.fn().mockReturnValue({
        status: 200,
        body: {
          '1.2.3.4': {
            code: 404,
            data: 'Provided RSU IP does not have complete RSU data',
          },
          '2.3.4.5': {
            code: 200,
            data: { message: 'started' },
          },
          '3.4.5.6': {
            code: 409,
            data: "Requested RSU '3.4.5.6' is already up to date with the latest firmware",
          },
        },
      })

      const arg = ['1.2.3.4', '2.3.4.5', '3.4.5.6']
      const action = startFirmwareUpgrade(arg)
      const resp = await action(dispatch, getState, undefined)

      expect(resp.type).toBe('config/startFirmwareUpgrade/fulfilled')
      const payload = resp.payload as { statusCode: number; message: string }
      expect(payload.statusCode).toBe(404)
      expect(payload.message).toContain('Firmware upgrade started for 1 RSUs')
      expect(payload.message).toContain('1 RSUs already up to date')
      expect(payload.message).toContain('Failed: 1.2.3.4')
    })
  })
})

describe('reducers', () => {
  const initialState = {
    loading: null,
    value: {
      msgFwdConfig: null,
      errorState: null,
      changeSuccess: false,
      rebootChangeSuccess: false,
      rebootRequestedIp: undefined,
      firmwareUpgradeAvailable: false,
      firmwareUpgradeName: '',
      firmwareUpgradeMsg: '',
      firmwareUpgradeErr: false,
      destIp: '',
      snmpMsgType: 'bsm',
      includeSecurityHeader: false,
      addConfigPoint: false,
      configCoordinates: null,
      configList: null,
    },
  } as RootState['config']

  it('reducer displays 404 EntityNotFoundException error from check thunk', async () => {
    const errorMsg = 'Provided RSU IP does not have complete RSU data: 1.2.3.4'
    const state = reducer(initialState, {
      type: 'config/checkFirmwareUpgrade/rejected',
      payload: errorMsg,
    })
    expect(state.value.firmwareUpgradeErr).toBe(true)
    expect(state.value.firmwareUpgradeMsg).toBe(errorMsg)
  })

  it('reducer displays 409 FirmwareUpgradeUnavailableException error from check thunk', async () => {
    const errorMsg = "Requested RSU '1.2.3.4' is already up to date with the latest firmware"
    const state = reducer(initialState, {
      type: 'config/checkFirmwareUpgrade/rejected',
      payload: errorMsg,
    })
    expect(state.value.firmwareUpgradeErr).toBe(true)
    expect(state.value.firmwareUpgradeMsg).toBe(errorMsg)
  })

  it('reducer displays 404 per-RSU error from a fulfilled start thunk', async () => {
    const errorMsg = 'Firmware upgrade failed to start.'
    const state = reducer(initialState, {
      type: 'config/startFirmwareUpgrade/fulfilled',
      payload: { message: errorMsg, statusCode: 404 },
    })
    expect(state.value.firmwareUpgradeErr).toBe(true)
    expect(state.value.firmwareUpgradeMsg).toBe(errorMsg)
  })

  it('reducer displays 501 per-RSU error from a fulfilled start thunk', async () => {
    const errorMsg = 'Firmware upgrade failed to start.'
    const state = reducer(initialState, {
      type: 'config/startFirmwareUpgrade/fulfilled',
      payload: { message: errorMsg, statusCode: 501 },
    })
    expect(state.value.firmwareUpgradeErr).toBe(true)
    expect(state.value.firmwareUpgradeMsg).toBe(errorMsg)
  })

  it('setDestIp reducer updates state correctly', async () => {
    const destIp = 'updated'
    expect(reducer(initialState, setDestIp(destIp))).toEqual({
      ...initialState,
      value: { ...initialState.value, destIp },
    })
  })

  it('setMsgType reducer updates state correctly', async () => {
    const snmpMsgType = 'updated'
    expect(reducer(initialState, setMsgType(snmpMsgType))).toEqual({
      ...initialState,
      value: { ...initialState.value, snmpMsgType },
    })
  })

  it('toggleConfigPointSelect reducer updates state correctly', async () => {
    const addConfigPoint = initialState.value.addConfigPoint
    expect(reducer(initialState, toggleConfigPointSelect())).toEqual({
      ...initialState,
      value: { ...initialState.value, addConfigPoint: !addConfigPoint },
    })
  })
})

it('ignores late cached and live replies after another forwarding read starts', () => {
  const first = reducer(undefined, getRsuMsgConfigsFromRsu.pending('old', '192.0.2.1'))
  const current = reducer(first, getCachedSnmpFwdConfigsFromDatabase.pending('new', '192.0.2.2'))
  const late = reducer(
    current,
    getRsuMsgConfigsFromRsu.fulfilled({ msgFwdConfig: { 1: {} } as any, errorState: '' }, 'old', '192.0.2.1')
  )
  expect(late).toEqual(current)
  const failed = reducer(current, getRsuMsgConfigsFromRsu.rejected(new Error('offline'), 'old', '192.0.2.1'))
  expect(failed).toEqual(current)
  const done = reducer(
    current,
    getCachedSnmpFwdConfigsFromDatabase.fulfilled({ msgFwdConfig: {}, errorState: '' }, 'new', '192.0.2.2')
  )
  expect(done.loading).toBe(false)
  expect(done.value.msgFwdConfigType).toBe('database')
})

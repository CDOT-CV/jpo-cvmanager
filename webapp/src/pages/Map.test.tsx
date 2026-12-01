import { render, screen, fireEvent } from '@testing-library/react'
import { beforeEach, vi } from 'vitest'
import RsuApi from '../apis/rsu-api'
import Map from './Map'
import { Provider } from 'react-redux'
import { ThemeProvider } from '@mui/material'
import { testTheme } from '../styles'
import { setupStore } from '../store'
import { replaceChaoticIds } from '../utils/test-utils'

beforeEach(() => {
  vi.spyOn(RsuApi, 'getRsuInfo').mockResolvedValue({ rsuList: [] })
  vi.spyOn(RsuApi, 'getWzdxData').mockResolvedValue({ features: [] } as any)
})

it('snapshot bsmCoordinates wzdx', () => {
  const initialState = {
    menu: {
      value: {
        countsMsgType: 'BSM',
        countsStartDate: new Date(2024, 3, 9),
        countsEndDate: new Date(2024, 3, 10),
      },
    },
    rsu: {
      loading: false,
      value: {
        rsuCounts: {},
        mapList: [],
        geoMsgData: [],
        geoMsgStart: '2023-05-10T03:24:00',
        geoMsgEnd: '2023-05-10T03:25:00',
        geoMsgCoordinates: [
          [-104.9903, 39.7392],
          [-104.9904, 39.7393],
          [-104.9905, 39.7391],
        ],
      },
    },
    wzdx: {
      loading: false,
      value: {
        features: [
          {
            properties: {
              core_details: {
                road_names: ['road_name_1'],
                direction: 'direction',
                description: 'description',
              },
              vehicle_impact: 'vehicle_impact',
              workers_present: 'workers_present',
              start_date: 'start_date',
              end_date: 'end_date',
            },
            geometry: {
              coordinates: [
                [-104.9903, 39.7392],
                [-104.9908, 39.7398],
                [-104.9909, 39.7399],
              ],
            },
          },
        ],
      },
    },
    user: { value: { authLoginData: { token: 'testToken' } } },
  }
  const { container } = render(
    <ThemeProvider theme={testTheme}>
      <Provider store={setupStore(initialState)}>
        <Map />
      </Provider>
    </ThemeProvider>
  )

  const rsuCheckbox = screen.getByRole('checkbox', { name: 'RSU Viewer' })
  const heatmapCheckbox = screen.getByRole('checkbox', { name: 'Heatmap' })
  const wzdxCheckbox = screen.getByRole('checkbox', { name: 'WZDx Viewer' })

  fireEvent.click(screen.getByText('RSU Viewer'))
  fireEvent.click(screen.getByText('Heatmap'))
  fireEvent.click(screen.getByText('WZDx Viewer'))

  expect(rsuCheckbox).not.toBeChecked()
  expect(heatmapCheckbox).toBeChecked()
  expect(wzdxCheckbox).toBeChecked()

  expect(replaceChaoticIds(container)).toMatchSnapshot()
})

it('snapshot bsmData clicked', () => {
  const initialState = {
    rsu: {
      value: {
        bsmCoordinates: [],
        rsuCounts: {},
        mapList: [],
        rsuData: [],
        bsmStart: '2023-05-10T03:24:00',
        bsmFilterStep: 60, // 1 hour
        bsmFilterOffset: 24 * 4, // 4 days
        bsmData: [
          {
            properties: {
              time: new Date('2023-05-12T03:24:00'),
            },
          },
          {
            properties: {
              time: new Date('2023-05-17T03:24:00'),
            },
          },
        ],
      },
    },
    config: {
      value: {
        configCoordinates: [],
        configList: ['1.1.1.1', '2.2.2.2', '3.3.3.3'],
        addConfigPoint: false,
      },
    },
    wzdx: {
      loading: false,
      value: null,
    },
    user: { value: { authLoginData: { token: 'testToken' } } },
  }
  const { container } = render(
    <ThemeProvider theme={testTheme}>
      <Provider store={setupStore(initialState)}>
        <Map />
      </Provider>
    </ThemeProvider>
  )

  expect(replaceChaoticIds(container)).toMatchSnapshot()
})

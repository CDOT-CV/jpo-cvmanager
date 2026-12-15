import { useMemo } from 'react'
import type { RsuInfo } from '../../models/RsuApi'
import { getOnlineStatus, getScmsStatus, type OnlineStatus, type ScmsStatus } from '../../utils/rsu-status'

export const attentionGroups = [
  { id: 'offline', label: 'Offline', matches: (online: OnlineStatus) => online === 'offline' },
  { id: 'unstable', label: 'Unstable', matches: (online: OnlineStatus) => online === 'unstable' },
  {
    id: 'certificate',
    label: 'SCMS Unhealthy',
    matches: (_online: OnlineStatus, scms: ScmsStatus) => scms === 'unhealthy',
  },
  {
    id: 'unknown',
    label: 'Unknown',
    matches: (online: OnlineStatus, scms: ScmsStatus) => online === 'unknown' || scms === 'unknown',
  },
] as const

export type FleetFilters = {
  search: string
  vendor: string
  attention: '' | typeof attentionGroups[number]['id']
}

export const emptyFleetFilters: FleetFilters = { search: '', vendor: '', attention: '' }

export const hasActiveFleetFilters = ({ search, vendor, attention }: FleetFilters) =>
  Boolean(search.trim() || vendor || attention)

const normalizeSearch = (text: string) => text.toLowerCase().replaceAll('-', '')

export const useFleetDevices = (
  rsuData: RsuInfo[] | undefined,
  filters: FleetFilters,
  onlineQuery: Parameters<typeof getOnlineStatus>[1],
  scmsQuery: Parameters<typeof getScmsStatus>[1]
) => {
  return useMemo(() => {
    const rsus = rsuData ?? []
    const devices = rsus.map((rsu) => {
      const ip = rsu.properties.ipv4_address
      return { rsu, online: getOnlineStatus(ip, onlineQuery), scms: getScmsStatus(ip, scmsQuery) }
    })

    const mileposts: number[] = []
    const search = filters.search.replace(/\b(?:milepost|mile)\s+(\d+(?:\.\d+)?)(?=\s|$)/gi, (_, value: string) => {
      mileposts.push(Number(value))
      return ' '
    })
    const terms = normalizeSearch(search).trim().split(/\s+/).filter(Boolean)
    const candidates = devices.filter(({ rsu: { properties } }) => {
      if (filters.vendor && properties.manufacturer_name !== filters.vendor) return false
      if (mileposts.some((milepost) => properties.milepost == null || Number(properties.milepost) !== milepost)) return false

      const searchable = normalizeSearch(
        [properties.ipv4_address, properties.primary_route, properties.milepost].join(' ')
      )
      return terms.every((term) => searchable.includes(term))
    })

    const matches = (group: typeof attentionGroups[number], device: typeof devices[number]) =>
      group.matches(device.online, device.scms)
    const selected = attentionGroups.find(({ id }) => id === filters.attention)

    return {
      devices,
      visibleDevices: selected ? candidates.filter((device) => matches(selected, device)) : candidates,
      counts: attentionGroups.map((group) => ({
        ...group,
        count: candidates.filter((device) => matches(group, device)).length,
      })),
      vendors: [...new Set(rsus.map(({ properties }) => properties.manufacturer_name).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b)),
    }
  }, [rsuData, filters, onlineQuery, scmsQuery])
}

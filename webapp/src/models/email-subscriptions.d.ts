export type EmailUnsubscribeUpdateRequest = {
  subscriptions: EmailSubscription[]
  email: string
}

export type EmailUnsubscribeGetResponse = {
  subscriptions: EmailSubscription[]
  email: string
}

export type EmailSubscription = {
  category: string
  // Identifies the organization the subscription applies to; null for system-wide
  // email types, which are not set per organization
  organization_id: number | null
  // Organization name, for display only; null for system-wide email types
  organization: string | null
  description: string
  required_role: string
  immediate: boolean
  hourly: boolean
  daily: boolean
  weekly: boolean
  monthly: boolean
  supports_immediate: boolean
  supports_hourly: boolean
  supports_daily: boolean
  supports_weekly: boolean
  supports_monthly: boolean
}

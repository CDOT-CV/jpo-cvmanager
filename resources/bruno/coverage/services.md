# Intersection API - Services

| Method | Route | Request | Live test |
|---|---|---|---|
| POST | /emails/api-errors | [Send api error emails](../collection/Intersection%20API/Emails/Send%20api%20error%20emails.bru) | Pending |
| POST | /emails/firmware-upgrade-failures | [Send firmware upgrade failure emails](../collection/Intersection%20API/Emails/Send%20firmware%20upgrade%20failure%20emails.bru) | Pending |
| POST | /emails/message-counts | [Send message counts emails](../collection/Intersection%20API/Emails/Send%20message%20counts%20emails.bru) | Pending |
| POST | /emails/rsu-errors | [Send rsu error summary emails](../collection/Intersection%20API/Emails/Send%20rsu%20error%20summary%20emails.bru) | Pending |
| POST | /emails/support-requests | [Send support request emails](../collection/Intersection%20API/Emails/Send%20support%20request%20emails.bru) | Pending |
| GET | /organizations | [Get organizations](../collection/Intersection%20API/Organizations/Get%20organizations.bru) | Pending |
| PATCH | /organizations | [Modify organization](../collection/Intersection%20API/Organizations/Modify%20organization.bru) | Pending |
| GET | /organizations/rsus | [Get rsu ips by organization](../collection/Intersection%20API/Organizations/Get%20rsu%20ips%20by%20organization.bru) | Pending |
| GET | /organizations/rsus/available | [Get rsu ips not in organization](../collection/Intersection%20API/Organizations/Get%20rsu%20ips%20not%20in%20organization.bru) | Pending |
| GET | /organizations/rsus/{rsuIp} | [Get rsu organization assignments](../collection/Intersection%20API/Organizations/Get%20rsu%20organization%20assignments.bru) | Pending |
| GET | /organizations/users | [Get user emails by organization](../collection/Intersection%20API/Organizations/Get%20user%20emails%20by%20organization.bru) | Pending |
| GET | /organizations/users/available | [Get user emails not in organization](../collection/Intersection%20API/Organizations/Get%20user%20emails%20not%20in%20organization.bru) | Pending |
| GET | /organizations/users/{email} | [Get user organization assignments](../collection/Intersection%20API/Organizations/Get%20user%20organization%20assignments.bru) | Pending |
| DELETE | /organizations/{orgId} | [Delete organization](../collection/Intersection%20API/Organizations/Delete%20organization.bru) | Pending |
| GET | /reports/intersection | [List reports](../collection/Intersection%20API/Reports/List%20reports.bru) | Pending |
| GET | /reports/intersection/download | [Download report](../collection/Intersection%20API/Reports/Download%20report.bru) | Pending |
| GET | /reports/intersection/generate | [Generate report](../collection/Intersection%20API/Reports/Generate%20report.bru) | Pending |
| POST | /rsu-geo-msg-data | [Query](../collection/Intersection%20API/RSU%20Geo%20Msg%20Data/Query.bru) | Pending |
| GET | /timesync/utc-millis | [Get UTC milliseconds](../collection/Intersection%20API/Time%20Sync/Get%20UTC%20milliseconds.bru) | Pending |
| GET | /users | [Get users](../collection/Intersection%20API/Users/Get%20users.bru) | Pending |
| POST | /users | [Create user](../collection/Intersection%20API/Users/Create%20user.bru) | Pending |
| GET | /users/allowed-selections | [Get allowed selections](../collection/Intersection%20API/Users/Get%20allowed%20selections.bru) | Pending |
| DELETE | /users/batch | [Delete users](../collection/Intersection%20API/Users/Delete%20users.bru) | Pending |
| GET | /users/subscriptions/email-subscriptions | [Get email subscriptions 1](../collection/Intersection%20API/Users/Get%20email%20subscriptions%201.bru) | Pending |
| POST | /users/subscriptions/email-subscriptions | [Update email subscriptions 1](../collection/Intersection%20API/Users/Update%20email%20subscriptions%201.bru) | Pending |
| GET | /users/unsubscribe/email-subscriptions | [Get email subscriptions](../collection/Intersection%20API/Users/Get%20email%20subscriptions.bru) | Pending |
| POST | /users/unsubscribe/email-subscriptions | [Update email subscriptions](../collection/Intersection%20API/Users/Update%20email%20subscriptions.bru) | Pending |
| GET | /users/{email} | [Get single user](../collection/Intersection%20API/Users/Get%20single%20user.bru) | Pending |
| DELETE | /users/{email} | [Delete user](../collection/Intersection%20API/Users/Delete%20user.bru) | Pending |
| PATCH | /users/{email} | [Modify user](../collection/Intersection%20API/Users/Modify%20user.bru) | Pending |
| GET | /wzdx-feed | [Get wzdx feed](../collection/Intersection%20API/Wzdx%20Feed/Get%20wzdx%20feed.bru) | Pending |
| POST | /asn1/decoder/raw | [Decode BSM](../collection/Intersection%20API/ASN1/Decode%20BSM.bru) | Requires decoder |

# CV Manager requests

Open `collection` in Bruno and select **local**. Start the Intersection API and Keycloak
with the repository's local configuration. Adjust the API URL for a custom route prefix.
The collection Auth tab uses the webapp client and the seeded local account.
Bruno fetches and refreshes tokens automatically. Keep the defaults local and never
commit tokens or personal credentials.

From `collection`, run `npx @usebruno/cli@4.4.0 run --env local --tags smoke`.
Use a single request path with `run "Intersection API/...bru" --env local` for focused checks.
Avoid unfiltered runs. Requests can send email, change data or operate equipment.
Use disposable fixtures and simulated devices for those tests. Edit sample values directly
in each request. A 403 may indicate missing organization or role assignments.

## Intersection API coverage

The inventory covers 182 OpenAPI operations, a second RSU lookup and the
optional ASN.1 decoder. Pending means the request exists but still needs a
live run with suitable fixtures. The separate anonymous WZDx check uses
`--tags negative` and expects 403.

| Area | Requests |
| --- | ---: |
| [Users, organizations and supporting services](coverage/services.md) | 32 |
| [Administration and credentials](coverage/admin.md) | 35 |
| [Devices and intersections](coverage/devices.md) | 31 |
| [Conflict monitor events](coverage/events.md) | 40 |
| [Assessments and notifications](coverage/analytics.md) | 28 |
| [Traffic data](coverage/data.md) | 18 |

## Automated checks

The Intersection API Maven job exports the contract and checks for drift.
For live checks, configure the GitHub environment `bruno-test` with
`BRUNO_API_URL` and `BRUNO_KEYCLOAK_URL` pointing to a reachable test deployment
with the local seed account. Use HTTPS URLs without trailing slashes.
Run **Bruno smoke checks** from Actions on a trusted branch. Download the JUnit
report from the run. The workflow excludes device and destructive tags.

## Maintenance

1. [Identify changes](docs/detecting-changes.md).
2. [Add or update requests](docs/maintaining-requests.md).

For an addon, add a sibling service folder, a base URL in local, a separate snapshot
and a coverage page. Override inherited auth at the folder if the service uses a
different identity provider. For services without OpenAPI, reconcile routes manually.

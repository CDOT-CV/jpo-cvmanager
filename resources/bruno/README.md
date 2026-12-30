# CV Manager requests

Open `collection` in Bruno and select **local**. Start the Intersection API and Keycloak
with the repository's local configuration. Adjust the API URL for a custom route prefix.
The collection Auth tab uses the webapp client and the seeded local account.
Bruno fetches and refreshes tokens automatically. Keep the defaults local and never
commit tokens or personal credentials.

From `collection`, run `npx @usebruno/cli@4.4.0 run --env local --tags="smoke,negative"`.
The authenticated time check confirms that the UTC route is available, and the anonymous
request to the same route expects HTTP 401. The pair also runs with WZDx disabled.
Use a single request path with `run "Intersection API/...bru" --env local` for focused checks.
Avoid unfiltered runs. Requests can send email, change data or operate equipment.
Use disposable fixtures and simulated devices for those tests. Edit sample values directly
in each request. A 403 may indicate missing organization or role assignments.

## Maintenance

1. [Identify changes](docs/detecting-changes.md).
2. [Add or update requests](docs/maintaining-requests.md).

For an addon, add a sibling service folder, a base URL in local, a separate snapshot
and a coverage page. Override inherited auth at the folder if the service uses a
different identity provider. For services without OpenAPI, reconcile routes manually.

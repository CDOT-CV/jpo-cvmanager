# CV Manager requests

## Run a request in Bruno

Start the Intersection API and Keycloak with the repository's local configuration.

1. In the Bruno workspace overview, click **Open Collection** and select the
   repository's `resources/bruno/collection` folder.

   ![Bruno workspace overview with Open Collection highlighted](docs/images/bruno-open-collection.png)

2. Click **CV Manager** in the sidebar to open the collection settings. Open the
   environment menu in the upper right and choose **local**. The collection's
   **Auth** tab shows the OAuth 2.0 settings for the webapp client and seeded local
   account. Bruno fetches and refreshes tokens automatically. For a custom route
   prefix, include it in `intersectionApiUrl` in the local environment. Keep the
   defaults local and never commit tokens or personal credentials.

   ![CV Manager collection settings showing the Auth tab and the local environment in the environment menu](docs/images/bruno-environment-and-auth.png)

3. Expand **Intersection API → Time Sync**, open **Get UTC milliseconds**, and
   click **Send**. The response should show **200 OK** and an epoch timestamp in
   milliseconds.

   ![Get UTC milliseconds request with Send and the 200 OK response highlighted](docs/images/bruno-send-request.png)

## Run checks from the command line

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

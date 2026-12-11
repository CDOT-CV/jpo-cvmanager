# CV Manager API

The CV Manager API is a single application alternative to running all of the separate cloud functions as individual micro services. The Cloud Run function is triggered over HTTP just like a cloud function and performs all of the same features with optimized authentication and communication with the RSU REST API.

### Benefits:

- Reduces network hops when making calls to RSUs to 2 hops instead of 5
- Authentication and role assignment is integrated into a middleware script in the REST API
- Less technical overhead (Less duplicated code across functions and less deployments)

## Middleware

Before the Cloud Run CV Manager will allow an endpoint to be hit, the middleware function will run to first authorize the user credentials. This makes it so that the user must always be authorized to be able to run the cloud run endpoints with no exceptions. (Besides HTTP OPTIONS methods for CORS support)

The middleware makes the following assumptions:

- Users are unique based on their email
- Users are only assigned a single role

## Supported Endpoints

Expected headers for all endpoints:

- `"Content-Type": "application/json"`
- `"Authorization": "token"`

### <b>/rsuinfo</b> <b>(GET)</b>

Returns all basic data for RSUs in the GCP Cloud SQL database. It performs a basic select all query from a table named "RsuData" that is located in a database specified by the environments variables. Returns single JSON object.

### <b>/rsucounts</b> <b>(GET)</b>

Returns the message counts for a single, selected RSU from a BigQuery table. It performs a basic select query on a table specified by the environments variable. Returns single JSON object.

### <b>/rsu-map-info</b> <b>(GET)</b>

Returns the list of all ipv4 addresses with MAP message data in the PostgreSQL database when argument ip_list is true. Returns the MAP message geoJSON data for the RSU specified in the ip_address argument as a single JSON object when ip_list is false.

### <b>/rsu-geo-msg-data</b> <b>(POST, Java Intersection API)</b>

Processed BSM/PSM geospatial queries are now served by the Java Spring Boot Intersection API. The route is not registered by this Python service. See the [Intersection API endpoint and configuration documentation](../intersection-api/README.md#processed-rsu-geospatial-messages) for bearer-token authentication, request/response shape, feature flag, MongoDB settings, error responses, a smoke request, and rollback instructions.

## Deploying CV Manager Cloud Run REST API

1. Build docker image, tag it and push it to a GCP image repository (Container Registry)
   - `cd ~/RSU_Management/GCP_cloud_run/rsu_manager` (~ represents wherever you cloned the repository within your local machine)
   - `docker build .`
   - `docker image tag <image-id> <image-name>:<tag>`
   - `docker push <image-name>:<tag>`
2. Go to GCP Cloud Run and click "Create Service"
3. Configure the Cloud Run deployment container settings
   - Select container image (the one from step 1)
   - Set container port to 8080
   - CPU allocation setting is up to the user
   - 512MB is enough memory to run the application
4. Configure the Cloud Run deployment variables and secrets settings
   - The following environment variables are required to be set by environment variable or secret:

<b>Environment Variables:</b>

- CORS_DOMAIN: The CV Manager webapp domain that CORS will allow API responses to.
- INSTANCE_CONNECTION_NAME: The connection name for the Cloud SQL instance. (project-id:region:name)
- PG_DB_HOST: The database IP.
- PG_DB_PORT: The database port.
- PG_PG_DB_USER: The database user that will be used to authenticate the cloud function when it queries the database.
- PG_PG_DB_PASS: The database user's password that will be used to authenticate the cloud function.
- MONGO_DB_URI: URI for the MongoDB connection used by the remaining Python RSU-count query. The geospatial BSM/PSM query uses the Java Intersection API MongoDB client.
- MONGO_DB_NAME: Database name for RSU counts.
- KEYCLOAK_ENDPOINT: Keycloak base URL to send requests to. Reference the sample.env for the URL formatting.
- KEYCLOAK_REALM: Keycloak Realm name.
- KEYCLOAK_API_CLIENT_ID: Keycloak API client name.
- KEYCLOAK_API_CLIENT_SECRET_KEY: Keycloak API secret for the given client name.
- LOGGING_LEVEL: The level of which the application will log. (DEBUG, INFO, WARNING, ERROR)
- CSM_EMAIL_TO_SEND_FROM: Origin email address for the API.
- CSM_EMAIL_APP_USERNAME: Username for the SMTP server.
- CSM_EMAIL_APP_PASSWORD: Password for the SMTP server.
- CSM_TARGET_SMTP_SERVER_ADDRESS: Destination SMTP server address.
- CSM_TARGET_SMTP_SERVER_PORT: Destination SMTP server port.
- WZDX_ENDPOINT: WZDX datafeed enpoint.
- WZDX_API_KEY: API key for the WZDX datafeed.
- TIMEZONE: Timezone to be used for the API.

1. Configure the Cloud Run deployment connections settings
   - The application assumes there is a Cloud SQL DB, select the DB under "Cloud SQL connections". Ensure the environment variables match the selected DB.
   - The application makes requests to the automated RSU REST API located in K8s. If this is in a VPC, configure the proper VPC connector. Route only requests to private IPs.
2. Configure the Cloud Run deployment security settings
   - Ensure a service account has been selected that has:
     - Cloud SQL Client permissions
     - VPC Connector permissions
     - BigQuery access permissions
3. Deploy and utilize the assigned endpoint in the CV Manager React application's environment variables

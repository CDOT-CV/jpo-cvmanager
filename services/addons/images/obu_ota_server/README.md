# OBU OTA Server

## Table of Contents

- [OBU OTA Server](#obu-ota-server)
  - [Table of Contents](#table-of-contents)
  - [About ](#about-)
  - [OBU OTA deployment](#obu-ota-deployment)
    - [How an OBU updates](#how-an-obu-updates)
    - [RSU requirements](#rsu-requirements)
    - [OBU requirements](#obu-requirements)
    - [Publishing a release](#publishing-a-release)
    - [Local firmware files](#local-firmware-files)
    - [Upgrading a server that served a firmware folder](#upgrading-a-server-that-served-a-firmware-folder)
    - [Supported OBU manufacturers](#supported-obu-manufacturers)
  - [Requirements ](#requirements-)
    - [Common required variables ](#common-required-variables-)
    - [GCP required variables ](#gcp-required-variables-)
    - [Local Required variables ](#local-required-variables-)

## About <a name = "about"></a>

This microservice offers OBU firmware to OBUs for over-the-air (OTA) updates. Admins upload and publish the firmware in CV Manager, under **Firmware > OBU Firmware**. An OBU requests a manifest of the published firmware, then downloads the file it chooses.

Only published OBU firmware is listed or served. The server reads it from the CV Manager PostgreSQL database on every request, so publishing and unpublishing take effect immediately and need no restart. Files come from:

- **Cloud storage:** firmware uploaded with CV Manager. The server downloads the exact version CV Manager verified, from the bucket recorded with it, and keeps it in `FIRMWARE_CACHE_DIR` until it is unpublished.
- **The local firmware folder:** files mounted at `/firmwares`. See [Local firmware files](#local-firmware-files).

With Docker Compose the server runs behind an NGINX proxy that can add TLS. In Kubernetes, an ingress resource handles TLS.

Available REST endpoints:

- / [ **GET** ]
  - Used as a health check path for K8 deployment. This path is not secured with basic authentication
- /firmwares/commsignia [ **GET** ]
  - Secured with basic authentication.
  - Firmware file names must follow `<variant>-<rw|ro>[-secureboot]-<release>.tar.sig` and be at most 128 characters, using only letters, digits, `.`, `_`, and `-`:
    - `variant` is `ob4-generic` (OBU) or `rs4-generic` (RSU), optionally followed by `-<suffix>`.
    - `rw` or `ro` sets `writableSystemPartition`, and `-secureboot` sets `secure`.
    - `release` must start with a letter or digit. When a name contains more than one `rw`/`ro` marker, the last one that leaves a valid release is used.
    - For example, `ob4-generic-ro-secureboot-y20.48.2-b228647.tar.sig`.
  - Lists published OBU firmware. A request with a `type` parameter other than `OBU` gets an empty manifest.
  - All published firmware files are returned in a single page. The page `size` is 32, or the number of firmware files when there are more than 32.
  - Cloud files that are not cached yet are downloaded before the manifest is returned, so the first request after publishing takes longer. Firmware whose file cannot be read is left out, and the reason is logged.
  - Each entry has details about the file and an `href` field the OBU downloads it from. Here is a sample response:
    `{"content":[{"id":"","name":"ob4-generic-ro-secureboot-y20.48.2-b228647.tar.sig","variant":"ob4-generic","releaseVersion":"y20.48.2-b228647","type":"OBU","writableSystemPartition":false,"secure":true,"uploadedAt":"2024-05-29T22:12:33Z","size":135055616,"links":[{"rel":"local-file","href":"localhost/firmwares/commsignia/ob4-generic-ro-secureboot-y20.48.2-b228647.tar.sig","type":"application/octet-stream"}]}],"pageable":{"sort":{"empty":false,"unsorted":false,"sorted":true},"offset":0,"pageNumber":0,"pageSize":32,"paged":true,"unpaged":false},"last":true,"totalPages":1,"totalElements":1,"size":32,"number":0,"sort":{"empty":false,"unsorted":false,"sorted":true},"numberOfElements":1,"first":true,"empty":false}`
- /firmwares/commsignia/{firmware_id} [ **GET** ]
  - Secured with basic authentication.
  - Used as an endpoint for the OBU to download a firmware file from.
  - `firmware_id` must match the firmware naming filter above; any other value returns `404` without accessing storage. Firmware that is not published also returns `404`.
  - Supports a single `Range: bytes=<start>-[<end>]` header for partial downloads. The end offset is inclusive, partial responses return `206 Partial Content` with a `Content-Range` header, and a start offset beyond the end of the file returns `416 Range Not Satisfiable`. Requests without a range header return the full file with `200 OK`.
    - NOTE: Commsignia currently doesn't send these range headers.
  - Every download attempt is recorded in the `obu_ota_requests` PostgreSQL table using the OBU's `serialnum` and `version` query parameters. Only the newest `MAX_COUNT` successful requests are kept per serial number. The manufacturer is looked up by name, so a `Commsignia` row must exist in the `manufacturers` table for requests to be logged. Recorded requests can be viewed through the Intersection API `GET /admin/obu-ota-requests` endpoint.

## OBU OTA deployment

### How an OBU updates

1. An RSU broadcasts a WAVE Service Advertisement (WSA) that advertises a Wi-Fi network and the OTA server's URL.
2. The OBU joins the Wi-Fi network and requests the manifest.
3. The OBU picks the newest release for its own **build**: the variant, file system (read-only or read-write) and secure boot.
4. The OBU downloads the file, checks its signature, and installs it.

### RSU requirements

- The WSA advertises the Wi-Fi service, with the network's SSID, and the OTA service, with this server's URL.
- Every RSU that offers updates uses the same Wi-Fi password, because OBUs are configured with one.
- The Wi-Fi network can reach this server.

### OBU requirements

Configure the OBU's OTA client with:

- the Wi-Fi password
- the manifest path `/firmwares/<manufacturer>`, and the server's base URL
- the HTTP Basic credentials, which match `OTA_USERNAME` and `OTA_PASSWORD`
- the server's TLS certificate, when the server uses TLS

`SERVER_HOST` must be a name or address the OBU can reach over the Wi-Fi network, because the download links in the manifest use it.

### Publishing a release

1. In CV Manager, open **Firmware > OBU Firmware** and select **New** to upload the file.
2. Turn on **Published**. This replaces the published release of the same build, if there is one.
3. Check **Firmware > OBU Update Requests** to see which OBUs downloaded it.

An OBU checks for updates when it receives a WSA that advertises the OTA service, so a release reaches each OBU at its next check, not immediately. Whether an OBU checks again after it has already checked or updated, or after it restarts, depends on how its OTA client is configured; see the manufacturer notes below, and confirm on a test OBU. Publishing an older release offers it again, but whether an OBU installs a release older than its own depends on the manufacturer; test it before relying on it as a rollback.

### Local firmware files

Deployments without cloud storage can serve files from the folder mounted at `/firmwares` (`resources/ota/firmwares` with Docker Compose). Being in the folder does not offer a file to OBUs; register it in the CV Manager catalog first:

1. Copy the file into the folder.
2. Register the folder's OBU firmware. Files already in the catalog are skipped, so this can be run again at any time.

   ```sh
   docker compose exec jpo_ota_backend python register_local_firmware.py
   ```

3. Publish it in CV Manager.

### Upgrading a server that served a firmware folder

Earlier versions offered every file in `BLOB_STORAGE_PATH` or `/firmwares`. This version offers only published firmware, so OBUs get an empty manifest until releases are published. Publish uploaded firmware before deploying this server, and local firmware right after:

1. Deploy the database migrations, Intersection API and webapp.
2. Upload and publish each release OBUs should get. Firmware that stays in the local firmware folder is registered and published in step 5 instead.
3. If firmware was uploaded to cloud storage, give this server's service account read access to the Intersection API's firmware bucket (`OBJECT_STORAGE_GCP_BUCKET_NAME`).
4. Deploy this server. `BLOB_STORAGE_PROVIDER`, `BLOB_STORAGE_BUCKET` and `BLOB_STORAGE_PATH` are no longer used and can be removed.
5. If firmware stays in the local firmware folder, register it with `register_local_firmware.py` (see [Local firmware files](#local-firmware-files)), then publish each release in CV Manager. Registered files are unpublished, so they aren't offered until this is done.
6. Check that the manifest lists the published firmware:

   ```sh
   curl -u <user>:<password> "http://<host>/firmwares/commsignia?type=OBU&page=0&size=32"
   ```

To roll back, redeploy the previous version with its `BLOB_STORAGE_*` settings.

### Supported OBU manufacturers

**Commsignia**

| Setting | Value |
| --- | --- |
| Manifest path | `/firmwares/commsignia` |
| Wi-Fi service PSID | `0x4020` |
| OTA service PSID | `0x4022` |
| Builds | Read-only with secure boot (`-ro-secureboot-`), read-write with secure boot (`-rw-secureboot-`), read-write (`-rw-`) |

With WSA-based operation enabled in the OTA client configuration (`wsaBasedOperation.enable`), the check starts when a WSA advertises the OTA service. The client keeps state between checks: once it has run, it may not check again until the `ota-firmware-upgrader` service restarts, and what it does next can depend on manifests it has already seen.

## Requirements <a name = "requirements"></a>

The following environmental variables must be set:

### Common required variables <a name = "common-requirements"></a>

<b>LOGGING_LEVEL:</b> The logging level of the deployment. Options are: 'critical', 'error', 'warning', 'info' and 'debug'. If not specified, will default to 'info'. Refer to Python's documentation for more info: [Python logging](https://docs.python.org/3/howto/logging.html).

<b>SERVER_HOST:</b> The base URL of the OTA server, this must be resolvable from the OBU. Generally this should be set to the IP address of the server or the DNS name.

<b>OTA_USERNAME:</b> Username to be used with basic authentication.

<b>OTA_PASSWORD:</b> Password to be used with basic authentication

<b>PG_DB_USER:</b> PostgreSQL access username.

<b>PG_DB_PASS:</b> PostgreSQL access password.

<b>PG_DB_NAME:</b> PostgreSQL database name.

<b>PG_DB_HOST:</b> PostgreSQL hostname, optionally followed by `:port`. Defaults to port 5432 when no port is provided.

<b>FORWARDED_ALLOW_IPS:</b> Comma-separated proxy addresses trusted to provide the `X-Forwarded-For` header, so the OBU address is logged instead of the proxy address. Docker Compose sets this from `OBU_OTA_FORWARDED_ALLOW_IPS` and defaults to `*`. With `*`, the server records the first address in the header, so the proxy in front of it must not pass a client-supplied value through:

- The bundled NGINX configurations (`resources/ota/nginx`) replace the header with `$remote_addr`, the address NGINX received the connection from, and Compose publishes the backend port (8085) on localhost only. Remote clients must connect through NGINX on port 80 or 443.
- If another proxy or load balancer sits in front of NGINX, `$remote_addr` is that proxy's address. Configure the NGINX `realip` module with the upstream proxy's addresses (`set_real_ip_from <proxy address or CIDR>;`, `real_ip_header X-Forwarded-For;`, and `real_ip_recursive on;`) so `$remote_addr` becomes the client address.
- Without NGINX, for example behind a Kubernetes ingress, never use `*`. Set `FORWARDED_ALLOW_IPS` to the ingress proxy addresses so the server uses the last address in the header that is not a trusted proxy, which a client cannot forge. When it is unset, only `127.0.0.1` is trusted and the proxy address is logged.

<b>MAX_COUNT:</b> Max number of succesfull firmware upgrades to keep in the database per device SN.

<b>FIRMWARE_CACHE_DIR:</b> Folder for cloud firmware files this server downloaded. Defaults to `/firmwares/.cache`. Docker Compose sets it from `OBU_OTA_FIRMWARE_CACHE_DIR`. Use a folder on a mounted volume, so downloads are kept when the container is replaced. The folder needs room for the published cloud files only: files of unpublished firmware are removed before new files are downloaded.

### GCP required variables <a name = "gcp-requirements"></a>

Needed only to serve firmware uploaded to cloud storage.

<b>GCP_PROJECT:</b> GCP project for the firmware cloud storage bucket.

<b>GOOGLE_APPLICATION_CREDENTIALS:</b> Service account location. Recommended to attach as a volume. Docker Compose always sets this to the file mounted from `GOOGLE_APPLICATION_CREDENTIALS_HOST_PATH`, so that variable must point to a real service account key with read access to the firmware bucket. The default mounted sample file contains no key, and metadata server or gcloud credentials are not used under Docker Compose.

### Local Required variables <a name = "local-requirements"></a>

<b>NGINX_ENCRYPTION:</b> Used for the NGINX proxy configuration, set to "plain" or "ssl" depending on if you want to secure traffic with TLS.

<b>SERVER_CERT_FILE:</b> Path to the server cert file if using SSL.

<b>SERVER_KEY_FILE:</b> Path to the server key file if using SSL.

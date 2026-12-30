# RSU Status Monitor

## Quick start

Enable the [`rsu_status_monitor` Compose profile](#local-compose-setup). Set any
feature flags you need in `.env` before starting the service. Each feature has
defaults for its schedule and other tuning settings.

| Feature | Default | Setting to enable | Configuration |
| --- | --- | --- | --- |
| Operational metrics | On | `RSU_STATUS_MONITOR_ENABLE_OPERATIONAL_METRICS=true` | [SNMP polling settings](#polling-settings) |
| SCMS expiration | Off | `RSU_STATUS_MONITOR_ENABLE_SCMS=true` | [SNMP polling settings](#polling-settings) |
| ICMP reachability | Off | `RSU_STATUS_MONITOR_ENABLE_ICMP=true` | [ICMP and retention settings](#icmp-reachability-and-ping-retention) |
| Ping retention | Follows ICMP | `RSU_STATUS_MONITOR_ENABLE_PING_RETENTION=true` | [ICMP and retention settings](#icmp-reachability-and-ping-retention) |
| SCMS retention | Follows SCMS | `RSU_STATUS_MONITOR_ENABLE_SCMS_RETENTION=true` | [SNMP polling settings](#polling-settings) |

Set any feature flag to `false` to disable that feature. The global switch
`RSU_STATUS_MONITOR_ENABLE_MONITORING` defaults to `true` and controls all three
collectors and both retention jobs. Operational metrics and SCMS use the RSUs'
configured SNMPv3 credentials.

## How SNMP polling works

The Spring service reads the CV Manager RSU inventory from PostgreSQL and polls
NTCIP 1218 devices over SNMPv3 using the shared `jpo-snmp` client and task executor.
A polling cycle limits outstanding requests and refills a slot as soon as a poll
finishes. It completes before the next cycle on that schedule can start.
Operational metrics and SCMS expiration reads have separate schedules.

- Operational metrics reads request uptime, internal temperature, and operating mode in one GET.
  The service publishes usable measurements to the existing Kafka status topic, with
  nulls for missing measurements. It skips publication when no measurement is usable.
  Status records carry a schema version so CV Manager can distinguish a valid
  `-1 °C` reading from the missing-temperature sentinel in older records.
- SCMS reads use the NTCIP 1218 security recipe and append UTC certificate expiration
  timestamps to `public.scms_health`. Every estimate produces a fresh observation,
  including when the timestamp matches the previous estimate. This includes the estimate
  derived from the device's 254-hour-or-longer response. Expired or empty certificate
  tables and failed polls leave the prior SCMS observation in place.
- The `rsu.snmp.poll` metric tracks results by operation and outcome. The operation labels are
  `operational_metrics` and `scms_expiration`. SNMP failures
  are logged with the RSU ID, task status, and failure category.
- The `rsu.kafka.delivery` metric counts successful and failed status sends
  separately from the SNMP poll outcome.

## Polling settings

| Environment variable | Default | Purpose |
| --- | --- | --- |
| `RSU_STATUS_MONITOR_ENABLE_MONITORING` | `true` | Enable scheduled polling |
| `RSU_STATUS_MONITOR_ENABLE_OPERATIONAL_METRICS` | `true` | Collect uptime, temperature, and operating mode |
| `INTERSECTION_API_MONITOR_INTERVAL` | `300000` | Delay in milliseconds between operational metrics cycles |
| `RSU_STATUS_MONITOR_ENABLE_SCMS` | `false` | Enable the SCMS PostgreSQL writer |
| `RSU_STATUS_MONITOR_SCMS_INTERVAL_MS` | `3600000` | Delay in milliseconds between SCMS cycles |
| `RSU_STATUS_MONITOR_SNMP_PORT` | `161` | Device UDP port |
| `RSU_STATUS_MONITOR_SNMP_CONCURRENCY` | `24` | Maximum SNMP tasks running across both schedules |
| `RSU_STATUS_MONITOR_SNMP_TIMEOUT_MS` | `5000` | Timeout for each SNMP request attempt |
| `RSU_STATUS_MONITOR_SNMP_RETRY` | `2` | SNMP read retries |

Operational metrics wait five minutes between cycles by default. SCMS waits
one hour between cycles, which matches the hour resolution of the certificate
expiration data. Both polls share the same task executor, session cache, and
24-task default concurrency limit. Each SNMP request has a five-second timeout
and up to two retries by default.

SNMP polls have a shared task and transport deadline of at least 60 seconds.
It grows with the configured attempt timeout and retry count to allow the full
read budget plus time for engine discovery and setup. A combined budget above
the library's one-day limit fails at startup.

The executor runs at most one task at a time per RSU endpoint. Add operational
scalars with the same cadence to the grouped GET. Use the shared fleet polling
path for table reads and recipes that need their own cadence or result handling.

Enable the SCMS writer when it is the intended source for the RSUs in the
deployment. Existing SCMS collectors can write to the same table, which CV Manager
reads by most recent observation. The other Python addon jobs can continue to
run independently.

SCMS retention runs at midnight UTC by default when the SCMS collector is
enabled. It keeps seven days of observations and each RSU's latest observation,
even if the certificate is expired. Set `RSU_STATUS_MONITOR_SCMS_RETENTION_HOURS`
to change the window or `RSU_STATUS_MONITOR_ENABLE_SCMS_RETENTION=false` to
disable cleanup.

## ICMP reachability and ping retention

With the monitor profile running, set `RSU_STATUS_MONITOR_ENABLE_ICMP=true` to
start polling the existing RSU inventory and writing to `public.ping`. The global
monitoring switch is on by default. The ICMP tuning settings below are optional.

The default polls once a minute and allows two attempts of up to two seconds
each, matching the Python collector's reply window and retry behavior. At 600
RSUs, 75 concurrent probes give an estimated 32 seconds of reply wait if every
device times out on both attempts, plus process and database overhead. ICMP uses
its own worker pool and runs without SNMP credentials. Local probe errors leave
the RSU's previous observation in place.

Ping retention runs daily at midnight UTC by default when ICMP is enabled.
It removes readings older than seven days by default while
preserving each RSU's most recent successful ping for the last-online display.
Recent failed samples stay in the retention window even for long-offline RSUs.
Disable the equivalent Python ping collector and purger when handing those jobs
over to Java. Keep the incumbent retention job enabled until the handover.

| Environment variable | Default | Purpose |
| --- | --- | --- |
| `RSU_STATUS_MONITOR_ENABLE_ICMP` | `false` | Enable direct ICMP echo polling |
| `RSU_STATUS_MONITOR_ICMP_INTERVAL_MS` | `60000` | Start-to-start cadence. Cycles never overlap |
| `RSU_STATUS_MONITOR_ICMP_MAX_CONCURRENCY` | `120` | Cap on concurrent probes. The pool scales with fleet size, using 75 slots for 600 RSUs at the default cap |
| `RSU_STATUS_MONITOR_ICMP_TIMEOUT_SECONDS` | `2` | Reply window per attempt, from 1 to 30 seconds |
| `RSU_STATUS_MONITOR_ICMP_ATTEMPTS` | `2` | Total attempts per RSU, from 1 to 5 |
| `RSU_STATUS_MONITOR_ENABLE_PING_RETENTION` | Follows ICMP | Override the daily ping cleanup setting |
| `STALE_PERIOD` | `168` | Raw ping retention in hours. An existing explicit value still applies |

The monitor image includes Linux `iputils-ping`. The runtime needs permission to
send ICMP echo requests. The `rsu.icmp.probe` metric distinguishes reachable,
unreachable, and local probe errors.

## Local Compose setup

With the regular CV Manager profiles active, add `rsu_status_monitor` to
`COMPOSE_PROFILES` or enable it on startup. Compose provisions the Kafka topic
and MongoDB sink before starting the monitor.

```sh
docker compose --profile rsu_status_monitor up -d --build
```

For the charts, set `ENABLE_RSU_STATUS_MONITOR_FEATURES=true` in the local
`.env` before building the webapp. Register an NTCIP 1218 RSU with valid SNMPv3
credentials in CV Manager. After the first poll, the **RSU Status** action in the
admin RSU table can display the readings.

## Build and verify

Run from the repository root using Java 22 and Maven. The second command requires
access to the project's Maven packages.

```sh
mvn -f services/intersection-api/snmp/pom.xml install -Dmaven.test.skip=true
mvn -f services/rsu-status-monitor/rsu-status-monitor/pom.xml clean verify
```

## License Information

Licensed under the Apache License, Version 2.0 (the "License"); you may not use this
file except in compliance with the License.
You may obtain a copy of the License at <http://www.apache.org/licenses/LICENSE-2.0>
Unless required by applicable law or agreed to in writing, software distributed under
the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either expressed or implied. See the License for the specific language governing
permissions and limitations under the [License](http://www.apache.org/licenses/LICENSE-2.0).

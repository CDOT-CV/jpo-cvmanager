# RSU Status Monitor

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

SNMP polls have a shared task and transport deadline of at least 60 seconds.
It grows with the configured attempt timeout and retry count to allow the full
read budget plus time for engine discovery and setup. A combined budget above
the library's one-day limit fails at startup.

Enable either poll or both. The global monitoring switch controls both schedules.
Both polls share the same task executor, session cache, and concurrency limit.
The executor runs at most one task at a time per RSU endpoint. Add operational
scalars with the same cadence to the grouped GET. Use the shared fleet polling
path for table reads and recipes that need their own cadence or result handling.

Enable the SCMS writer when it is the intended source for the RSUs in the
deployment. Existing SCMS collectors can write to the same table, which CV Manager
reads by most recent observation. ICMP and the rest of the Python addon continue
to run independently.

SCMS retention runs at midnight UTC by default when the SCMS collector is
enabled. It keeps seven days of observations and each RSU's latest observation,
even if the certificate is expired. Set `RSU_STATUS_MONITOR_SCMS_RETENTION_HOURS`
to change the window or `RSU_STATUS_MONITOR_ENABLE_SCMS_RETENTION=false` to
disable cleanup.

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

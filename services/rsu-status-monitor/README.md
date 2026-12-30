# RSU Status Monitor

The Spring service reads the CV Manager RSU inventory from PostgreSQL and polls
NTCIP 1218 devices over SNMPv3 using the shared `jpo-snmp` client and task executor.
A polling cycle submits bounded batches and waits for their results before scheduling
the next cycle.

- Operational metrics reads request uptime, internal temperature, and operating mode in one GET.
  The service publishes usable measurements to the existing Kafka status topic, with
  nulls for missing measurements. It skips publication when no measurement is usable.
  Status records carry a schema version so CV Manager can distinguish a valid
  `-1 °C` reading from the missing-temperature sentinel in older records.
- The `rsu.snmp.poll` metric tracks results by operation and outcome. Operational metrics use
  the `operational_metrics` label. SNMP failures
  are logged with the RSU ID, task status, and failure category.
- The `rsu.kafka.delivery` metric counts successful and failed status sends
  separately from the SNMP poll outcome.

## Polling settings

| Environment variable | Default | Purpose |
| --- | --- | --- |
| `RSU_STATUS_MONITOR_ENABLE_MONITORING` | `true` | Enable scheduled polling |
| `INTERSECTION_API_MONITOR_INTERVAL` | `300000` | Delay in milliseconds between operational metrics cycles |
| `RSU_STATUS_MONITOR_SNMP_PORT` | `161` | Device UDP port |
| `RSU_STATUS_MONITOR_SNMP_CONCURRENCY` | `24` | Maximum SNMP tasks running at once |
| `RSU_STATUS_MONITOR_SNMP_TIMEOUT_MS` | `5000` | Timeout for each SNMP request attempt |
| `RSU_STATUS_MONITOR_SNMP_RETRY` | `2` | SNMP read retries |

SNMP polls have a shared task and transport deadline of at least 60 seconds.
It grows with the configured attempt timeout and retry count to allow the full
read budget plus time for engine discovery and setup. A combined budget above
the library's one-day limit fails at startup.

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

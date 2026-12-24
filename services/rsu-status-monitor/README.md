# RSU Status Monitor

The Spring service reads the CV Manager RSU inventory from PostgreSQL and polls
NTCIP 1218 devices over SNMPv3 using the shared `jpo-snmp` client and task executor.
A polling cycle submits bounded batches and waits for their results before scheduling
the next cycle.

- Operational metrics reads request uptime, internal temperature, and operating mode in one GET.
  The service publishes usable measurements to the existing Kafka status topic, with
  nulls for missing measurements. It skips publication when no measurement is usable.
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

## Local Compose setup

Set these values in the local `.env` before starting the stack.

```dotenv
ENABLE_RSU_STATUS_MONITOR_FEATURES=true
KAFKA_BOOTSTRAP_SERVERS=kafka:9092
PG_DB_HOST=cvmanager_postgres:5432
CONNECT_URL=http://kafka-connect:8083
```

Start the local dependencies and provision the monitor's topic and MongoDB sink.
The stock connector setup does not pass the RSU monitor flag into the container,
so pass it to the one-off setup command.

```sh
docker compose --profile kafka_full --profile mongo_full up -d kafka mongo-setup
docker compose --profile kafka_full run --rm -e KAFKA_TOPIC_CREATE_RSUSTATUSMONITOR=true kafka-setup
docker compose --profile kafka_full --profile mongo_full --profile kafka_connect_standalone up -d kafka-connect
docker compose --profile kafka_connect_standalone run --rm -e CONNECT_CREATE_RSUSTATUSMONITOR=true kafka-connect-setup
docker compose --profile basic --profile intersection --profile rsu_status_monitor --profile webapp up -d --build cvmanager_api intersection_api rsu_status_monitor cvmanager_webapp
```

The webapp flag is applied at build time. Register an NTCIP 1218 RSU with valid
SNMPv3 credentials in CV Manager. After the first poll, the **RSU Status** action
in the admin RSU table can display the readings.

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

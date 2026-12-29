# JPO SNMP

Java SNMP library for Connected Vehicle devices.

- Requires Java 22; uses SNMP4J internally.
  - JDK 22 was chosen for compatibility with the Intersection API. This library can move to JDK 25 when the Intersection API does.
- Supports generic SNMPv3 operations and NTCIP 1218 RSU helpers.
- No Spring or database dependency. RSU 4.1 is not supported.
- Maven: `usdot.jpo.ode:jpo-snmp:1.0.0-alpha1`.

## Choose an operation

| Need                          | Use                             |
| ----------------------------- | ------------------------------- |
| Read known OIDs together      | [`SnmpClient.get(target, oids)`](src/main/java/us/dot/its/jpo/snmp/client/SnmpClient.java)  |
| Read a table                  | [`SnmpClient.walk(target, root)`](src/main/java/us/dot/its/jpo/snmp/client/SnmpClient.java) |
| Queue and track device work   | [`SnmpTaskExecutor`](src/main/java/us/dot/its/jpo/snmp/execution/SnmpTaskExecutor.java)              |
| Add/delete message forwarding | [`Ntcip1218ForwardingTasks`](src/main/java/us/dot/its/jpo/snmp/rsu/ntcip1218/Ntcip1218ForwardingTasks.java)      |
| Read SCMS certificate expiration | [`Ntcip1218SecurityTasks`](src/main/java/us/dot/its/jpo/snmp/rsu/ntcip1218/Ntcip1218SecurityTasks.java) |

A **recipe** builds a [`SnmpTask`](src/main/java/us/dot/its/jpo/snmp/execution/SnmpTask.java): named steps for one device. The executor runs it.

## Targets and credentials

- [`Ntcip1218Device(address, credentials)`](src/main/java/us/dot/its/jpo/snmp/rsu/ntcip1218/Ntcip1218Device.java) uses port 161; pass a port for a custom endpoint.
- Generic calls use [`SnmpTarget`](src/main/java/us/dot/its/jpo/snmp/client/SnmpTarget.java). `device.target()` returns the underlying target.
- Construction does no I/O. `Ntcip1218Device.preflight` validates inventory profiles before a batch runs.
- Each target supplies its credentials. No username is assumed.
- SNMPv3 defaults to SHA/AES-128. SHA-256/SHA-512 and DES are also supported.
- An empty privacy password falls back to the authentication password.
- Device addresses are literal IPv4; OIDs are numeric. Missing values stay explicit SNMP exception values.

Sessions are cached by the full credential profile, including both passwords and
algorithms. Identical profiles share a transport; different profiles have separate
security state. Each peer keeps its own engine state. No global USM is replaced.

- Idle profiles and peers can be evicted; active requests keep their state. Full caches return `BUSY` only when no idle entry can make room.
- `close()` releases sockets, pending requests and timers.
- Public types do not expose SNMP4J types or credentials in their string representations.

## Configure Message Forwarding

Supports BSM, SPAT, MAP, SSM, SRM and TIM. The example below uses MAP;
change [`MessageType`](src/main/java/us/dot/its/jpo/snmp/rsu/ntcip1218/MessageType.java) to select another message type and its default port/table.

Load credentials and check permissions in your application first.

```java
var credentials = new SnmpCredentials(username, authenticationPassword, privacyPassword);
var device = new Ntcip1218Device("192.0.2.10", credentials);
var forwardingTasks = new Ntcip1218ForwardingTasks(Clock.systemUTC());

try (var client = new Snmp4jClient();
     var executor = new SnmpTaskExecutor(client, SnmpExecutorOptions.defaults())) {
    var task = forwardingTasks.create(device,
        new ForwardingRequest(MessageType.MAP, "198.51.100.3", true));
    var result = executor.submit(task, SnmpTaskOptions.defaults()).await();
    System.out.println(result.summary());
}
```

- Uses UDP and the jpo-ode standard MAP port. `true` includes IEEE 1609.2 security headers.
- To override the default port, use `new ForwardingRequest(MessageType.BSM, "198.51.100.3", 44990, true)`.
  Create ports must be 1024-65535. The application chooses deployment policy; no Spring configuration is required by this library.
- Verifies only the changed row after the write. Schedules always use UTC.
- Use `createWithSnapshot` or `deleteWithSnapshot` to also read both forwarding tables.
  Pass a [`SnapshotAction`](src/main/java/us/dot/its/jpo/snmp/rsu/ntcip1218/Ntcip1218ForwardingTasks.java) when the application needs to save that snapshot. This can be used for synchronizing the results with PostgreSQL.
- Creation returns `changed=false` when an active equivalent row already exists. Delete with `forwardingTasks.delete(device, MessageType.MAP, "198.51.100.3")`.
  This matches the preset port as well as PSID and destination. Pass an explicit port for a custom-port row.
- Use the table/index overload of `deleteWithSnapshot` to remove an existing row,
  checking its destination and raw port. Other fields may be incomplete or malformed.
- New forwarding destinations require IPv4. Selected-row deletion accepts existing
  destination text, including IPv6, up to 64 UTF-8 bytes.
- Deleting a missing entry succeeds without a change.

**Reuse** the client, executor and recipe factory. Close the executor
before the client on shutdown.

Imports come from `us.dot.its.jpo.snmp` packages `client`, `execution`, `snmp4j`
and `rsu.ntcip1218`, plus `java.time` and `java.util`.

## Inspect malformed rows

- `readForwarding(device)` returns only a complete, validated snapshot.
- `inspectForwarding(device)` returns diagnostic [`ForwardingRowInspection`](src/main/java/us/dot/its/jpo/snmp/rsu/ntcip1218/ForwardingRowInspection.java) entries, including malformed rows.
- Each entry has `table()`, `index()`, optional `destination()`/`port()`, and `validationError()`.
  Use these values with the table/index delete overload; unreadable guards require separate repair.
- Diagnostic rows must not replace the database snapshot. Walk failures still fail the whole inspection.

## Read SCMS certificate expiration

Reuse the client and executor as in the forwarding example.

```java
var securityTasks = new Ntcip1218SecurityTasks(Clock.systemUTC());
var result = executor.submit(securityTasks.readExpiration(device), SnmpTaskOptions.defaults()).await();
if (result.status() == SnmpTaskResult.Status.SUCCEEDED) {
    var expiration = securityTasks.expiration(result);
    System.out.println(expiration);
}
```

The recipe estimates when the RSU will exhaust its provisioned SCMS signing
certificates and need to replenish them. It assumes consecutive one-week
certificates in row-index order. It uses the lowest-index unexpired row's
remaining hours and adds 168 hours for each later unexpired row. The
`rsuSecAppCertReq` setting controls when to request a renewal, so changing it
does not change the estimate. The result is rounded down to the UTC hour.
`AT_LEAST` means the first unexpired row reported 254 hours or longer. `EXPIRED`
means every row reported 255, and `NO_DATA` means the walk returned no rows.
These last two statuses have no estimated timestamp. A failed walk or malformed
row produces a task failure.

## Read status values

Use a generic `SnmpTarget(address, credentials)` and group known measurement OIDs
in one GET:

```java
var measurements = new SnmpStep<>("measurements", SnmpStep.Kind.READ,
    ctx -> ctx.client().get(ctx.target(), measurementOids));
var task = new SnmpTask("device-status", target, List.of(measurements));
var result = executor.submit(task, taskOptions).await();
var values = result.value(measurements);
```

- Submit work for all devices before waiting, so different devices can run concurrently.
- Missing values remain explicit SNMP exception values; check them before using measurements.
- Your application owns polling schedules, permissions and storage.

## Results

- `result.summary()`: short message and each step's status.
- `result.status()`, `result.writeState()` and typed `result.value(step)`: use these for application logic.
- Verified device procedures return [`SnmpWriteResult<T>`](src/main/java/us/dot/its/jpo/snmp/client/SnmpWriteResult.java); a plain SET acknowledges receipt only.
- `Ntcip1218ForwardingTasks.changed(result)`: `true` for a verified change,
  `false` for a delete no-op, `null` if the procedure did not finish.
- A later snapshot or database failure does not erase a verified device change.
  After deleting a malformed row, another bad row may still prevent a complete snapshot.
- SET is never retried automatically. Check device state before retrying an uncertain write.

- [`Ntcip1218Client`](src/main/java/us/dot/its/jpo/snmp/rsu/ntcip1218/Ntcip1218Client.java) instances share locks keyed by exact device address/port within one JVM.
  Unrelated devices do not share locks. Entries are removed after all owners and waiters finish; memory follows active callers, not fleet size.
  Waiting for the same endpoint counts against a task's deadline and can be interrupted.
- Tasks for one IP/port run one at a time within an executor, including snapshots and callbacks. Other devices can run in parallel.
- Separate executors or application replicas need their own coordination for writes.
- Walks use GETNEXT by default. Optional GETBULK can reduce round trips; benchmark it on your devices.

## Default limits

| Setting                        | Default                                   | Configured by                               |
| ------------------------------ | ----------------------------------------- | ------------------------------------------- |
| Concurrent operations          | 24                                        | [`Snmp4jOptions`](src/main/java/us/dot/its/jpo/snmp/snmp4j/Snmp4jOptions.java)                             |
| Cached credential profiles     | 32                                        | [`Snmp4jOptions`](src/main/java/us/dot/its/jpo/snmp/snmp4j/Snmp4jOptions.java)                             |
| Peers per session              | 1,024                                     | [`Snmp4jOptions`](src/main/java/us/dot/its/jpo/snmp/snmp4j/Snmp4jOptions.java)                             |
| Request timeout per attempt / read retries | 5 seconds / 1                             | [`SnmpRequestPolicy`](src/main/java/us/dot/its/jpo/snmp/client/SnmpRequestPolicy.java) or adapter defaults     |
| Whole-operation deadline       | 60 seconds                                | [`Snmp4jOptions`](src/main/java/us/dot/its/jpo/snmp/snmp4j/Snmp4jOptions.java)                             |
| Adapter admission wait         | 5 seconds                                 | [`Snmp4jOptions`](src/main/java/us/dot/its/jpo/snmp/snmp4j/Snmp4jOptions.java)                             |
| Walk limits                    | 16,384 bindings / 4 MiB OID/value payload | [`Snmp4jOptions`](src/main/java/us/dot/its/jpo/snmp/snmp4j/Snmp4jOptions.java)                             |
| Running / queued tasks         | 24 / 1,024                                | [`SnmpExecutorOptions`](src/main/java/us/dot/its/jpo/snmp/execution/SnmpExecutorOptions.java)                       |
| Queue / execution timeout      | 5 minutes / 60 seconds                    | [`SnmpTaskOptions`](src/main/java/us/dot/its/jpo/snmp/execution/SnmpTaskOptions.java)                           |
| Recorded calls per task        | 1,024                                     | Five-argument [`SnmpTaskOptions`](src/main/java/us/dot/its/jpo/snmp/execution/SnmpTaskOptions.java) constructor |

- Request timeouts apply to each attempt, not the whole task. Reads allow one retry by default; SET has none.
- Five seconds is a starting point. Tune `SnmpRequestPolicy` (or `Snmp4jOptions` for direct calls) for your network, along with task/operation deadlines. Longer timeouts also hold capacity longer for offline devices.

Applications can override these defaults. Executor concurrency must fit
`client.concurrencyLimit()`, the smaller of the adapter's operation and session
limits. Sharing that client with direct calls can still produce `BUSY` results.

## Summary and logs

`result.summary()` includes task ID, target, status, message, current/failed step,
`elapsedMs`, and each declared step's name/status. It excludes command payloads.

```text
INFO SNMP create-message-forwarding.BSM.RECEIVE - SUCCEEDED: Change verified. [task=<id> target=udp:192.0.2.10:161 elapsed=900ms] [queue=100ms run=800ms requests=12 steps=configure-forwarding=200ms,read-current-forwarding=550ms,sync-database=50ms]
```

- `elapsed` includes queue wait, all SNMP work and callbacks. Step timings cover only steps that started.
- `requests` counts adapter submissions, not every network packet.
- SLF4J logs use the application's provider. The library ships no production logging configuration.
- DEBUG: reads, offline timeouts, queue rejection/expiry and cancellation.
- INFO: successful writes. WARN: uncertain writes, incomplete/failed verification and unexpected failures.
- TRACE: request/response events, selected rows and engine recovery. Nested calls share correlation IDs without repeating outcome warnings.
- Credentials, SNMP values and raw exceptions are excluded from library logs. Logs cannot prove device state after a lost reply.

For the Intersection API, set `logging.level.us.dot.its.jpo.snmp` to `DEBUG` or `TRACE`.

See [adding recipes](docs/recipes.md) for new device procedures.

## Build and test

From the repository root, with Java 22 and configured Maven settings:

```powershell
mvn -f services/intersection-api/snmp/pom.xml clean verify
```

- Use `install` for a separate local application build.
- Tests use local SNMPv3 agents; no physical device is required.
- Docker interoperability tests use a Net-SNMP agent on JDK 25, compiling with the same Java 22 release target.
- CI includes SonarCloud analysis and coverage.

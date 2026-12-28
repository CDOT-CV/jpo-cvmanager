package us.dot.its.jpo.snmp.rsu.ntcip1218;

import java.time.Clock;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.function.Function;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import us.dot.its.jpo.snmp.client.*;
import us.dot.its.jpo.snmp.internal.OperationLog;
import static us.dot.its.jpo.snmp.client.SnmpException.Kind.*;

/**
 * NTCIP 1218 device procedures built on the generic SNMP client.
 * Instances share endpoint locks for local procedure coordination; idle locks are removed. Task recipes also use
 * the executor's serialization to keep follow-up snapshots and callbacks with their procedure.
 * Separate executors or external writers still need caller coordination for whole tasks.
 * Communication failures and malformed device data are reported as {@link SnmpException}.
 */
public final class Ntcip1218Client {
    private static final Logger log = LoggerFactory.getLogger(Ntcip1218Client.class);
    private static final String ROOT = "1.3.6.1.4.1.1206.4.2.18.";
    private static final SnmpOid APP_CERT_ENTRY = new SnmpOid(ROOT + "8.10.1");
    private static final long SCMS_CERTIFICATE_HOURS = 7 * 24L;
    private static final EndpointLocks LOCKS = new EndpointLocks();
    private final SnmpClient client;
    private final Clock clock;

    /**
     * Borrows a generic client; this helper does not close it or own its transports.
     * @param client shared client for direct calls, or the current task's scoped client
     * @param clock clock used for UTC forwarding schedules and certificate expiration estimates
     */
    public Ntcip1218Client(SnmpClient client, Clock clock) {
        this.client = Objects.requireNonNull(client);
        this.clock = Objects.requireNonNull(clock);
    }

    /**
     * Reads both tables and returns only a complete, validated snapshot.
     * @return immutable rows in RECEIVE-then-TRANSMIT order, with ascending indices in each table
     * @throws SnmpException if a read fails or any row is incomplete or malformed
     */
    public List<ForwardingRow> readForwarding(Ntcip1218Device device) {
        return exclusive(device, "FORWARDING_READ", false, trace -> {
            trace.step("read_receive_rows");
            List<ForwardingRow> rows = new ArrayList<>(readTable(device, ForwardingTable.RECEIVE));

            trace.step("read_transmit_rows");
            rows.addAll(readTable(device, ForwardingTable.TRANSMIT));

            return List.copyOf(rows);
        });
    }

    /**
     * Inspects rows for troubleshooting, retaining incomplete or malformed column values.
     * Use the row's table, index and readable destination/port for guarded deletion.
     * This diagnostic listing must not replace a complete validated database snapshot.
     * @return immutable rows with per-row validation details, in table/index order
     * @throws SnmpException if either table walk fails or its OID structure is malformed
     */
    public List<ForwardingRowInspection> inspectForwarding(Ntcip1218Device device) {
        return exclusive(device, "FORWARDING_INSPECT", false, trace -> {
            var rows = new ArrayList<ForwardingRowInspection>();
            for (var table : ForwardingTable.values()) {
                trace.step(table == ForwardingTable.RECEIVE ? "inspect_receive_rows" : "inspect_transmit_rows");
                readTableColumns(device, table).forEach((index, columns) ->
                        rows.add(new ForwardingRowInspection(table, index, columns)));
            }
            return List.copyOf(rows);
        });
    }

    private List<ForwardingRow> readTable(Ntcip1218Device device, ForwardingTable table) {
        try {
            return readTableColumns(device, table).entrySet().stream()
                    .map(e -> new ForwardingRow(table, e.getKey(), e.getValue())).toList();
        } catch (IllegalArgumentException failure) {
            throw new SnmpException(INVALID_OUTPUT, false);
        }
    }

    private Map<Integer, Map<Integer, SnmpValue>> readTableColumns(Ntcip1218Device device, ForwardingTable table) {
        Map<Integer, Map<Integer, SnmpValue>> rows = new java.util.TreeMap<>();
        String prefix = table.root().value() + ".1.";
        try {
            for (SnmpBinding binding : client.walk(device.target(), table.root())) {
                if (!binding.oid().value().startsWith(prefix)) throw new IllegalArgumentException();
                String[] suffix = binding.oid().value().substring(prefix.length()).split("\\.");
                if (suffix.length != 2) throw new IllegalArgumentException();
                int column = Integer.parseInt(suffix[0]);
                int index = Integer.parseInt(suffix[1]);
                table.cell(column, index);
                if (rows.computeIfAbsent(index, ignored -> new LinkedHashMap<>()).put(column, binding.value()) != null) throw new IllegalArgumentException();
            }
            return rows;
        } catch (IllegalArgumentException e) {
            throw new SnmpException(INVALID_OUTPUT, false);
        }
    }

    /** Reads every raw column so recovery deletes need not validate unrelated fields. */
    private Map<Integer, SnmpValue> readRowColumns(Ntcip1218Device device, ForwardingTable table, int index) {
        var oids = java.util.stream.IntStream.rangeClosed(2, table.lastColumn())
                .mapToObj(column -> table.cell(column, index)).toList();
        var bindings = client.get(device.target(), oids);
        if (bindings.size() != oids.size()) throw new SnmpException(INVALID_OUTPUT, false);
        var columns = new LinkedHashMap<Integer, SnmpValue>();
        for (int i = 0; i < bindings.size(); i++) {
            var binding = bindings.get(i);
            if (!binding.oid().equals(oids.get(i))) throw new SnmpException(INVALID_OUTPUT, false);
            columns.put(i + 2, binding.value());
        }
        return columns;
    }

    private static boolean absent(Map<Integer, SnmpValue> columns) {
        // Require absence in every column; partial absence never proves a delete succeeded.
        return columns.values().stream().allMatch(value -> value instanceof SnmpValue.ExceptionValue exception
                && exception.kind() == SnmpValue.ExceptionValue.Kind.NO_SUCH_INSTANCE);
    }

    /** Verifies a complete row without walking unrelated configurations again. */
    private Optional<ForwardingRow> readRow(Ntcip1218Device device, ForwardingTable table, int index) {
        var columns = readRowColumns(device, table, index);
        if (absent(columns)) return Optional.empty();

        try {
            return Optional.of(new ForwardingRow(table, index, columns));
        } catch (IllegalArgumentException failure) {
            throw new SnmpException(INVALID_OUTPUT, false);
        }
    }

    /**
     * Adds a row unless an active equivalent row is already within its forwarding schedule.
     * Equivalence includes every non-schedule setting; existing rows are never updated.
     * Row allocation uses max+1 up to 127 to preserve the previous API's behavior.
     * @return changed=true with the verified new row, or false with the existing equivalent row
     * @throws SnmpException if communication or verification fails; a successful SET followed by
     *         failed readback leaves the write outcome uncertain and must not be blindly replayed
     * @throws IllegalStateException if the next row exceeds the compatibility limit
     */
    public SnmpWriteResult<ForwardingRow> addForwarding(Ntcip1218Device device, ForwardingRequest request) {
        Objects.requireNonNull(request);
        return exclusive(device, "FORWARDING_ADD", true, trace -> {
            ForwardingTable table = request.messageType().table();
            trace.step("read_existing_rows");
            var rows = readTable(device, table);
            Map<Integer, SnmpValue> expected = createColumnValues(request);
            LocalDateTime now = LocalDateTime.ofInstant(clock.instant(), ZoneOffset.UTC);
            // Keep the live duplicate check and creation under the same endpoint lock.
            var existing = rows.stream().filter(row -> equivalentActiveRow(row, expected, now)).findFirst();
            if (existing.isPresent()) return new SnmpWriteResult<>(false, existing.get());

            int index = rows.stream().mapToInt(ForwardingRow::index).max().orElse(0) + 1;

            trace.step("select_row");
            if (index > 127) throw new IllegalStateException("Forwarding index exceeds compatibility limit 127");
            trace.rowSelected(index);

            trace.step("create_row");
            trace.writeStarting();
            client.set(device.target(), bindings(table, index, expected));

            try {
                trace.step("verify_row");
                ForwardingRow row = readRow(device, table, index)
                        .orElseThrow(() -> new SnmpException(VERIFICATION, true));
                for (var entry : expected.entrySet()) {
                    int column = entry.getKey();
                    // createAndGo is a SET instruction; an active row reads back as status 1.
                    SnmpValue value = column == table.statusColumn() ? new SnmpValue.IntegerValue(1) : entry.getValue();
                    if (!value.equals(row.columns().get(column))) throw new SnmpException(VERIFICATION, true);
                }

                return new SnmpWriteResult<>(true, row);
            } catch (SnmpException failure) {
                throw failure.withWriteOutcomeUnknown(true);
            }
        });
    }

    private static boolean equivalentActiveRow(ForwardingRow row, Map<Integer, SnmpValue> expected,
            LocalDateTime now) {
        var table = row.table();
        if (row.status() != 1 || row.start().isAfter(now) || !row.stop().isAfter(now)) return false;

        // Ignore generated schedule dates and createAndGo; compare protocol, security and
        // receive filters as well as PSID/destination/port so manual configurations stay distinct.
        return expected.entrySet().stream()
                .filter(entry -> entry.getKey() != table.startColumn() && entry.getKey() != table.stopColumn()
                        && entry.getKey() != table.statusColumn())
                .allMatch(entry -> entry.getValue().equals(row.columns().get(entry.getKey())));
    }

    /**
     * Deletes the highest row matching PSID, destination and the message preset's port.
     * No match is a successful no-op. A matching row is verified absent after the SET.
     * @return changed=true for verified deletion, or false when no matching row exists
     * @throws IllegalArgumentException if the destination is not a literal IPv4 address
     * @throws SnmpException if communication or verification fails; inspect write uncertainty
     *         before attempting another delete
     */
    public SnmpWriteResult<Void> deleteForwarding(Ntcip1218Device device, MessageType message, String destination) {
        return deleteForwarding(device, message, destination, Objects.requireNonNull(message).port());
    }

    /**
     * Deletes the highest row matching PSID, destination and an explicit destination port.
     * @return verified change, or a successful no-op when no row matches all three fields
     * @throws IllegalArgumentException if the destination is not IPv4 or the port is out of range
     * @throws SnmpException if communication or verification fails; inspect write uncertainty before retrying
     */
    public SnmpWriteResult<Void> deleteForwarding(Ntcip1218Device device, MessageType message, String destination, int port) {
        Objects.requireNonNull(message);
        SnmpTarget.validateIpv4(destination);
        ForwardingRequest.validatePort(port);
        return exclusive(device, "FORWARDING_DELETE", true, trace -> {
            ForwardingTable table = message.table();
            trace.step("find_matching_row");
            Optional<ForwardingRow> match = readTable(device, table).stream()
                    .filter(r -> r.psid().equals(message.psid()) && r.destination().equals(destination) && r.port() == port)
                    .max(Comparator.comparingInt(ForwardingRow::index));

            if (match.isEmpty()) {
                trace.event("no_matching_row");
                return new SnmpWriteResult<>(false, null);
            }
            return destroyRow(device, table, match.get().index(), trace);
        });
    }

    /**
     * Deletes a specific existing row, including malformed rows and configurations not created here.
     * Destination and port must still match the displayed row; a mismatch fails before any SET.
     * This check is not an atomic compare-and-set against independent external writers.
     * Only destination and port must be readable; other columns may be missing or malformed.
     * @return verified deletion, or a successful no-op if the row is already absent
     * @param port raw port reported by the device, used only for comparison before deleting
     * @throws IllegalArgumentException if the index is invalid, or destination is null or exceeds 64 UTF-8 bytes
     * @throws SnmpException if the row changed, communication fails, or absence cannot be verified
     */
    public SnmpWriteResult<Void> deleteForwarding(Ntcip1218Device device, ForwardingTable table,
            int index, String destination, int port) {
        validateRowSelection(table, index, destination);
        return exclusive(device, "FORWARDING_DELETE_ROW", true, trace -> {
            trace.step("check_selected_row");
            var columns = readRowColumns(device, table, index);
            if (absent(columns)) {
                trace.event("no_matching_row");
                return new SnmpWriteResult<>(false, null);
            }
            // Guard the selected destination using raw columns. A bad PSID, date, filter or
            // incomplete notReady row must not prevent its removal.
            if (!(columns.get(3) instanceof SnmpValue.Octets)
                    || !(columns.get(4) instanceof SnmpValue.IntegerValue)) {
                throw new SnmpException(INVALID_OUTPUT, false);
            }
            if (!SnmpValue.Octets.text(destination).equals(columns.get(3))
                    || !new SnmpValue.IntegerValue(port).equals(columns.get(4))) {
                throw new SnmpException(VERIFICATION, false);
            }
            return destroyRow(device, table, index, trace);
        });
    }

    // Shared with the recipe factory so invalid selections fail before tasks are admitted.
    static void validateRowSelection(ForwardingTable table, int index, String destination) {
        Objects.requireNonNull(table).cell(table.statusColumn(), index);
        if (destination == null || SnmpValue.Octets.text(destination).bytes().length > 64) {
            throw new IllegalArgumentException("Forwarding destination must be at most 64 UTF-8 bytes");
        }
    }

    private SnmpWriteResult<Void> destroyRow(Ntcip1218Device device, ForwardingTable table,
            int index, OperationLog trace) {
        trace.rowSelected(index);
        trace.step("delete_row");
        trace.writeStarting();
        client.set(device.target(), List.of(new SnmpBinding(table.cell(table.statusColumn(), index), new SnmpValue.IntegerValue(6))));

        try {
            trace.step("verify_absence");
            if (readRow(device, table, index).isPresent()) throw new SnmpException(VERIFICATION, true);

        } catch (SnmpException failure) {
            throw failure.withWriteOutcomeUnknown(true);
        }
        return new SnmpWriteResult<>(true, null);
    }

    /**
     * Builds a createAndGo SET payload without contacting the device. Its UTC schedule starts
     * at the current minute and stops ten years later.
     * @return immutable bindings for one row; constructing these does not reserve the row index
     * @throws IllegalArgumentException if the row index is outside the MIB's 1-255 range
     */
    public List<SnmpBinding> createBindings(ForwardingRequest request, int index) {
        return bindings(request.messageType().table(), index, createColumnValues(request));
    }

    private static List<SnmpBinding> bindings(ForwardingTable table, int index, Map<Integer, SnmpValue> values) {
        return values.entrySet().stream().map(e -> new SnmpBinding(table.cell(e.getKey(), index), e.getValue())).toList();
    }

    private Map<Integer, SnmpValue> createColumnValues(ForwardingRequest request) {
        var table = request.messageType().table();
        Map<Integer, SnmpValue> values = new LinkedHashMap<>();
        values.put(2, request.messageType().psid());
        values.put(3, SnmpValue.Octets.text(request.destination()));
        values.put(4, new SnmpValue.IntegerValue(request.port()));
        values.put(5, new SnmpValue.IntegerValue(2));

        if (table == ForwardingTable.RECEIVE) {
            values.put(6, new SnmpValue.IntegerValue(-100));
            values.put(7, new SnmpValue.IntegerValue(1));
        }

        // Both forwarding MIBs require eight-octet UTC dates, with no offset field.
        // Preserve the existing minute precision, independently of device and clock zones.
        LocalDateTime now = LocalDateTime.ofInstant(clock.instant(), ZoneOffset.UTC).truncatedTo(ChronoUnit.MINUTES);
        values.put(table.startColumn(), NtcipDateAndTime.encode(now));
        values.put(table.stopColumn(), NtcipDateAndTime.encode(now.plusYears(10)));
        if (table == ForwardingTable.RECEIVE) values.put(table.statusColumn(), new SnmpValue.IntegerValue(4));
        values.put(table.securityColumn(), new SnmpValue.IntegerValue(request.includeSecurity() ? 1 : 0));
        if (table == ForwardingTable.RECEIVE) values.put(12, new SnmpValue.IntegerValue(0));
        else values.put(table.statusColumn(), new SnmpValue.IntegerValue(4));

        return values;
    }

    /** Returns the firmware version as text; a missing or non-octet value is a read failure. */
    public String readFirmwareVersion(Ntcip1218Device device) { return octets(read(device, "13.2.0")).text(); }

    /** Returns the MIB's status value (1-5), rejecting missing or out-of-range values. */
    public int readStatus(Ntcip1218Device device) {
        int status = integer(read(device, "16.10.0"));
        if (status < 1 || status > 5) throw new SnmpException(INVALID_OUTPUT, false);
        return status;
    }

    /** Coordinates in degrees; an empty value represents the MIB's unknown-coordinate sentinel. */
    public record Location(Optional<Double> latitude, Optional<Double> longitude) {}

    /** Reads latitude and longitude together and preserves an unknown value for either coordinate. */
    public Location readLocation(Ntcip1218Device device) {
        var result = client.get(device.target(), List.of(new SnmpOid(ROOT + "6.6.0"), new SnmpOid(ROOT + "6.7.0")));
        int lat = integer(result.get(0).value());
        int lon = integer(result.get(1).value());
        if (lat < -900000000 || lat > 900000001 || lon < -1800000000 || lon > 1800000001) throw new SnmpException(INVALID_OUTPUT, false);
        return new Location(lat == 900000001 ? Optional.empty() : Optional.of(lat / 10_000_000.0),
                lon == 1800000001 ? Optional.empty() : Optional.of(lon / 10_000_000.0));
    }

    /**
     * Reads expiration hours keyed by certificate-table row index.
     * Values remain raw: 0 means expiring that day, 254 means at least 254 hours, and 255 means expired.
     * @return immutable row-index/hour map
     */
    public Map<Integer, Integer> readCertificateExpirationHours(Ntcip1218Device device) {
        return hours(device, APP_CERT_ENTRY.append(4), 255);
    }

    /**
     * Reads the configured renewal lead time in hours before certificate expiration, keyed by row.
     * Unlike expiration hours, these are plain values in 0-65535, not expiration sentinels.
     * @return immutable row-index/lead-time map
     */
    public Map<Integer, Integer> readCertificateRequestHours(Ntcip1218Device device) {
        return hours(device, APP_CERT_ENTRY.append(5), 65535);
    }

    /**
     * Estimates when the RSU will exhaust its provisioned SCMS signing certificates at UTC hour precision.
     * Assumes the non-expired rows represent consecutive one-week certificates in row-index order.
     * @throws SnmpException if the walk fails or a certificate expiration row is malformed
     */
    public SecurityExpiration readSecurityExpiration(Ntcip1218Device device) {
        return exclusive(device, "SECURITY_EXPIRATION_READ", false, trace -> {
            trace.step("read_certificate_expiration_hours");
            var expirationHours = readCertificateExpirationHours(device);
            if (expirationHours.isEmpty()) {
                return new SecurityExpiration(SecurityExpiration.Status.NO_DATA, Optional.empty());
            }

            var unexpiredRows = expirationHours.keySet().stream()
                    .filter(row -> expirationHours.get(row) != 255)
                    .sorted()
                    .toList();
            if (unexpiredRows.isEmpty()) {
                return new SecurityExpiration(SecurityExpiration.Status.EXPIRED, Optional.empty());
            }

            int remaining = expirationHours.get(unexpiredRows.getFirst());
            // Each subsequent provisioned certificate adds a full week of signing coverage.
            long hours = remaining + (unexpiredRows.size() - 1) * SCMS_CERTIFICATE_HOURS;
            var estimate = clock.instant().plus(hours, ChronoUnit.HOURS).truncatedTo(ChronoUnit.HOURS);
            var status = remaining == 254 ? SecurityExpiration.Status.AT_LEAST : SecurityExpiration.Status.ESTIMATED;
            return new SecurityExpiration(status, Optional.of(estimate));
        });
    }

    private Map<Integer, Integer> hours(Ntcip1218Device device, SnmpOid root, int maximum) {
        Map<Integer, Integer> result = new LinkedHashMap<>();
        for (SnmpBinding binding : client.walk(device.target(), root)) {
            if (!binding.oid().isWithin(root)) throw new SnmpException(INVALID_OUTPUT, false);
            String index = binding.oid().value().substring(root.value().length() + 1);
            try {
                int row = Integer.parseInt(index);
                int value = integer(binding.value());
                if (row < 1 || value < 0 || value > maximum || result.put(row, value) != null) throw new IllegalArgumentException();
            } catch (IllegalArgumentException e) { throw new SnmpException(INVALID_OUTPUT, false); }
        }
        return Map.copyOf(result);
    }
    private SnmpValue read(Ntcip1218Device device, String suffix) { return client.get(device.target(), List.of(new SnmpOid(ROOT + suffix))).getFirst().value(); }
    private static int integer(SnmpValue value) {
        if (value instanceof SnmpValue.IntegerValue integer) return integer.value();
        throw new SnmpException(INVALID_OUTPUT, false);
    }
    private static SnmpValue.Octets octets(SnmpValue value) {
        if (value instanceof SnmpValue.Octets octets) return octets;
        throw new SnmpException(INVALID_OUTPUT, false);
    }
    // Shared across helper instances. Only callers for the same address/port wait on each other.
    private <T> T exclusive(Ntcip1218Device device, String name, boolean write, Function<OperationLog, T> action) {
        var target = device.target();
        try (var trace = new OperationLog(log, target, name, write)) {
            trace.step("device_lock");
            try {
                return runWithEndpointLock(target, trace, action);
            } catch (SnmpException failure) {
                trace.failed(failure);
                throw failure;
            } catch (RuntimeException failure) {
                trace.failedLocally();
                throw failure;
            }
        }
    }

    private <T> T runWithEndpointLock(SnmpTarget target, OperationLog trace, Function<OperationLog, T> action) {
        try (var held = LOCKS.acquire(target.agent())) {
            T result = action.apply(trace);
            trace.succeeded();
            return result;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new SnmpException(CANCELLED, false);
        }
    }
}

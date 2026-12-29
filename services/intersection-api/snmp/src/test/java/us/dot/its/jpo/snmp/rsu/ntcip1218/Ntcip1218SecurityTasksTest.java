package us.dot.its.jpo.snmp.rsu.ntcip1218;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import us.dot.its.jpo.snmp.client.*;
import us.dot.its.jpo.snmp.execution.*;
import static org.junit.jupiter.api.Assertions.*;

class Ntcip1218SecurityTasksTest {
    private static final SnmpOid REQUEST = new SnmpOid("1.3.6.1.4.1.1206.4.2.18.8.10.1.5");
    private static final SnmpOid EXPIRATION = new SnmpOid("1.3.6.1.4.1.1206.4.2.18.8.10.1.4");
    private static final Ntcip1218Device DEVICE = new Ntcip1218Device("192.0.2.10",
            new SnmpCredentials("fixture-user", "fixture-auth", "fixture-private"));
    private final Ntcip1218SecurityTasks tasks = new Ntcip1218SecurityTasks(
            Clock.fixed(Instant.parse("2024-01-30T12:34:00Z"), ZoneId.of("+05:30")));

    @ParameterizedTest
    @CsvSource({
            "119, 254, ESTIMATED, 2024-02-11T11:00:00Z",
            "  5, 173, ESTIMATED, 2024-02-06T17:00:00Z",
            "255, 119, ESTIMATED, 2024-02-04T11:00:00Z",
            "255,   0, ESTIMATED, 2024-01-30T12:00:00Z",
            "255, 255, EXPIRED,"
    })
    void estimatesSigningCoverageWithOneWeekPerQueuedCertificate(int firstHours, int secondHours,
            SecurityExpiration.Status status,
            String estimate) throws InterruptedException {
        assertExpiration(firstHours, secondHours, status, estimate);
    }

    // An agent can return the wire-format sentinel even though a weekly active certificate
    // would ordinarily report at most 168 hours. Preserve the lower-bound result in that case.
    @ParameterizedTest
    @CsvSource({
            "254, 254, 2024-02-17T02:00:00Z",
            "255, 254, 2024-02-10T02:00:00Z"
    })
    void reportsLowerBoundWhenFirstUnexpiredRowIsSaturated(int firstHours, int secondHours, String estimate)
            throws InterruptedException {
        assertExpiration(firstHours, secondHours, SecurityExpiration.Status.AT_LEAST, estimate);
    }

    private void assertExpiration(int firstHours, int secondHours, SecurityExpiration.Status status, String estimate)
            throws InterruptedException {
        var agent = new Agent();
        agent.data.put(REQUEST.append(10), new SnmpValue.IntegerValue(48));
        agent.data.put(EXPIRATION.append(2), new SnmpValue.IntegerValue(firstHours));
        agent.data.put(EXPIRATION.append(10), new SnmpValue.IntegerValue(secondHours));

        var result = run(agent);

        assertEquals(SnmpTaskResult.Status.SUCCEEDED, result.status());
        assertEquals(SnmpTaskResult.WriteState.NOT_SUBMITTED, result.writeState());
        assertEquals(1, result.steps().getFirst().commands().size());
        assertTrue(agent.writes.isEmpty());
        assertEquals(new SecurityExpiration(status, Optional.ofNullable(estimate).map(Instant::parse)),
                tasks.expiration(result));
    }

    @Test void reportsNoDataForAnEmptyTable() throws InterruptedException {
        assertEquals(new SecurityExpiration(SecurityExpiration.Status.NO_DATA, Optional.empty()),
                tasks.expiration(run(new Agent())));
    }

    @Test void rejectsOutOfRangeExpirationEvenWhenAnotherRowIsValid() throws InterruptedException {
        var agent = new Agent();
        agent.data.put(EXPIRATION.append(1), new SnmpValue.IntegerValue(119));
        agent.data.put(EXPIRATION.append(2), new SnmpValue.IntegerValue(256));

        var result = run(agent);

        assertEquals(SnmpTaskResult.Status.FAILED, result.status());
        assertEquals(SnmpException.Kind.INVALID_OUTPUT, result.failure().kind());
        assertThrows(IllegalStateException.class, () -> tasks.expiration(result));
    }

    @Test void preservesWalkFailure() throws InterruptedException {
        var agent = new Agent() {
            @Override public List<SnmpBinding> walk(SnmpTarget target, SnmpOid root) {
                throw new SnmpException(SnmpException.Kind.AUTHENTICATION, false);
            }
        };
        var result = run(agent);
        assertEquals(SnmpTaskResult.Status.FAILED, result.status());
        assertEquals(SnmpException.Kind.AUTHENTICATION, result.failure().kind());
        assertThrows(IllegalStateException.class, () -> tasks.expiration(result));
    }

    @Test void countsQueuedCoverageAfterAnExpiredFirstRowWithoutRequestSettings() throws InterruptedException {
        var agent = new Agent();
        agent.data.put(EXPIRATION.append(1), new SnmpValue.IntegerValue(255));
        agent.data.put(EXPIRATION.append(2), new SnmpValue.IntegerValue(119));
        agent.data.put(EXPIRATION.append(3), new SnmpValue.IntegerValue(254));

        var result = run(agent);

        assertEquals(new SecurityExpiration(SecurityExpiration.Status.ESTIMATED,
                Optional.of(Instant.parse("2024-02-11T11:00:00Z"))), tasks.expiration(result));
    }

    private SnmpTaskResult run(Agent agent) throws InterruptedException {
        try (var executor = new SnmpTaskExecutor(agent, new SnmpExecutorOptions(1, 0, Duration.ofSeconds(5)))) {
            return executor.submit(tasks.readExpiration(DEVICE), SnmpTaskOptions.defaults()).await();
        }
    }

    private static class Agent extends Ntcip1218ClientTest.MemoryAgent {
        @Override public SnmpClient scoped(SnmpCallContext context) { return this; }
    }
}

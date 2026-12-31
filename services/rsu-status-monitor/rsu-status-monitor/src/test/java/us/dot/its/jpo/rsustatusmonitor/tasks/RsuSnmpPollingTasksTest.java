package us.dot.its.jpo.rsustatusmonitor.tasks;

import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import java.math.BigInteger;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.mockito.ArgumentCaptor;
import us.dot.its.jpo.geojsonconverter.partitioner.RsuIntersectionKey;
import us.dot.its.jpo.rsustatusmonitor.models.postgres.derived.RsuSnmpCredentials;
import us.dot.its.jpo.rsustatusmonitor.models.snmp.RsuState;
import us.dot.its.jpo.rsustatusmonitor.services.KafkaProducerService;
import us.dot.its.jpo.rsustatusmonitor.services.PostgresService;
import us.dot.its.jpo.rsustatusmonitor.services.RsuSnmpPollService;
import us.dot.its.jpo.rsustatusmonitor.snmp.SnmpProperties;
import us.dot.its.jpo.snmp.client.SnmpBinding;
import us.dot.its.jpo.snmp.client.SnmpCallContext;
import us.dot.its.jpo.snmp.client.SnmpClient;
import us.dot.its.jpo.snmp.client.SnmpException;
import us.dot.its.jpo.snmp.client.SnmpOid;
import us.dot.its.jpo.snmp.client.SnmpTarget;
import us.dot.its.jpo.snmp.client.SnmpValue;
import us.dot.its.jpo.snmp.execution.SnmpExecutorOptions;
import us.dot.its.jpo.snmp.execution.SnmpTaskExecutor;
import us.dot.its.jpo.snmp.rsu.ntcip1218.Ntcip1218SecurityTasks;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@Timeout(15)
class RsuSnmpPollingTasksTest {
    private static final Instant ESTIMATE = Instant.parse("2026-12-15T11:00:00Z");
    private final PostgresService postgres = mock(PostgresService.class);
    private final KafkaProducerService kafka = mock(KafkaProducerService.class);
    private final SimpleMeterRegistry meters = new SimpleMeterRegistry();
    private final Agent agent = new Agent();

    @Test void scmsOnlyAppendsEverySuccessfulEstimateAndSkipsExpiredMissingAndFailedReads() {
        when(postgres.getRsusWithCredentials()).thenReturn(List.of(
                rsu(1, "101"), rsu(1, "102"), rsu(2, null), rsu(3, null), rsu(4, null), rsu(5, null)));
        try (var executor = executor()) {
            var task = monitor(executor, false, true);
            task.pollRsuOperationalMetrics();
            task.pollScmsExpiration();
            task.pollScmsExpiration();
        }

        verify(postgres, times(2)).appendScmsExpiration(eq(1), any(Instant.class), eq(ESTIMATE));
        verify(postgres, times(2)).appendScmsExpiration(eq(5), any(Instant.class),
                eq(Instant.parse("2026-12-14T02:00:00Z")));
        verify(postgres, never()).appendScmsExpiration(intThat(id -> id >= 2 && id <= 4), any(), any());
        assertEquals(2, outcome("scms_expiration", "expired"));
        assertEquals(2, outcome("scms_expiration", "no_data"));
        assertEquals(2, outcome("scms_expiration", "timeout"));
        assertEquals(2, outcome("scms_expiration", "at_least"));
        assertEquals(0, agent.gets.get());
        verifyNoInteractions(kafka);
    }

    @Test void readsThreeOperationalMetricOidsTogetherAndPreservesPartialDataForEachIntersection() {
        when(postgres.getRsusWithCredentials()).thenReturn(List.of(rsu(1, "101"), rsu(1, "102"),
                new RsuSnmpCredentials(2, "192.0.2.2", null, null, null, "1218", null),
                new RsuSnmpCredentials(3, "192.0.2.3", "user", "fixture-password", null, "41", null)));
        try (var executor = executor()) {
            monitor(executor).pollRsuOperationalMetrics();
        }

        assertEquals(1, agent.gets.get());
        var states = org.mockito.ArgumentCaptor.forClass(RsuState.class);
        verify(kafka, times(2)).sendRsuStatus(any(), states.capture());
        assertEquals(List.of("101", "102"), states.getAllValues().stream().map(RsuState::getIntersectionID).toList());
        for (var state : states.getAllValues()) {
            assertEquals(4_000_000_000L, state.getUptime());
            assertNull(state.getTemperature());
            assertEquals(3, state.getMode());
        }
        assertEquals(1, outcome("operational_metrics", "partial"));
        assertEquals(1, outcome("operational_metrics", "invalid_target"));
    }

    @Test void disabledScmsDoesNotPollInventory() {
        try (var executor = executor()) {
            monitor(executor).pollScmsExpiration();
        }
        verifyNoInteractions(postgres, kafka);
    }

    @Test void submitsIndependentEndpointsBeforeWaitingForBatchResults() {
        when(postgres.getRsusWithCredentials()).thenReturn(List.of(rsu(1, null), rsu(2, null)));
        agent.operationalMetricPeers = new CountDownLatch(2);
        try (var executor = executor()) {
            monitor(executor).pollRsuOperationalMetrics();
        }

        assertEquals(2, outcome("operational_metrics", "partial"));
        verify(kafka, times(2)).sendRsuStatus(any(), any());
    }

    @Test
    void refillsTheSlotAfterAnEmptyResponseWhileAnOfflineDeviceIsPending() {
        when(postgres.getRsusWithCredentials()).thenReturn(List.of(rsu(1, null), rsu(2, null), rsu(3, null)));
        var missing = new SnmpValue.ExceptionValue(SnmpValue.ExceptionValue.Kind.NO_SUCH_INSTANCE);
        agent.unreachable = Set.of("192.0.2.1");
        agent.operationalMetricPeers = new CountDownLatch(2);
        agent.healthyPollStarted = new CountDownLatch(1);
        agent.readings = Map.of(
                "192.0.2.2", List.of(missing, missing, missing),
                "192.0.2.3", List.of(new SnmpValue.IntegerValue(120), new SnmpValue.IntegerValue(-1),
                        new SnmpValue.IntegerValue(3)));

        try (var executor = executor()) {
            monitor(executor).pollRsuOperationalMetrics();
        }

        var key = ArgumentCaptor.forClass(RsuIntersectionKey.class);
        var state = ArgumentCaptor.forClass(RsuState.class);
        verify(kafka).sendRsuStatus(key.capture(), state.capture());
        assertEquals("192.0.2.3", key.getValue().getRsuId());
        assertEquals(-1, key.getValue().getIntersectionId());
        assertEquals("192.0.2.3", state.getValue().getRsuIP());
        assertEquals(120L, state.getValue().getUptime());
        assertEquals(-1.0, state.getValue().getTemperature());
        assertEquals(3, state.getValue().getMode());
        assertEquals(1, outcome("operational_metrics", "timeout"));
        assertEquals(1, outcome("operational_metrics", "no_data"));
        assertEquals(1, outcome("operational_metrics", "succeeded"));
    }

    private SnmpTaskExecutor executor() {
        return new SnmpTaskExecutor(agent, new SnmpExecutorOptions(2, 4, Duration.ofSeconds(2)));
    }

    private RsuSnmpPollingTasks monitor(SnmpTaskExecutor executor) {
        return monitor(executor, true, false);
    }

    private RsuSnmpPollingTasks monitor(SnmpTaskExecutor executor, boolean operationalMetricsEnabled, boolean scmsEnabled) {
        var properties = new SnmpProperties(2, 5000, 161, 2);
        var security = new Ntcip1218SecurityTasks(Clock.fixed(Instant.parse("2026-12-03T12:34:00Z"), ZoneOffset.UTC));
        return new RsuSnmpPollingTasks(postgres, new RsuSnmpPollService(kafka, postgres, security),
                executor, properties, meters, operationalMetricsEnabled, scmsEnabled);
    }

    private double outcome(String operation, String outcome) {
        return meters.get("rsu.snmp.poll").tags("operation", operation, "outcome", outcome).counter().count();
    }

    private static RsuSnmpCredentials rsu(int id, String intersection) {
        return new RsuSnmpCredentials(id, "192.0.2." + id, "user", "fixture-password", null, "1218", intersection);
    }

    private static class Agent implements SnmpClient {
        private final AtomicInteger gets = new AtomicInteger();
        private CountDownLatch operationalMetricPeers;
        private CountDownLatch healthyPollStarted;
        private Set<String> unreachable = Set.of();
        private Map<String, List<SnmpValue>> readings = Map.of();

        @Override public SnmpClient scoped(SnmpCallContext scope) { return this; }
        @Override public int concurrencyLimit() { return 2; }

        @Override public List<SnmpBinding> get(SnmpTarget target, List<SnmpOid> oids) {
            gets.incrementAndGet();
            if (operationalMetricPeers != null) {
                operationalMetricPeers.countDown();
                try {
                    // The second request releases both workers. The timeout only guards against serial execution.
                    if (!operationalMetricPeers.await(5, TimeUnit.SECONDS)) throw new SnmpException(SnmpException.Kind.TIMEOUT, false);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    throw new SnmpException(SnmpException.Kind.CANCELLED, false);
                }
            }
            assertEquals(List.of("1.3.6.1.4.1.1206.4.2.18.12.1.0", "1.3.6.1.4.1.1206.4.2.18.12.2.0",
                    "1.3.6.1.4.1.1206.4.2.18.16.3.0"), oids.stream().map(SnmpOid::value).toList());
            if (healthyPollStarted != null && target.address().equals("192.0.2.3")) {
                healthyPollStarted.countDown();
            }
            if (unreachable.contains(target.address())) {
                if (healthyPollStarted != null) {
                    try {
                        assertTrue(healthyPollStarted.await(5, TimeUnit.SECONDS),
                                "The healthy device should start while the offline poll is pending");
                    } catch (InterruptedException e) {
                        Thread.currentThread().interrupt();
                        throw new SnmpException(SnmpException.Kind.CANCELLED, false);
                    }
                }
                throw new SnmpException(SnmpException.Kind.TIMEOUT, false);
            }
            var values = readings.get(target.address());
            if (values != null) {
                return List.of(new SnmpBinding(oids.get(0), values.get(0)),
                        new SnmpBinding(oids.get(1), values.get(1)), new SnmpBinding(oids.get(2), values.get(2)));
            }
            return List.of(new SnmpBinding(oids.get(0),
                            new SnmpValue.UnsignedValue(SnmpValue.UnsignedValue.Kind.COUNTER32, BigInteger.valueOf(4_000_000_000L))),
                    new SnmpBinding(oids.get(1), new SnmpValue.ExceptionValue(SnmpValue.ExceptionValue.Kind.NO_SUCH_INSTANCE)),
                    new SnmpBinding(oids.get(2), new SnmpValue.IntegerValue(3)));
        }

        @Override public List<SnmpBinding> walk(SnmpTarget target, SnmpOid root) {
            if (target.address().endsWith(".1") && root.value().endsWith(".4")) {
                return List.of(new SnmpBinding(root.append(1), new SnmpValue.IntegerValue(119)),
                        new SnmpBinding(root.append(2), new SnmpValue.IntegerValue(254)));
            }
            if (target.address().endsWith(".3")) return List.of();
            if (target.address().endsWith(".4")) throw new SnmpException(SnmpException.Kind.TIMEOUT, false);
            int hours = 119;
            if (root.value().endsWith(".5")) hours = 168;
            else if (target.address().endsWith(".2")) hours = 255;
            // Exercise the monitor's handling of a lower bound from the first unexpired row.
            else if (target.address().endsWith(".5")) hours = 254;
            return List.of(new SnmpBinding(root.append(1), new SnmpValue.IntegerValue(hours)));
        }

        @Override public List<SnmpBinding> getNext(SnmpTarget target, List<SnmpOid> oids) {
            throw new UnsupportedOperationException();
        }

        @Override public List<SnmpBinding> set(SnmpTarget target, List<SnmpBinding> bindings) {
            throw new UnsupportedOperationException();
        }
    }
}

package us.dot.its.jpo.rsustatusmonitor.tasks;

import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import java.math.BigInteger;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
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

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class RsuSnmpPollingTasksTest {
    private final PostgresService postgres = mock(PostgresService.class);
    private final KafkaProducerService kafka = mock(KafkaProducerService.class);
    private final SimpleMeterRegistry meters = new SimpleMeterRegistry();
    private final Agent agent = new Agent();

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

    @Test void submitsIndependentEndpointsBeforeWaitingForBatchResults() {
        when(postgres.getRsusWithCredentials()).thenReturn(List.of(rsu(1, null), rsu(2, null)));
        agent.operationalMetricPeers = new CountDownLatch(2);
        try (var executor = executor()) {
            monitor(executor).pollRsuOperationalMetrics();
        }

        assertEquals(2, outcome("operational_metrics", "partial"));
        verify(kafka, times(2)).sendRsuStatus(any(), any());
    }

    private SnmpTaskExecutor executor() {
        return new SnmpTaskExecutor(agent, new SnmpExecutorOptions(2, 4, Duration.ofSeconds(2)));
    }

    private RsuSnmpPollingTasks monitor(SnmpTaskExecutor executor) {
        var properties = new SnmpProperties();
        properties.setConcurrency(2);
        return new RsuSnmpPollingTasks(postgres, new RsuSnmpPollService(kafka),
                executor, properties, meters);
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

        @Override public SnmpClient scoped(SnmpCallContext scope) { return this; }
        @Override public int concurrencyLimit() { return 2; }

        @Override public List<SnmpBinding> get(SnmpTarget target, List<SnmpOid> oids) {
            gets.incrementAndGet();
            if (operationalMetricPeers != null) {
                operationalMetricPeers.countDown();
                try {
                    if (!operationalMetricPeers.await(5, TimeUnit.SECONDS)) throw new SnmpException(SnmpException.Kind.TIMEOUT, false);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    throw new SnmpException(SnmpException.Kind.CANCELLED, false);
                }
            }
            assertEquals(List.of("1.3.6.1.4.1.1206.4.2.18.12.1.0", "1.3.6.1.4.1.1206.4.2.18.12.2.0",
                    "1.3.6.1.4.1.1206.4.2.18.16.3.0"), oids.stream().map(SnmpOid::value).toList());
            return List.of(new SnmpBinding(oids.get(0),
                            new SnmpValue.UnsignedValue(SnmpValue.UnsignedValue.Kind.COUNTER32, BigInteger.valueOf(4_000_000_000L))),
                    new SnmpBinding(oids.get(1), new SnmpValue.ExceptionValue(SnmpValue.ExceptionValue.Kind.NO_SUCH_INSTANCE)),
                    new SnmpBinding(oids.get(2), new SnmpValue.IntegerValue(3)));
        }

        @Override public List<SnmpBinding> walk(SnmpTarget target, SnmpOid root) {
            throw new UnsupportedOperationException();
        }

        @Override public List<SnmpBinding> getNext(SnmpTarget target, List<SnmpOid> oids) {
            throw new UnsupportedOperationException();
        }

        @Override public List<SnmpBinding> set(SnmpTarget target, List<SnmpBinding> bindings) {
            throw new UnsupportedOperationException();
        }
    }
}

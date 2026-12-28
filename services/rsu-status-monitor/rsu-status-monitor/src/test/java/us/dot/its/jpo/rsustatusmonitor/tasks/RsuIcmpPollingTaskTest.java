package us.dot.its.jpo.rsustatusmonitor.tasks;

import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.stream.Collectors;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import us.dot.its.jpo.rsustatusmonitor.services.IcmpProbe;
import us.dot.its.jpo.rsustatusmonitor.services.IcmpProbe.Outcome;
import us.dot.its.jpo.rsustatusmonitor.services.PingRepository;
import us.dot.its.jpo.rsustatusmonitor.services.PingRepository.Observation;
import us.dot.its.jpo.rsustatusmonitor.services.PingRepository.Target;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

@Timeout(10)
class RsuIcmpPollingTaskTest {

    @Test
    void refillsAnAvailableSlotWhileAnotherProbeIsPendingAndOnlyWritesKnownOutcomes() throws Exception {
        var repository = mock(PingRepository.class);
        var probe = mock(IcmpProbe.class);
        var slow = new Target(1, "192.0.2.1");
        var offline = new Target(2, "192.0.2.2");
        var failed = new Target(3, "192.0.2.3");
        var thirdStarted = new CountDownLatch(1);
        when(repository.targets()).thenReturn(List.of(slow, offline, failed));
        when(probe.ping(slow.address(), 2, 2)).thenAnswer(call -> {
            // The third probe must run before the first one can finish.
            assertTrue(thirdStarted.await(5, TimeUnit.SECONDS));
            return Outcome.REACHABLE;
        });
        when(probe.ping(offline.address(), 2, 2)).thenReturn(Outcome.UNREACHABLE);
        when(probe.ping(failed.address(), 2, 2)).thenAnswer(call -> {
            thirdStarted.countDown();
            return Outcome.ERROR;
        });

        var meters = new SimpleMeterRegistry();
        new RsuIcmpPollingTask(repository, probe, meters, 2, 2, 2).pollReachability();

        verify(repository).append(argThat(observations -> {
            var results = observations.stream()
                    .collect(Collectors.toMap(Observation::target, Observation::reachable));
            return results.equals(Map.of(slow, true, offline, false));
        }));
        assertEquals(1, meters.get("rsu.icmp.probe").tag("outcome", "reachable").counter().count());
        assertEquals(1, meters.get("rsu.icmp.probe").tag("outcome", "unreachable").counter().count());
        assertEquals(1, meters.get("rsu.icmp.probe").tag("outcome", "error").counter().count());
    }
}

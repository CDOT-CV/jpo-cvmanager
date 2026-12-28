package us.dot.its.jpo.rsustatusmonitor.tasks;

import io.micrometer.core.instrument.MeterRegistry;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorCompletionService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import us.dot.its.jpo.rsustatusmonitor.services.IcmpProbe;
import us.dot.its.jpo.rsustatusmonitor.services.IcmpProbe.Outcome;
import us.dot.its.jpo.rsustatusmonitor.services.PingRepository;
import us.dot.its.jpo.rsustatusmonitor.services.PingRepository.Observation;
import us.dot.its.jpo.rsustatusmonitor.services.PingRepository.Target;

@Component
@ConditionalOnProperty(prefix = "enable", name = {"monitoring", "icmp-monitoring"}, havingValue = "true")
@Slf4j
public class RsuIcmpPollingTask {
    private final PingRepository repository;
    private final IcmpProbe probe;
    private final MeterRegistry meters;
    private final int maxConcurrency;
    private final int timeoutSeconds;
    private final int attempts;

    public RsuIcmpPollingTask(PingRepository repository, IcmpProbe probe, MeterRegistry meters,
            @Value("${monitor.icmp-max-concurrency}") int maxConcurrency,
            @Value("${monitor.icmp-timeout-seconds}") int timeoutSeconds,
            @Value("${monitor.icmp-attempts}") int attempts) {
        if (maxConcurrency < 1 || maxConcurrency > 120 || timeoutSeconds < 1 || timeoutSeconds > 30
                || attempts < 1 || attempts > 5) {
            throw new IllegalArgumentException("ICMP polling requires 1–120 concurrent probes, 1–30 timeout seconds and 1–5 attempts");
        }
        this.repository = repository;
        this.probe = probe;
        this.meters = meters;
        this.maxConcurrency = maxConcurrency;
        this.timeoutSeconds = timeoutSeconds;
        this.attempts = attempts;
    }

    @Scheduled(fixedRateString = "${monitor.icmp-interval}")
    public void pollReachability() {
        var targets = repository.targets();
        if (targets.isEmpty()) {
            return;
        }
        int concurrency = Math.min(targets.size(), Math.min(maxConcurrency, Math.max(20, targets.size() / 8)));
        var remaining = targets.iterator();
        var observations = new ArrayList<Observation>();
        var workers = Executors.newFixedThreadPool(concurrency);

        try {
            var completed = new ExecutorCompletionService<ProbeResult>(workers);
            for (int i = 0; i < concurrency; i++) {
                submit(completed, remaining.next());
            }
            for (int i = 0; i < targets.size(); i++) {
                var result = completed.take();
                // Refill the slot immediately, even when a different RSU is still waiting for a reply.
                if (remaining.hasNext()) {
                    submit(completed, remaining.next());
                }
                collect(result, observations);
            }
            repository.append(observations);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } finally {
            workers.shutdownNow();
        }
    }

    private void submit(ExecutorCompletionService<ProbeResult> completed, Target target) {
        completed.submit(() -> new ProbeResult(target, probe.ping(target.address(), timeoutSeconds, attempts), Instant.now()));
    }

    private void collect(Future<ProbeResult> completed, List<Observation> observations) throws InterruptedException {
        ProbeResult result;
        try {
            result = completed.get();
        } catch (ExecutionException e) {
            record(Outcome.ERROR);
            log.warn("ICMP probe worker failed", e.getCause());
            return;
        }

        record(result.outcome());
        if (result.outcome() == Outcome.ERROR) {
            log.warn("ICMP probe could not determine reachability for RSU {}", result.target().rsuId());
        } else {
            observations.add(new Observation(result.target(), result.observedAt(), result.outcome() == Outcome.REACHABLE));
        }
    }

    private void record(Outcome outcome) {
        meters.counter("rsu.icmp.probe", "outcome", outcome.name().toLowerCase(Locale.ROOT)).increment();
    }

    private record ProbeResult(Target target, Outcome outcome, Instant observedAt) {}
}

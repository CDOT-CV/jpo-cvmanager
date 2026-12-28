package us.dot.its.jpo.rsustatusmonitor.tasks;

import io.micrometer.core.instrument.MeterRegistry;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.function.BiFunction;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import us.dot.its.jpo.rsustatusmonitor.models.postgres.derived.RsuSnmpCredentials;
import us.dot.its.jpo.rsustatusmonitor.services.PostgresService;
import us.dot.its.jpo.rsustatusmonitor.services.RsuSnmpPollService;
import us.dot.its.jpo.rsustatusmonitor.snmp.SnmpProperties;
import us.dot.its.jpo.snmp.client.SnmpCredentials;
import us.dot.its.jpo.snmp.client.SnmpRequestPolicy;
import us.dot.its.jpo.snmp.execution.SnmpTask;
import us.dot.its.jpo.snmp.execution.SnmpTaskExecutor;
import us.dot.its.jpo.snmp.execution.SnmpTaskHandle;
import us.dot.its.jpo.snmp.execution.SnmpTaskOptions;
import us.dot.its.jpo.snmp.execution.SnmpTaskResult;
import us.dot.its.jpo.snmp.rsu.ntcip1218.Ntcip1218Device;

/** Schedules inventory-based SNMP polls and handles each device result independently. */
@Component
@ConditionalOnProperty(name = "enable.monitoring", havingValue = "true")
@Slf4j
public class RsuSnmpPollingTasks {

    private final PostgresService postgres;
    private final RsuSnmpPollService pollService;
    private final SnmpTaskExecutor executor;
    private final SnmpProperties properties;
    private final MeterRegistry meters;
    private final boolean operationalMetricsEnabled;
    private final boolean scmsEnabled;
    private final SnmpTaskOptions options;

    public RsuSnmpPollingTasks(PostgresService postgres, RsuSnmpPollService pollService, SnmpTaskExecutor executor,
            SnmpProperties properties, MeterRegistry meters,
            @Value("${enable.operational-metrics:true}") boolean operationalMetricsEnabled,
            @Value("${enable.scms-monitoring:false}") boolean scmsEnabled) {
        this.postgres = postgres;
        this.pollService = pollService;
        this.executor = executor;
        this.properties = properties;
        this.meters = meters;
        this.operationalMetricsEnabled = operationalMetricsEnabled;
        this.scmsEnabled = scmsEnabled;

        var defaults = SnmpTaskOptions.defaults();
        var policy = new SnmpRequestPolicy(Duration.ofMillis(properties.timeout()), properties.retries(), true);
        options = new SnmpTaskOptions(defaults.queueTimeout(), defaults.executionTimeout(), policy, defaults.maxRequests());
    }

    @Scheduled(fixedDelayString = "${monitor.interval}")
    public void pollRsuOperationalMetrics() {
        if (operationalMetricsEnabled) {
            pollFleet("operational_metrics", pollService::buildOperationalMetricsTask, pollService::publishOperationalMetrics);
        }
    }

    @Scheduled(fixedDelayString = "${monitor.scms-interval}")
    public void pollScmsExpiration() {
        if (scmsEnabled) {
            pollFleet("scms_expiration", pollService::buildScmsExpirationTask, pollService::storeScmsExpiration);
        }
    }

    private void pollFleet(String operation, Function<Ntcip1218Device, SnmpTask> buildTask,
            BiFunction<List<RsuSnmpCredentials>, SnmpTaskResult, String> onSuccess) {
        // The inventory join can produce more than one row for an RSU mapped to several intersections.
        var inventory = postgres.getRsusWithCredentials().stream()
                .filter(rsu -> "1218".equals(rsu.getProtocol_code()))
                .collect(Collectors.groupingBy(RsuSnmpCredentials::getRsu_id, LinkedHashMap::new, Collectors.toList()));
        var pending = new ArrayList<PendingPoll>();

        try {
            for (var rows : inventory.values()) {
                var device = createDevice(operation, rows.getFirst());
                if (device == null) {
                    continue;
                }

                // Submit the whole batch before waiting so independent endpoints can run concurrently.
                pending.add(new PendingPoll(rows, executor.submit(buildTask.apply(device), options)));
                if (pending.size() == properties.concurrency()) {
                    awaitBatch(operation, pending, onSuccess);
                    pending.clear();
                }
            }

            awaitBatch(operation, pending, onSuccess);
        } catch (InterruptedException e) {
            pending.forEach(poll -> poll.handle().cancel());
            Thread.currentThread().interrupt();
        }
    }

    private Ntcip1218Device createDevice(String operation, RsuSnmpCredentials rsu) {
        try {
            var credentials = new SnmpCredentials(rsu.getUsername(), rsu.getPassword(), rsu.getEncrypt_password());
            return new Ntcip1218Device(rsu.getIpv4_address(), properties.port(), credentials);
        } catch (IllegalArgumentException e) {
            recordOutcome(operation, "invalid_target");
            log.warn("Cannot schedule {} SNMP poll for RSU {}: invalid endpoint or credentials", operation, rsu.getRsu_id());
            return null;
        }
    }

    private void awaitBatch(String operation, List<PendingPoll> batch,
            BiFunction<List<RsuSnmpCredentials>, SnmpTaskResult, String> onSuccess) throws InterruptedException {
        for (var poll : batch) {
            var result = poll.handle().await();
            int rsuId = poll.inventory().getFirst().getRsu_id();

            if (result.status() != SnmpTaskResult.Status.SUCCEEDED) {
                var outcome = result.failure() == null ? result.status().name() : result.failure().kind().name();
                recordOutcome(operation, outcome.toLowerCase(Locale.ROOT));
                log.warn("{} SNMP poll for RSU {} ended with {} ({})", operation, rsuId, result.status(), outcome);
                continue;
            }

            try {
                var outcome = onSuccess.apply(poll.inventory(), result);
                recordOutcome(operation, outcome);
                log.debug("{} SNMP poll for RSU {} returned {}", operation, rsuId, outcome);
            } catch (RuntimeException e) {
                recordOutcome(operation, "write_error");
                log.error("Could not save {} poll result for RSU {}", operation, rsuId, e);
            }
        }
    }

    private void recordOutcome(String operation, String outcome) {
        meters.counter("rsu.snmp.poll", "operation", operation, "outcome", outcome).increment();
    }

    private record PendingPoll(List<RsuSnmpCredentials> inventory, SnmpTaskHandle handle) {}
}

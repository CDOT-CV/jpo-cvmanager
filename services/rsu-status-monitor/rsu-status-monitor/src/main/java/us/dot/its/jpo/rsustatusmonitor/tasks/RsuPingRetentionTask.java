package us.dot.its.jpo.rsustatusmonitor.tasks;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import us.dot.its.jpo.rsustatusmonitor.services.PingRepository;

@Component
@ConditionalOnProperty(prefix = "enable", name = {"monitoring", "ping-retention"}, havingValue = "true")
@Slf4j
public class RsuPingRetentionTask {
    private final PingRepository repository;
    private final int retentionHours;

    public RsuPingRetentionTask(PingRepository repository, @Value("${monitor.ping-retention-hours}") int retentionHours) {
        if (retentionHours < 1) {
            throw new IllegalArgumentException("Ping retention must be at least one hour");
        }
        this.repository = repository;
        this.retentionHours = retentionHours;
    }

    @Scheduled(cron = "0 0 0 * * *", zone = "UTC")
    public void purgePingHistory() {
        var cutoff = Instant.now().minus(retentionHours, ChronoUnit.HOURS);
        int removed = repository.purgeBefore(cutoff);
        log.info("Purged {} ping observations older than {}", removed, cutoff);
    }
}

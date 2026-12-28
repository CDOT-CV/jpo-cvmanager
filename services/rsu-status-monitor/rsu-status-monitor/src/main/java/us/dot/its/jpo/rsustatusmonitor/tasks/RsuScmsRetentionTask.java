package us.dot.its.jpo.rsustatusmonitor.tasks;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import us.dot.its.jpo.rsustatusmonitor.services.PostgresService;

@Component
@ConditionalOnProperty(prefix = "enable", name = {"monitoring", "scms-retention"}, havingValue = "true")
@Slf4j
public class RsuScmsRetentionTask {
    private final PostgresService repository;
    private final int retentionHours;

    public RsuScmsRetentionTask(PostgresService repository, @Value("${monitor.scms-retention-hours}") int retentionHours) {
        if (retentionHours < 1) {
            throw new IllegalArgumentException("SCMS retention must be at least one hour");
        }
        this.repository = repository;
        this.retentionHours = retentionHours;
    }

    @Scheduled(cron = "0 0 0 * * *", zone = "UTC")
    public void purgeScmsHistory() {
        var cutoff = Instant.now().minus(retentionHours, ChronoUnit.HOURS);
        int removed = repository.purgeScmsHistoryBefore(cutoff);
        log.info("Purged {} SCMS observations older than {}", removed, cutoff);
    }
}

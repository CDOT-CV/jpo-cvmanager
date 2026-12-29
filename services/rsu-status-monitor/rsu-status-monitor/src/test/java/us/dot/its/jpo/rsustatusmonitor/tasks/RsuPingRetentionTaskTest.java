package us.dot.its.jpo.rsustatusmonitor.tasks;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;

import java.time.Duration;
import java.time.Instant;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.boot.test.context.ConfigDataApplicationContextInitializer;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import us.dot.its.jpo.rsustatusmonitor.services.PingRepository;

class RsuPingRetentionTaskTest {
    private final PingRepository repository = mock(PingRepository.class);
    private final ApplicationContextRunner contextRunner = new ApplicationContextRunner()
            .withInitializer(new ConfigDataApplicationContextInitializer())
            .withBean(PingRepository.class, () -> repository)
            .withUserConfiguration(RsuPingRetentionTask.class);

    @Test
    void enablingIcmpUsesASevenDayCutoffByDefault() {
        contextRunner.withPropertyValues("RSU_STATUS_MONITOR_ENABLE_ICMP=true")
                .run(context -> assertCutoff(context.getBean(RsuPingRetentionTask.class), Duration.ofDays(7)));
    }

    @Test
    void explicitRetentionWindowOverridesTheDefault() {
        contextRunner.withPropertyValues("RSU_STATUS_MONITOR_ENABLE_ICMP=true", "STALE_PERIOD=48")
                .run(context -> assertCutoff(context.getBean(RsuPingRetentionTask.class), Duration.ofHours(48)));
    }

    @Test
    void letsDeploymentsKeepCleanupDisabledWhenIcmpIsEnabled() {
        contextRunner.withPropertyValues("RSU_STATUS_MONITOR_ENABLE_ICMP=true",
                        "RSU_STATUS_MONITOR_ENABLE_PING_RETENTION=false")
                .run(context -> assertThat(context).doesNotHaveBean(RsuPingRetentionTask.class));
    }

    @Test
    void rejectsNonPositiveRetentionBeforeAccessingPostgres() {
        assertThrows(IllegalArgumentException.class, () -> new RsuPingRetentionTask(repository, 0));
        verifyNoInteractions(repository);
    }

    private void assertCutoff(RsuPingRetentionTask retention, Duration window) {
        var before = Instant.now();
        retention.purgePingHistory();
        var after = Instant.now();

        var cutoff = ArgumentCaptor.forClass(Instant.class);
        verify(repository).purgeBefore(cutoff.capture());
        assertThat(cutoff.getValue()).isBetween(before.minus(window), after.minus(window));
    }
}

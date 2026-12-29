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
import us.dot.its.jpo.rsustatusmonitor.services.PostgresService;

class RsuScmsRetentionTaskTest {

    private final PostgresService repository = mock(PostgresService.class);
    private final ApplicationContextRunner contextRunner = new ApplicationContextRunner()
            .withInitializer(new ConfigDataApplicationContextInitializer())
            .withInitializer(context -> context.getBeanFactory().registerSingleton("postgresService", repository))
            .withUserConfiguration(RsuScmsRetentionTask.class);

    @Test
    void enablingScmsUsesASevenDayCutoffByDefault() {
        contextRunner.withPropertyValues("RSU_STATUS_MONITOR_ENABLE_SCMS=true").run(context -> {
            var retention = Duration.ofDays(7);
            var before = Instant.now();
            context.getBean(RsuScmsRetentionTask.class).purgeScmsHistory();
            var after = Instant.now();

            var cutoff = ArgumentCaptor.forClass(Instant.class);
            verify(repository).purgeScmsHistoryBefore(cutoff.capture());
            assertThat(cutoff.getValue()).isBetween(before.minus(retention), after.minus(retention));
        });
    }

    @Test
    void leavesCleanupDisabledWhenScmsIsOff() {
        contextRunner.withPropertyValues("RSU_STATUS_MONITOR_ENABLE_SCMS=false")
                .run(context -> assertThat(context).doesNotHaveBean(RsuScmsRetentionTask.class));
    }

    @Test
    void explicitOverrideDisablesCleanupWhileScmsIsOn() {
        contextRunner.withPropertyValues("RSU_STATUS_MONITOR_ENABLE_SCMS=true",
                        "RSU_STATUS_MONITOR_ENABLE_SCMS_RETENTION=false")
                .run(context -> assertThat(context).doesNotHaveBean(RsuScmsRetentionTask.class));
    }

    @Test
    void rejectsNonPositiveRetentionBeforeAccessingPostgres() {
        assertThrows(IllegalArgumentException.class, () -> new RsuScmsRetentionTask(repository, 0));
        verifyNoInteractions(repository);
    }
}

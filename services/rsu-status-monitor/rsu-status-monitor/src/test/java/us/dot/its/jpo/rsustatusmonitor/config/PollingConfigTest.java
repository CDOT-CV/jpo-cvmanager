package us.dot.its.jpo.rsustatusmonitor.config;

import java.time.Duration;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import us.dot.its.jpo.rsustatusmonitor.snmp.SnmpProperties;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class PollingConfigTest {

    @Test
    void bindsSnmpOverridesAndKeepsDefaultsForUnsetProperties() {
        new ApplicationContextRunner()
                .withUserConfiguration(PollingConfig.class)
                .withPropertyValues("rsu-status-monitor.snmp.concurrency=8", "rsu-status-monitor.snmp.port=1161")
                .run(context -> assertThat(context.getBean(SnmpProperties.class))
                        .isEqualTo(new SnmpProperties(2, 5000, 1161, 8)));
    }

    @Test
    void keepsTheDefaultDeadlineForShortReads() {
        var options = new SnmpProperties(2, 5000, 161, 24).taskOptions();

        assertThat(options.executionTimeout()).isEqualTo(Duration.ofSeconds(60));
    }

    @Test
    void givesLongReadsTheirFullRetryBudgetAndTimeForDiscovery() {
        var options = new SnmpProperties(2, 30_000, 161, 24).taskOptions();

        assertThat(options.requestPolicy().requestTimeout()).isEqualTo(Duration.ofSeconds(30));
        assertThat(options.requestPolicy().readRetries()).isEqualTo(2);
        assertThat(options.executionTimeout()).isGreaterThan(Duration.ofSeconds(90));
    }

    @Test
    void rejectsACombinedBudgetBeyondTheLibraryLimit() {
        assertThatThrownBy(() -> new SnmpProperties(2, 30_000_000, 161, 24).taskOptions())
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("execution budget longer than one day");
    }
}

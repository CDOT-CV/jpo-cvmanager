package us.dot.its.jpo.rsustatusmonitor.config;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import us.dot.its.jpo.rsustatusmonitor.snmp.SnmpProperties;

import static org.assertj.core.api.Assertions.assertThat;

class PollingConfigTest {

    @Test
    void bindsSnmpOverridesAndKeepsDefaultsForUnsetProperties() {
        new ApplicationContextRunner()
                .withUserConfiguration(PollingConfig.class)
                .withPropertyValues("rsu-status-monitor.snmp.concurrency=8", "rsu-status-monitor.snmp.port=1161")
                .run(context -> assertThat(context.getBean(SnmpProperties.class))
                        .isEqualTo(new SnmpProperties(2, 5000, 1161, 8)));
    }
}

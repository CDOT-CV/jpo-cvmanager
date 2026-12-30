package us.dot.its.jpo.rsustatusmonitor.snmp;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;
import us.dot.its.jpo.snmp.client.SnmpRequestPolicy;
import us.dot.its.jpo.snmp.execution.SnmpTaskOptions;

/** Configuration for scheduled SNMP reads. */
@ConfigurationProperties(prefix = "rsu-status-monitor.snmp")
public record SnmpProperties(
        @DefaultValue("2") int retries,
        @DefaultValue("5000") int timeout,
        @DefaultValue("161") int port,
        @DefaultValue("24") int concurrency) {

    public SnmpTaskOptions taskOptions() {
        var defaults = SnmpTaskOptions.defaults();
        var policy = new SnmpRequestPolicy(Duration.ofMillis(timeout), retries, true);

        // Leave room for engine discovery and transport setup around the configured read attempts.
        var budget = policy.requestTimeout().multipliedBy(retries + 2L).plusSeconds(5);
        if (budget.compareTo(Duration.ofDays(1)) > 0) {
            throw new IllegalArgumentException(
                    "RSU SNMP timeout and retries require an execution budget longer than one day");
        }
        var deadline = budget.compareTo(defaults.executionTimeout()) > 0 ? budget : defaults.executionTimeout();
        return new SnmpTaskOptions(defaults.queueTimeout(), deadline, policy, defaults.maxRequests(),
                defaults.maxRecordedCommands());
    }
}

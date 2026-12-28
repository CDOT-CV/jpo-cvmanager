package us.dot.its.jpo.rsustatusmonitor.snmp;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/** Configuration for scheduled SNMP reads. */
@ConfigurationProperties(prefix = "rsu-status-monitor.snmp")
public record SnmpProperties(
        @DefaultValue("2") int retries,
        @DefaultValue("5000") int timeout,
        @DefaultValue("161") int port,
        @DefaultValue("24") int concurrency) {
}

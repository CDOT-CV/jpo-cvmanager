package us.dot.its.jpo.rsustatusmonitor.snmp;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.context.annotation.Configuration;

/**
 * Configuration for scheduled SNMP reads.
 */
@Configuration
@ConfigurationProperties(prefix = "rsu-status-monitor.snmp")
@Data
public class SnmpProperties {
    private int retries = 2;
    private int timeout = 5000;
    private int port = 161;
    private int concurrency = 24;
}

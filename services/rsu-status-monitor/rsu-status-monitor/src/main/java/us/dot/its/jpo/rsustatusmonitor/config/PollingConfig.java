package us.dot.its.jpo.rsustatusmonitor.config;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;
import us.dot.its.jpo.snmp.execution.SnmpExecutorOptions;
import us.dot.its.jpo.snmp.execution.SnmpTaskExecutor;
import us.dot.its.jpo.snmp.snmp4j.Snmp4jClient;
import us.dot.its.jpo.snmp.snmp4j.Snmp4jOptions;
import us.dot.its.jpo.rsustatusmonitor.snmp.SnmpProperties;

@Configuration
@EnableConfigurationProperties(SnmpProperties.class)
public class PollingConfig {

    @Bean
    public Snmp4jClient snmpClient(SnmpProperties properties) {
        var defaults = Snmp4jOptions.defaults();
        var deadline = properties.taskOptions().executionTimeout();
        return new Snmp4jClient(new Snmp4jOptions(defaults.requestTimeout(), defaults.readRetries(),
                deadline, defaults.admissionTimeout(), defaults.maxConcurrentOperations(), defaults.maxSessions(),
                defaults.maxTargetsPerSession(), defaults.maxWalkBindings(), defaults.maxWalkBytes(),
                defaults.maxBulkRepetitions()));
    }

    @Bean
    public SnmpTaskExecutor snmpTaskExecutor(Snmp4jClient client, SnmpProperties properties) {
        int concurrency = properties.concurrency();

        return new SnmpTaskExecutor(client, new SnmpExecutorOptions(concurrency,
                concurrency, SnmpExecutorOptions.defaults().shutdownTimeout()));
    }

    @Bean
    public ThreadPoolTaskScheduler taskScheduler() {
        var scheduler = new ThreadPoolTaskScheduler();
        scheduler.setThreadNamePrefix("rsu-poll-");
        return scheduler;
    }
}

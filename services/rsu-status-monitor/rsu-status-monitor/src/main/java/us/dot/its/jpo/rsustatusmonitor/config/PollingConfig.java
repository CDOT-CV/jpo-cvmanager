package us.dot.its.jpo.rsustatusmonitor.config;

import java.time.Clock;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;
import us.dot.its.jpo.snmp.execution.SnmpExecutorOptions;
import us.dot.its.jpo.snmp.execution.SnmpTaskExecutor;
import us.dot.its.jpo.snmp.rsu.ntcip1218.Ntcip1218SecurityTasks;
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

        // Each schedule can have one batch outstanding on the shared executor.
        return new SnmpTaskExecutor(client, new SnmpExecutorOptions(concurrency,
                2 * concurrency, SnmpExecutorOptions.defaults().shutdownTimeout()));
    }

    @Bean
    public Ntcip1218SecurityTasks securityTasks() {
        return new Ntcip1218SecurityTasks(Clock.systemUTC());
    }

    @Bean
    public ThreadPoolTaskScheduler taskScheduler() {
        var scheduler = new ThreadPoolTaskScheduler();
        // Allow the three collectors and two retention jobs to run independently.
        scheduler.setPoolSize(5);
        scheduler.setThreadNamePrefix("rsu-poll-");
        return scheduler;
    }
}

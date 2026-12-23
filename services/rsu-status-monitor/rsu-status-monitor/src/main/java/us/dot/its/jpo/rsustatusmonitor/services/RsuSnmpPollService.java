package us.dot.its.jpo.rsustatusmonitor.services;

import java.util.List;
import org.springframework.stereotype.Service;
import us.dot.its.jpo.geojsonconverter.partitioner.RsuIntersectionKey;
import us.dot.its.jpo.rsustatusmonitor.models.postgres.derived.RsuSnmpCredentials;
import us.dot.its.jpo.rsustatusmonitor.models.snmp.RsuState;
import us.dot.its.jpo.snmp.client.SnmpBinding;
import us.dot.its.jpo.snmp.client.SnmpOid;
import us.dot.its.jpo.snmp.client.SnmpValue;
import us.dot.its.jpo.snmp.execution.SnmpStep;
import us.dot.its.jpo.snmp.execution.SnmpTask;
import us.dot.its.jpo.snmp.execution.SnmpTaskResult;
import us.dot.its.jpo.snmp.rsu.ntcip1218.Ntcip1218Device;
import us.dot.its.jpo.snmp.rsu.ntcip1218.Ntcip1218SecurityTasks;

/** Builds SNMP reads and delivers their results to Kafka or PostgreSQL. */
@Service
public class RsuSnmpPollService {

    private static final List<SnmpOid> OPERATIONAL_METRIC_OIDS = List.of(
            new SnmpOid("1.3.6.1.4.1.1206.4.2.18.12.1.0"), // rsuTimeSincePowerOn
            new SnmpOid("1.3.6.1.4.1.1206.4.2.18.12.2.0"), // rsuIntTemp
            new SnmpOid("1.3.6.1.4.1.1206.4.2.18.16.3.0")); // rsuModeStatus
    private static final SnmpStep<List<SnmpBinding>> OPERATIONAL_METRICS = new SnmpStep<>("read-rsu-operational-metrics", SnmpStep.Kind.READ,
            ctx -> ctx.client().get(ctx.target(), OPERATIONAL_METRIC_OIDS));

    private final KafkaProducerService kafka;
    private final PostgresService postgres;
    private final Ntcip1218SecurityTasks security;

    public RsuSnmpPollService(KafkaProducerService kafka, PostgresService postgres, Ntcip1218SecurityTasks security) {
        this.kafka = kafka;
        this.postgres = postgres;
        this.security = security;
    }

    public SnmpTask buildOperationalMetricsTask(Ntcip1218Device device) {
        return new SnmpTask("read-rsu-operational-metrics", device.target(), List.of(OPERATIONAL_METRICS));
    }

    public SnmpTask buildScmsExpirationTask(Ntcip1218Device device) {
        return security.readExpiration(device);
    }

    public String publishOperationalMetrics(List<RsuSnmpCredentials> inventory, SnmpTaskResult result) {
        // The scoped client returns GET bindings in the requested OID order.
        var bindings = result.value(OPERATIONAL_METRICS);

        Long uptime = switch (bindings.get(0).value()) {
            case SnmpValue.UnsignedValue value when value.kind() == SnmpValue.UnsignedValue.Kind.COUNTER32 ->
                    value.value().longValueExact();
            case SnmpValue.IntegerValue value when value.value() >= 0 -> (long) value.value();
            default -> null;
        };

        // NTCIP 1218 reserves -101 degrees for unknown temperature.
        Double temperature = bindings.get(1).value() instanceof SnmpValue.IntegerValue value
                && value.value() >= -100 && value.value() <= 100 ? (double) value.value() : null;
        Integer mode = bindings.get(2).value() instanceof SnmpValue.IntegerValue value ? value.value() : null;
        if (uptime == null && temperature == null && mode == null) {
            return "no_data";
        }

        // One device read feeds the existing Kafka event key for each linked intersection.
        for (var rsu : inventory) {
            var state = new RsuState();
            state.timestamp = result.finishedAt().toEpochMilli();
            state.rsuIP = rsu.getIpv4_address();
            state.intersectionID = rsu.getIntersection_id() == null ? "-1" : rsu.getIntersection_id();
            state.uptime = uptime;
            state.temperature = temperature;
            state.mode = mode;

            var key = new RsuIntersectionKey();
            key.setIntersectionId(Integer.parseInt(state.intersectionID));
            key.setRsuId(state.rsuIP);
            key.setRegion(-1);
            kafka.sendRsuStatus(key, state);
        }

        return uptime == null || temperature == null || mode == null ? "partial" : "succeeded";
    }

    public String storeScmsExpiration(List<RsuSnmpCredentials> inventory, SnmpTaskResult result) {
        var expiration = security.expiration(result);

        // Preserve the previous observation when the recipe has no timestamp to store.
        expiration.estimatedExpiration().ifPresent(timestamp ->
                postgres.appendScmsExpiration(inventory.getFirst().getRsu_id(), result.finishedAt(), timestamp));

        return switch (expiration.status()) {
            case ESTIMATED -> "succeeded";
            case AT_LEAST -> "at_least";
            case EXPIRED -> "expired";
            case NO_DATA -> "no_data";
        };
    }
}

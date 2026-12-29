package us.dot.its.jpo.snmp.rsu.ntcip1218;

import java.time.Clock;
import java.util.List;
import java.util.Objects;
import us.dot.its.jpo.snmp.execution.SnmpStep;
import us.dot.its.jpo.snmp.execution.SnmpTask;
import us.dot.its.jpo.snmp.execution.SnmpTaskResult;

/** Reusable factory for read-only NTCIP 1218 security tasks. Building a task performs no device I/O. */
public final class Ntcip1218SecurityTasks {
    private final SnmpStep<SecurityExpiration> expiration;

    /** Creates a factory using the supplied clock for expiration estimates. */
    public Ntcip1218SecurityTasks(Clock clock) {
        Objects.requireNonNull(clock);
        expiration = new SnmpStep<>("read-security-expiration", SnmpStep.Kind.READ,
                ctx -> new Ntcip1218Client(ctx.client(), clock).readSecurityExpiration(new Ntcip1218Device(ctx.target())));
    }

    /** Builds a task that reads and calculates the application-certificate expiration. */
    public SnmpTask readExpiration(Ntcip1218Device device) {
        return new SnmpTask("read-security-expiration", device.target(), List.of(expiration));
    }

    /** Returns the typed value from a successful expiration read built by this factory. */
    public SecurityExpiration expiration(SnmpTaskResult result) {
        return result.value(expiration);
    }
}

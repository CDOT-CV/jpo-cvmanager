package us.dot.its.jpo.snmp.rsu.ntcip1218;

import java.time.Instant;
import java.util.Optional;

/**
 * Application-certificate expiration reported by the NTCIP 1218 recipe.
 * @param status interpretation of the first certificate row's expiration value
 * @param estimatedExpiration hour-granularity UTC estimate, empty for expired certificates or an empty table
 */
public record SecurityExpiration(Status status, Optional<Instant> estimatedExpiration) {
    /** Interpretation of a successful certificate read. */
    public enum Status {
        ESTIMATED,
        /** The first row reports at least 254 hours remaining. */
        AT_LEAST,
        EXPIRED,
        NO_DATA
    }
}

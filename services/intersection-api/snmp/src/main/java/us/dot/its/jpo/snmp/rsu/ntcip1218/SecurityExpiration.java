package us.dot.its.jpo.snmp.rsu.ntcip1218;

import java.time.Instant;
import java.util.Optional;

/**
 * Estimated end of signing coverage for the RSU's provisioned SCMS certificates.
 * @param status interpretation of the certificate-table read and resulting estimate
 * @param estimatedExpiration hour-granularity UTC estimate, empty for expired certificates or an empty table
 */
public record SecurityExpiration(Status status, Optional<Instant> estimatedExpiration) {
    /** Interpretation of a successful certificate read. */
    public enum Status {
        ESTIMATED,
        /** The first unexpired row reported at least 254 hours remaining. */
        AT_LEAST,
        /** Every reported row has expired. */
        EXPIRED,
        /** The device reported no application-certificate rows. */
        NO_DATA
    }
}

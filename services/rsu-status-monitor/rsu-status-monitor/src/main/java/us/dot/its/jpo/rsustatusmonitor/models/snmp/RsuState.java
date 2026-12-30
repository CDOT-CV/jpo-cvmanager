package us.dot.its.jpo.rsustatusmonitor.models.snmp;

import lombok.Getter;
import lombok.Setter;

@Setter
@Getter
public class RsuState {
    private static final int STATUS_SCHEMA_VERSION = 1;

    public int getStatusSchemaVersion() {
        return STATUS_SCHEMA_VERSION;
    }

    /**
     * Time in UTC Milliseconds that the RSU State was generated
     */
    public long timestamp;

    /**
     * IntersectionID of the intersection corresponding to the RSU
     */
    public String intersectionID;

    /**
     * IP Address of the RSU unit
     */
    public String rsuIP;

    /**
     * Internal Temperature of the RSU Unit
     */
    public Double temperature;

    /**
     * Time in seconds since the RSU unit last rebooted
     */
    public Long uptime;

    /**
     * The operating mode reported by the RSU.
     */
    public Integer mode;
}

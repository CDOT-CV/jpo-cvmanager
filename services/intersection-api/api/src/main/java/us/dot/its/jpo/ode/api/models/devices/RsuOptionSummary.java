package us.dot.its.jpo.ode.api.models.devices;

import com.fasterxml.jackson.annotation.JsonProperty;

public record RsuOptionSummary(
        @JsonProperty("tim_deposit") String timDeposit,
        @JsonProperty("snmp_monitoring") String snmpMonitoring) {

    public RsuOptionSummary(long total, long timEnabled, long timDisabled, long snmpEnabled, long snmpDisabled) {
        this(status(total, timEnabled, timDisabled), status(total, snmpEnabled, snmpDisabled));
    }

    private static String status(long total, long enabled, long disabled) {
        if (disabled == total) {
            return "Disabled";
        }
        return enabled == total ? "Enabled" : "Mixed";
    }
}

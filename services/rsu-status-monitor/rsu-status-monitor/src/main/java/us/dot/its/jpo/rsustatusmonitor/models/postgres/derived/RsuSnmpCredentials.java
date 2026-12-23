package us.dot.its.jpo.rsustatusmonitor.models.postgres.derived;

import lombok.AllArgsConstructor;
import lombok.EqualsAndHashCode;
import lombok.Getter;
import lombok.Setter;
import lombok.ToString;

@ToString(onlyExplicitlyIncluded = true)
@Setter
@EqualsAndHashCode
@Getter
@AllArgsConstructor
public class RsuSnmpCredentials {
    @ToString.Include
    private int rsu_id;
    @ToString.Include
    private String ipv4_address;
    private String username;
    private String password;
    private String encrypt_password;
    private String protocol_code;
    private String intersection_id;
}

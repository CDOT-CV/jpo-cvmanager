package us.dot.its.jpo.rsustatusmonitor.services;

import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import jakarta.persistence.TypedQuery;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import us.dot.its.jpo.rsustatusmonitor.models.postgres.derived.RsuSnmpCredentials;

@Service
public class PostgresService {

    @PersistenceContext
    private EntityManager entityManager;

    // Finds the RSU SNMP credentials for all RSUs, includes the intersection ID if
    // available
    private final String findRsuSnmpCredentials = "SELECT new us.dot.its.jpo.rsustatusmonitor.models.postgres.derived.RsuSnmpCredentials( "
            +
            "rsu.rsu_id, rsu.ipv4_address, snmp_creds.username, snmp_creds.password, snmp_creds.encrypt_password, snmp_proto.protocol_code, i.intersection_number) "
            +
            "FROM Rsus rsu " +
            "LEFT JOIN SnmpCredentials snmp_creds ON rsu.snmp_credential_id = snmp_creds.snmp_credential_id " +
            "JOIN SnmpProtocols snmp_proto ON rsu.snmp_protocol_id = snmp_proto.snmp_protocol_id " +
            "LEFT JOIN RsuIntersection ri ON rsu.rsu_id = ri.rsu_id " +
            "LEFT JOIN Intersections i ON ri.intersection_id = i.intersection_id";

    // Finds RSU SNMP credentials for a specific RSU by IPv4 address
    private final String findRsuSnmpCredentialsByIp = findRsuSnmpCredentials + " WHERE rsu.ipv4_address = :ipAddress";

    public List<RsuSnmpCredentials> getRsusWithCredentials() {
        TypedQuery<RsuSnmpCredentials> query = entityManager.createQuery(findRsuSnmpCredentials,
                RsuSnmpCredentials.class);
        return query.getResultList();
    }

    @Transactional
    public void appendScmsExpiration(int rsuId, Instant observedAt, Instant expiration) {
        entityManager.createNativeQuery("""
                INSERT INTO public.scms_health (timestamp, health, expiration, rsu_id)
                VALUES (:observedAt, CAST(:health AS bit(1)), :expiration, :rsuId)
                """)
                .setParameter("observedAt", LocalDateTime.ofInstant(observedAt, ZoneOffset.UTC))
                .setParameter("health", expiration.isAfter(observedAt) ? 1 : 0)
                .setParameter("expiration", LocalDateTime.ofInstant(expiration, ZoneOffset.UTC))
                .setParameter("rsuId", rsuId)
                .executeUpdate();
    }

    public Optional<RsuSnmpCredentials> getRsuCredentialsByIp(String ipAddress) {
        TypedQuery<RsuSnmpCredentials> query = entityManager.createQuery(findRsuSnmpCredentialsByIp,
                RsuSnmpCredentials.class);
        query.setParameter("ipAddress", ipAddress);
        query.setMaxResults(1);
        return query.getResultList().stream().findFirst();
    }
}

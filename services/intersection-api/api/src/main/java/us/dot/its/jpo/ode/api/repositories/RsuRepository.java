package us.dot.its.jpo.ode.api.repositories;

import java.net.InetAddress;
import java.time.Instant;
import java.util.List;
import java.util.Collection;
import java.util.Optional;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import jakarta.transaction.Transactional;
import us.dot.its.jpo.ode.api.models.devices.RsuOptionSummary;
import us.dot.its.jpo.ode.api.models.postgres.projections.RsuOnlineStatusProjection;
import us.dot.its.jpo.ode.api.models.postgres.tables.Organization;
import us.dot.its.jpo.ode.api.models.postgres.tables.Rsu;

@Repository
public interface RsuRepository extends JpaRepository<Rsu, Integer> {
    @Query("""
            SELECT new us.dot.its.jpo.ode.api.models.devices.RsuOptionSummary(
                count(r), count(case when opt.timDeposit = true then 1 end),
                count(case when opt.timDeposit = false then 1 end),
                count(case when opt.snmpMonitoring = true then 1 end),
                count(case when opt.snmpMonitoring = false then 1 end))
            FROM Rsu r JOIN r.rsuOrganizations ro LEFT JOIN r.rsuOption opt
            WHERE ro.organization = :organization
            """)
    RsuOptionSummary summarizeOptions(@Param("organization") Organization organization);

    @Query("select count(rsu) > 0 from Rsu rsu where rsu.firmwareVersion.id in :ids or rsu.targetFirmwareVersion.id in :ids")
    boolean referencesFirmwareImages(@Param("ids") Collection<Integer> ids);

    long countByFirmwareVersionId(Integer firmwareId);

    /**
     * Check if RSU exists in any of the given organizations using entity
     * relationships
     */
    boolean existsByIpv4AddressAndRsuOrganizationsOrganizationIn(
            InetAddress ipv4Address, List<Organization> organizations);

    Rsu findByIpv4Address(InetAddress ipv4Address);

    List<Rsu> findByIpv4AddressIn(List<InetAddress> ipv4Addresses);

    @Query("SELECT rsu " +
            "FROM Rsu rsu " +
            "JOIN rsu.rsuOrganizations ro " +
            "WHERE ro.organization = :organization " +
            "AND (:search IS NULL OR :search = '' OR " +
            "LOWER(CAST(rsu.ipv4Address AS string)) LIKE LOWER(CONCAT('%', :search, '%')) OR " +
            "LOWER(CAST(rsu.milepost AS string)) LIKE LOWER(CONCAT('%', :search, '%')) OR " +
            "LOWER(rsu.primaryRoute) LIKE LOWER(CONCAT('%', :search, '%')) OR " +
            "LOWER(rsu.model.name) LIKE LOWER(CONCAT('%', :search, '%')) OR " +
            "LOWER(rsu.model.manufacturer.name) LIKE LOWER(CONCAT('%', :search, '%')) OR " +
            "LOWER(rsu.serialNumber) LIKE LOWER(CONCAT('%', :search, '%')))")
    Page<Rsu> findAllByOrganization(@Param("organization") Organization organization, @Param("search") String search,
            Pageable pageable);

    @Query("SELECT DISTINCT r.primaryRoute FROM Rsu r ORDER BY r.primaryRoute ASC")
    List<String> findAllPrimaryRoutes();

    @Query("SELECT m.name as manufacturer, rm.name as model " +
            "FROM RsuModel rm " +
            "JOIN rm.manufacturer m " +
            "ORDER BY m.name ASC, rm.name ASC")
    List<RsuModelProjection> findAllRsuModels();

    @Query("SELECT o " +
            "FROM Rsu r " +
            "JOIN r.rsuOrganizations ro " +
            "JOIN ro.organization o " +
            "WHERE r.ipv4Address = :ipv4Address " +
            "ORDER BY o.id ASC")
    List<Organization> findAllOrganizationsByIpv4Address(@Param("ipv4Address") InetAddress ipv4Address);

    @Query("SELECT r.ipv4Address " +
            "FROM Rsu r " +
            "JOIN r.rsuOrganizations ro " +
            "WHERE ro.organization in :organizations")
    List<InetAddress> findAllowedRsuIpsInOrganizations(@Param("organizations") List<Organization> organizations);

    /**
     * Returns every RSU in an organization together with every ping in the status
     * window. The left join is deliberate: an RSU without a recent ping is still
     * represented. The history check distinguishes stale telemetry from no records
     * without loading all historical pings or issuing a query per RSU.
     */
    @Query("SELECT r.ipv4Address AS ipv4Address, p.timestamp AS timestamp, p.result AS result, " +
            "EXISTS (SELECT 1 FROM Ping history WHERE history.rsu = r) AS hasPingHistory " +
            "FROM Rsu r " +
            "JOIN r.rsuOrganizations ro " +
            "JOIN ro.organization o " +
            "LEFT JOIN r.pings p ON p.timestamp >= :cutoff " +
            "WHERE o.name = :organization " +
            "ORDER BY r.ipv4Address ASC, p.timestamp DESC")
    List<RsuOnlineStatusProjection> findOnlineStatusPingsByOrganization(
            @Param("organization") String organization,
            @Param("cutoff") Instant cutoff);

    /**
     * Returns the timestamp of the most recent successful ping for one RSU.
     */
    @Query("SELECT p.timestamp " +
            "FROM Rsu r " +
            "JOIN r.pings p " +
            "WHERE r.ipv4Address = :ipv4Address " +
            "AND p.result = true " +
            "ORDER BY p.timestamp DESC " +
            "LIMIT 1")
    Optional<Instant> findLatestSuccessfulPingTimestamp(@Param("ipv4Address") InetAddress ipv4Address);

    /**
     * Check if the RSU's credential is owned by any of the given organizations
     */
    boolean existsByIpv4AddressAndCredentialOwnerOrganizationIn(
            InetAddress ipv4Address, List<Organization> organizations);

    @Query("SELECT r.ipv4Address " +
            "FROM Rsu r " +
            "JOIN r.credential rc " +
            "WHERE rc.ownerOrganization IN :organizations AND r.ipv4Address IN :ipv4Addresses")
    List<InetAddress> findOwnedRsuIpsInOrganizations(@Param("organizations") List<Organization> organizations,
            @Param("ipv4Addresses") List<InetAddress> ipv4Addresses);

    /**
     * Returns all RSUs belonging to the given organisation, fetching
     * model, manufacturer, rsuOption, installed firmware, and the protocol/ownership metadata used by the map.
     */
    @Query("SELECT DISTINCT rsu " +
            "FROM Rsu rsu " +
            "JOIN FETCH rsu.model m " +
            "JOIN FETCH m.manufacturer " +
            "LEFT JOIN FETCH rsu.rsuOption " +
            "LEFT JOIN FETCH rsu.firmwareVersion " +
            "LEFT JOIN FETCH rsu.snmpProtocol " +
            "LEFT JOIN FETCH rsu.credential " +
            "JOIN rsu.rsuOrganizations ro " +
            "JOIN ro.organization o " +
            "WHERE o.name = :orgName")
    List<Rsu> findAllRsusByOrganizationName(@Param("orgName") String orgName);

    /**
     * IPv4 host addresses of RSUs in an organization whose geography lies inside the polygon.
     *
     * @param organization organization name
     * @param polygon WKT {@code POLYGON((lon lat, ...))} in SRID 4326
     * @return host addresses of matching RSUs; empty when none match
     */
    @Query(value = """
            SELECT host(rsus.ipv4_address)
            FROM rsus
            JOIN rsu_organization ro ON ro.rsu_id = rsus.rsu_id
            JOIN organizations o ON o.organization_id = ro.organization_id
            WHERE o.name = :organization
            AND ST_Contains(ST_SetSRID(ST_GeomFromText(:polygon), 4326), CAST(rsus.geography AS geometry))
            """, nativeQuery = true)
    List<String> findIpv4AddressesInPolygon(
            @Param("organization") String organization,
            @Param("polygon") String polygon);

    /**
     * IPv4 host addresses of RSUs in an organization whose geography lies inside the polygon
     * and whose model manufacturer name equals {@code vendor}.
     *
     * @param organization organization name
     * @param polygon WKT {@code POLYGON((lon lat, ...))} in SRID 4326
     * @param vendor manufacturer name
     * @return host addresses of matching RSUs; empty when none match
     */
    @Query(value = """
            SELECT host(rsus.ipv4_address)
            FROM rsus
            JOIN rsu_organization ro ON ro.rsu_id = rsus.rsu_id
            JOIN organizations o ON o.organization_id = ro.organization_id
            JOIN rsu_models rm ON rm.rsu_model_id = rsus.model
            JOIN manufacturers man ON man.manufacturer_id = rm.manufacturer
            WHERE o.name = :organization
            AND man.name = :vendor
            AND ST_Contains(ST_SetSRID(ST_GeomFromText(:polygon), 4326), CAST(rsus.geography AS geometry))
            """, nativeQuery = true)
    List<String> findIpv4AddressesInPolygonByManufacturer(
            @Param("organization") String organization,
            @Param("polygon") String polygon,
            @Param("vendor") String vendor);

    @Transactional
    void removeRsuByIpv4Address(InetAddress ipv4Address);

    @Modifying
    @Transactional
    @Query("DELETE FROM Rsu r WHERE r.ipv4Address IN :ipv4Addresses")
    void removeByIpv4AddressIn(@Param("ipv4Addresses") List<InetAddress> ipv4Addresses);

    interface RsuModelProjection {
        String getManufacturer();

        String getModel();
    }
}

package us.dot.its.jpo.rsustatusmonitor.services;

import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.Comparator;
import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

@Repository
public class PingRepository {

    public record Target(int rsuId, String address) {}
    public record Observation(Target target, Instant observedAt, boolean reachable) {}

    private final JdbcTemplate jdbc;

    public PingRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public List<Target> targets() {
        return jdbc.query("SELECT rsu_id, host(ipv4_address) FROM public.rsus ORDER BY rsu_id",
                (row, index) -> new Target(row.getInt(1), row.getString(2)));
    }

    @Transactional
    public void append(List<Observation> observations) {
        if (observations.isEmpty()) {
            return;
        }

        // Match the lock order used by bulk RSU deletion, regardless of probe completion order.
        var ordered = observations.stream()
                .sorted(Comparator.comparingInt(observation -> observation.target().rsuId()))
                .toList();

        // Recheck the address and lock the inventory row against deletion while inserting the observation.
        jdbc.batchUpdate("""
                INSERT INTO public.ping (timestamp, result, rsu_id)
                SELECT ?, ?, r.rsu_id
                FROM public.rsus r
                WHERE r.rsu_id = ? AND host(r.ipv4_address) = ?
                FOR SHARE OF r
                """, ordered, 250, (statement, observation) -> {
                    statement.setObject(1, LocalDateTime.ofInstant(observation.observedAt(), ZoneOffset.UTC));
                    statement.setBoolean(2, observation.reachable());
                    statement.setInt(3, observation.target().rsuId());
                    statement.setString(4, observation.target().address());
                });
    }

    public int purgeBefore(Instant cutoff) {
        // Keep the newest success even if it falls outside the raw retention window.
        return jdbc.update("""
                WITH last_success AS MATERIALIZED (
                    SELECT r.rsu_id, latest.ping_id
                    FROM public.rsus r
                    LEFT JOIN LATERAL (
                        SELECT p.ping_id FROM public.ping p
                        WHERE p.rsu_id = r.rsu_id AND p.result = true
                        ORDER BY p.timestamp DESC, p.ping_id DESC
                        LIMIT 1
                    ) latest ON true
                )
                DELETE FROM public.ping p
                USING last_success s
                WHERE p.rsu_id = s.rsu_id AND p.timestamp < ?
                    AND p.ping_id IS DISTINCT FROM s.ping_id
                """, LocalDateTime.ofInstant(cutoff, ZoneOffset.UTC));
    }
}

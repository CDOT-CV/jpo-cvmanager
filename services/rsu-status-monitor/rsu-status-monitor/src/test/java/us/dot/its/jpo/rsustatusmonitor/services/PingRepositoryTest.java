package us.dot.its.jpo.rsustatusmonitor.services;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.sql.Connection;
import java.sql.DatabaseMetaData;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.Statement;
import java.time.Instant;
import java.time.LocalDateTime;
import java.util.List;
import javax.sql.DataSource;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import us.dot.its.jpo.rsustatusmonitor.services.PingRepository.Observation;
import us.dot.its.jpo.rsustatusmonitor.services.PingRepository.Target;

class PingRepositoryTest {
    private final DataSource dataSource = mock(DataSource.class);
    private final Connection connection = mock(Connection.class);
    private final PingRepository repository = new PingRepository(new JdbcTemplate(dataSource));

    @BeforeEach
    void connect() throws Exception {
        when(dataSource.getConnection()).thenReturn(connection);
    }

    @Test
    void mapsInventoryIdsAndAddressesToProbeTargets() throws Exception {
        var statement = mock(Statement.class);
        var rows = mock(ResultSet.class);
        when(connection.createStatement()).thenReturn(statement);
        when(statement.executeQuery(anyString())).thenReturn(rows);
        when(rows.next()).thenReturn(true, true, false);
        when(rows.getInt(1)).thenReturn(17, 42);
        when(rows.getString(2)).thenReturn("192.0.2.17", "192.0.2.42");

        assertThat(repository.targets()).containsExactly(
                new Target(17, "192.0.2.17"), new Target(42, "192.0.2.42"));
    }

    @Test
    void bindsBothPingOutcomesAsPostgresBooleansWithUtcTimestamps() throws Exception {
        var statement = mock(PreparedStatement.class);
        when(connection.prepareStatement(anyString())).thenReturn(statement);
        when(statement.getConnection()).thenReturn(connection);
        var metadata = mock(DatabaseMetaData.class);
        when(connection.getMetaData()).thenReturn(metadata);
        when(metadata.supportsBatchUpdates()).thenReturn(true);
        when(statement.executeBatch()).thenReturn(new int[] {1, 1});

        repository.append(List.of(
                new Observation(new Target(42, "192.0.2.42"), Instant.parse("2026-12-21T00:00:02Z"), false),
                new Observation(new Target(17, "192.0.2.17"), Instant.parse("2026-12-21T00:00:00Z"), true)));

        var batch = inOrder(statement);
        batch.verify(statement).setObject(1, LocalDateTime.parse("2026-12-21T00:00:00"));
        batch.verify(statement).setBoolean(2, true);
        batch.verify(statement).setInt(3, 17);
        batch.verify(statement).setString(4, "192.0.2.17");
        batch.verify(statement).addBatch();
        batch.verify(statement).setObject(1, LocalDateTime.parse("2026-12-21T00:00:02"));
        batch.verify(statement).setBoolean(2, false);
        batch.verify(statement).setInt(3, 42);
        batch.verify(statement).setString(4, "192.0.2.42");
        batch.verify(statement).addBatch();
        batch.verify(statement).executeBatch();
    }

    @Test
    void purgesUsingTheUtcCutoffAndReturnsTheDeletedCount() throws Exception {
        var statement = mock(PreparedStatement.class);
        when(connection.prepareStatement(anyString())).thenReturn(statement);
        when(statement.executeUpdate()).thenReturn(3);

        assertThat(repository.purgeBefore(Instant.parse("2026-12-21T00:00:00Z"))).isEqualTo(3);

        var query = inOrder(statement);
        query.verify(statement).setObject(1, LocalDateTime.parse("2026-12-21T00:00:00"));
        query.verify(statement).executeUpdate();
    }

    @Test
    void skipsDatabaseWritesWhenThereAreNoObservations() {
        repository.append(List.of());

        verifyNoInteractions(dataSource);
    }
}

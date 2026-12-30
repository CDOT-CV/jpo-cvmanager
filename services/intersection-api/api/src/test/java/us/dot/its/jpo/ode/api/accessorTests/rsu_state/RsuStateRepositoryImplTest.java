package us.dot.its.jpo.ode.api.accessorTests.rsu_state;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Instant;
import java.util.Date;
import java.util.List;

import org.bson.Document;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.aggregation.Aggregation;
import org.springframework.data.mongodb.core.aggregation.AggregationResults;
import org.springframework.data.mongodb.core.query.Query;

import us.dot.its.jpo.ode.api.accessors.rsu_state.RsuStateRepositoryImpl;
import us.dot.its.jpo.ode.api.models.snmp.RsuState;

@ExtendWith(MockitoExtension.class)
class RsuStateRepositoryImplTest {
    private static final String COLLECTION = "RmMonitoringStatusRecords";
    private static final String RSU_IP = "192.0.2.1";
    private static final long START = 1_000L;
    private static final long END = 2_160_000_000L;

    @Mock
    private MongoTemplate mongoTemplate;

    private RsuStateRepositoryImpl repository;

    @BeforeEach
    void setUp() {
        repository = new RsuStateRepositoryImpl(mongoTemplate);
    }

    @Test
    void historicalQueryFiltersInvalidReadingsAndSortsOldestFirst() {
        List<RsuState> readings = List.of(new RsuState());
        when(mongoTemplate.find(any(Query.class), eq(RsuState.class), eq(COLLECTION))).thenReturn(readings);

        assertThat(repository.retrieveRsuStateWithinTimeInterval(RSU_IP, START, END)).isEqualTo(readings);

        ArgumentCaptor<Query> query = ArgumentCaptor.forClass(Query.class);
        verify(mongoTemplate).find(query.capture(), eq(RsuState.class), eq(COLLECTION));
        assertThat(query.getValue().getQueryObject()).isEqualTo(historyFilter());
        assertThat(query.getValue().getSortObject()).isEqualTo(new Document("timestamp", 1));
    }

    @ParameterizedTest
    @CsvSource({"5, 300000", "36000, 2160000000"})
    void aggregationUsesTheRequestedIntervalInMilliseconds(int minutes, long milliseconds) {
        List<RsuState> readings = List.of(new RsuState());
        when(mongoTemplate.aggregate(any(Aggregation.class), eq(COLLECTION), eq(RsuState.class)))
                .thenReturn(new AggregationResults<>(readings, new Document()));

        assertThat(repository.retrieveRsuStateWithinTimeInterval(RSU_IP, START, END, minutes)).isEqualTo(readings);

        ArgumentCaptor<Aggregation> aggregation = ArgumentCaptor.forClass(Aggregation.class);
        verify(mongoTemplate).aggregate(aggregation.capture(), eq(COLLECTION), eq(RsuState.class));
        List<Document> pipeline = aggregation.getValue().toPipeline(Aggregation.DEFAULT_CONTEXT);
        assertThat(pipeline.getFirst()).isEqualTo(new Document("$match", historyFilter()));
        assertThat(pipeline.get(2).get("$project", Document.class).get("interval", Document.class))
                .isEqualTo(new Document("$subtract", List.of("$timestampMillis",
                        new Document("$mod", List.of("$timestampMillis", milliseconds)))));
        assertThat(pipeline.get(3).get("$group", Document.class))
                .containsEntry("temperature", new Document("$avg", "$temperature"))
                .containsEntry("uptime", new Document("$avg", "$uptime"));
        assertThat(pipeline.getLast()).isEqualTo(new Document("$sort", new Document("timestamp", 1)));
    }

    @Test
    void latestQueryFiltersByRsuAndLimitsToTheNewestReading() {
        RsuState latest = new RsuState();
        when(mongoTemplate.findOne(any(Query.class), eq(RsuState.class), eq(COLLECTION))).thenReturn(latest);

        assertThat(repository.findLatestByRsuIP(RSU_IP)).isSameAs(latest);

        ArgumentCaptor<Query> query = ArgumentCaptor.forClass(Query.class);
        verify(mongoTemplate).findOne(query.capture(), eq(RsuState.class), eq(COLLECTION));
        assertThat(query.getValue().getQueryObject()).isEqualTo(new Document("rsuIP", RSU_IP));
        assertThat(query.getValue().getSortObject()).isEqualTo(new Document("timestamp", -1));
        assertThat(query.getValue().getLimit()).isEqualTo(1);
    }

    private static Document historyFilter() {
        return new Document("rsuIP", RSU_IP)
                .append("timestamp", new Document("$gte", Date.from(Instant.ofEpochMilli(START)))
                        .append("$lte", Date.from(Instant.ofEpochMilli(END))))
                .append("$and", List.of(
                        new Document("uptime", new Document("$ne", -1)),
                        new Document("$or", List.of(
                                new Document("temperature", new Document("$ne", -1)),
                                new Document("statusSchemaVersion", new Document("$gte", 1))))));
    }
}

package us.dot.its.jpo.ode.api.accessorTests.rsuState;

import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.mongodb.client.MongoClients;
import java.util.Date;
import java.util.List;
import org.bson.Document;
import org.junit.jupiter.api.Test;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.testcontainers.containers.MongoDBContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import us.dot.its.jpo.ode.api.accessors.rsu_state.RsuStateRepositoryImpl;
import us.dot.its.jpo.ode.api.controllers.data.RsuStatusController;

@Testcontainers(disabledWithoutDocker = true)
class RsuStatusMongoIntegrationTest {
    @Container
    private static final MongoDBContainer MONGO = new MongoDBContainer("mongo:7");

    @Test
    void preservesMissingMeasurementsThroughMongoAggregationAndTheChartApi() throws Exception {
        try (var client = MongoClients.create(MONGO.getReplicaSetUrl())) {
            var mongo = new MongoTemplate(client, "rsu_status_integration");
            mongo.getCollection("RmMonitoringStatusRecords").insertMany(List.of(
                    new Document("rsuIP", "192.0.2.10").append("timestamp", new Date(1_000))
                            .append("temperature", null).append("uptime", 100L),
                    new Document("rsuIP", "192.0.2.10").append("timestamp", new Date(301_000))
                            .append("temperature", 42.0).append("uptime", null),
                    new Document("rsuIP", "192.0.2.10").append("timestamp", new Date(601_000))
                            .append("statusSchemaVersion", 1).append("temperature", -1.0).append("uptime", 700L),
                    new Document("rsuIP", "192.0.2.10").append("timestamp", new Date(602_000))
                            .append("temperature", -1.0).append("uptime", 999L)));
            var repository = new RsuStateRepositoryImpl(mongo);
            var http = MockMvcBuilders.standaloneSetup(new RsuStatusController(repository)).build();

            http.perform(get("/data/rsu-status/aggregated")
                            .param("rsuIp", "192.0.2.10").param("startTime", "0")
                            .param("endTime", "900000").param("intervalMinutes", "5"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$[0].temperature").value(nullValue()))
                    .andExpect(jsonPath("$[0].uptime").value(100))
                    .andExpect(jsonPath("$[1].temperature").value(42.0))
                    .andExpect(jsonPath("$[1].uptime").value(nullValue()))
                    .andExpect(jsonPath("$[2].temperature").value(-1.0))
                    .andExpect(jsonPath("$[2].uptime").value(700));

            http.perform(get("/data/rsu-status/historical")
                            .param("rsuIp", "192.0.2.10").param("startTime", "600000").param("endTime", "900000"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.length()").value(1))
                    .andExpect(jsonPath("$[0].temperature").value(-1.0))
                    .andExpect(jsonPath("$[0].uptime").value(700));
        }
    }
}

package us.dot.its.jpo.ode.api.controllers.data;

import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import us.dot.its.jpo.ode.api.accessors.rsu_state.RsuStateRepository;
import us.dot.its.jpo.ode.api.models.snmp.RsuState;

@ExtendWith(MockitoExtension.class)
class RsuStatusControllerTest {
    private static final String PATH = "/data/rsu-status";
    private static final String RSU_IP = "192.0.2.1";

    @Mock
    private RsuStateRepository repository;

    private MockMvc mockMvc;
    private RsuState reading;

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.standaloneSetup(new RsuStatusController(repository)).build();
        reading = new RsuState();
        reading.setRsuIP(RSU_IP);
        reading.setTemperature(21.5);
    }

    @Test
    void historicalReturnsReadingsForTheRequestedWindow() throws Exception {
        when(repository.retrieveRsuStateWithinTimeInterval(RSU_IP, 100, 200)).thenReturn(List.of(reading));

        mockMvc.perform(get(PATH + "/historical").param("rsuIp", RSU_IP)
                        .param("startTime", "100").param("endTime", "200"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].temperature").value(21.5));
    }

    @Test
    void historicalRejectsReversedWindow() throws Exception {
        mockMvc.perform(get(PATH + "/historical").param("rsuIp", RSU_IP)
                        .param("startTime", "200").param("endTime", "100"))
                .andExpect(status().isBadRequest());

        verifyNoInteractions(repository);
    }

    @Test
    void latestReturnsTheMostRecentReading() throws Exception {
        when(repository.findLatestByRsuIP(RSU_IP)).thenReturn(reading);

        mockMvc.perform(get(PATH + "/latest").param("rsuIp", RSU_IP))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.temperature").value(21.5));
    }

    @Test
    void latestReturnsNotFoundWhenThereAreNoReadings() throws Exception {
        mockMvc.perform(get(PATH + "/latest").param("rsuIp", RSU_IP))
                .andExpect(status().isNotFound());
    }

    @Test
    void aggregatedReturnsReadingsForTheRequestedInterval() throws Exception {
        when(repository.retrieveRsuStateWithinTimeInterval(RSU_IP, 100, 200, 36_000)).thenReturn(List.of(reading));

        mockMvc.perform(get(PATH + "/aggregated").param("rsuIp", RSU_IP)
                        .param("startTime", "100").param("endTime", "200").param("intervalMinutes", "36000"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].temperature").value(21.5));
    }

    @ParameterizedTest
    @CsvSource({"200, 100, 1", "100, 200, 0", "100, 200, -1"})
    void aggregatedRejectsInvalidParameters(String start, String end, String interval) throws Exception {
        mockMvc.perform(get(PATH + "/aggregated").param("rsuIp", RSU_IP)
                        .param("startTime", start).param("endTime", end).param("intervalMinutes", interval))
                .andExpect(status().isBadRequest());

        verifyNoInteractions(repository);
    }
}

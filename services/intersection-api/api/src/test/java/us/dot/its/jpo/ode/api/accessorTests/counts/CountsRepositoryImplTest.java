package us.dot.its.jpo.ode.api.accessorTests.counts;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Optional;
import java.util.regex.Pattern;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import us.dot.its.jpo.ode.api.accessors.counts.CountsRepositoryImpl;
import us.dot.its.jpo.ode.api.models.MessageCount;
import us.dot.its.jpo.ode.api.models.postgres.tables.Organization;
import us.dot.its.jpo.ode.api.models.postgres.tables.Rsu;
import us.dot.its.jpo.ode.api.repositories.OrganizationRepository;
import us.dot.its.jpo.ode.api.repositories.RsuRepository;
import us.dot.its.jpo.ode.api.services.PrometheusService;
import us.dot.its.jpo.ode.api.services.RsuManagementService;

@ExtendWith(MockitoExtension.class)
public class CountsRepositoryImplTest {

    @Mock
    private PrometheusService prometheusService;

    @Mock
    private RsuRepository rsuRepository;

    @Mock
    private OrganizationRepository organizationRepository;

    @InjectMocks
    private CountsRepositoryImpl repository;

    private Organization testOrganization = new Organization();

    @BeforeEach
    void setUp() {
        testOrganization.setId(1);
        testOrganization.setName("TestOrg");
    }

    private Rsu mockRsu(String ip, String route) throws Exception {
        Rsu rsu = new Rsu();
        rsu.setIpv4Address(RsuManagementService.toIpv4Address(ip));
        rsu.setPrimaryRoute(route);
        return rsu;
    }

    @Test
    void testGetMessageCounts() throws Exception {
        String rsuIp = "10.11.81.13";
        Long startTime = 1640995200000L;
        Long endTime = 1641081600000L;

        String mockPrometheusResponse = """
                {
                    "status": "success",
                    "data": {
                        "result": [
                            {
                                "metric": {
                                    "topic": "topic.OdeBsmJson",
                                    "rsu_ip": "10.11.81.13"
                                },
                                "value": [1640995200, "150"]
                            }
                        ]
                    }
                }
                """;

        when(prometheusService.getRsuMessageCounts(rsuIp, startTime.longValue(), endTime.longValue()))
                .thenReturn(mockPrometheusResponse);
        when(rsuRepository.findByIpv4Address(RsuManagementService.toIpv4Address(rsuIp)))
                .thenReturn(mockRsu(rsuIp, "I-25"));

        List<MessageCount> result = repository.getRsuMessageCounts(rsuIp, List.of("BSM"), startTime, endTime);

        assertNotNull(result);
        assertEquals(1, result.size());
        assertEquals("BSM", result.get(0).getMessageType());
        assertEquals(rsuIp, result.get(0).getRsuIp());
        assertEquals(0L, result.get(0).getOdeInputCount());
        assertEquals(150L, result.get(0).getOdeOutputCount());
        assertEquals("I-25", result.get(0).getRoad());
    }

    @Test
    void testGetMessageCounts_WithRawEncodedTopic() throws Exception {
        String rsuIp = "10.11.81.13";
        Long startTime = 1640995200000L;
        Long endTime = 1641081600000L;

        String mockPrometheusResponse = """
                {
                    "status": "success",
                    "data": {
                        "result": [
                            {
                                "metric": {
                                    "topic": "topic.OdeBsmRawEncodedJson",
                                    "rsu_ip": "10.11.81.13"
                                },
                                "value": [1640995200, "75"]
                            }
                        ]
                    }
                }
                """;

        when(prometheusService.getRsuMessageCounts(rsuIp, startTime.longValue(), endTime.longValue()))
                .thenReturn(mockPrometheusResponse);
        when(rsuRepository.findByIpv4Address(RsuManagementService.toIpv4Address(rsuIp)))
                .thenReturn(mockRsu(rsuIp, "I-70"));

        List<MessageCount> result = repository.getRsuMessageCounts(rsuIp, List.of("BSM"), startTime, endTime);

        assertNotNull(result);
        assertEquals(1, result.size());
        assertEquals("BSM", result.get(0).getMessageType());
        assertEquals(rsuIp, result.get(0).getRsuIp());
        assertEquals(75L, result.get(0).getOdeInputCount());
        assertEquals(0L, result.get(0).getOdeOutputCount());
        assertEquals("I-70", result.get(0).getRoad());
    }

    @Test
    void testGetMessageCounts_WithBothInputAndOutput() throws Exception {
        String rsuIp = "10.11.81.13";
        Long startTime = 1640995200000L;
        Long endTime = 1641081600000L;

        String mockPrometheusResponse = """
                {
                    "status": "success",
                    "data": {
                        "result": [
                            {
                                "metric": {
                                    "topic": "topic.OdeBsmRawEncodedJson",
                                    "rsu_ip": "10.11.81.13"
                                },
                                "value": [1640995200, "75"]
                            },
                            {
                                "metric": {
                                    "topic": "topic.OdeBsmJson",
                                    "rsu_ip": "10.11.81.13"
                                },
                                "value": [1640995200, "150"]
                            }
                        ]
                    }
                }
                """;

        when(prometheusService.getRsuMessageCounts(rsuIp, startTime.longValue(), endTime.longValue()))
                .thenReturn(mockPrometheusResponse);
        when(rsuRepository.findByIpv4Address(RsuManagementService.toIpv4Address(rsuIp)))
                .thenReturn(mockRsu(rsuIp, "I-25"));

        List<MessageCount> result = repository.getRsuMessageCounts(rsuIp, List.of("BSM"), startTime, endTime);

        assertNotNull(result);
        assertEquals(1, result.size());
        assertEquals("BSM", result.get(0).getMessageType());
        assertEquals(rsuIp, result.get(0).getRsuIp());
        assertEquals(75L, result.get(0).getOdeInputCount());
        assertEquals(150L, result.get(0).getOdeOutputCount());
        assertEquals("I-25", result.get(0).getRoad());
    }

    @Test
    void testGetMessageCounts_MultipleTypes() throws Exception {
        String rsuIp = "10.11.81.13";
        Long startTime = 1640995200000L;
        Long endTime = 1641081600000L;

        String mockPrometheusResponse = """
                {
                    "status": "success",
                    "data": {
                        "result": [
                            {
                                "metric": {
                                    "topic": "topic.OdeBsmJson",
                                    "rsu_ip": "10.11.81.13"
                                },
                                "value": [1640995200, "150"]
                            },
                            {
                                "metric": {
                                    "topic": "topic.OdeMapJson",
                                    "rsu_ip": "10.11.81.13"
                                },
                                "value": [1640995200, "20"]
                            }
                        ]
                    }
                }
                """;

        when(prometheusService.getRsuMessageCounts(rsuIp, startTime.longValue(), endTime.longValue()))
                .thenReturn(mockPrometheusResponse);
        when(rsuRepository.findByIpv4Address(RsuManagementService.toIpv4Address(rsuIp)))
                .thenReturn(mockRsu(rsuIp, "I-25"));

        List<MessageCount> result = repository.getRsuMessageCounts(rsuIp, List.of("BSM", "MAP", "SPAT"), startTime,
                endTime);

        assertEquals(3, result.size());
        assertEquals("BSM", result.get(0).getMessageType());
        assertEquals(150L, result.get(0).getOdeOutputCount());
        assertEquals("MAP", result.get(1).getMessageType());
        assertEquals(20L, result.get(1).getOdeOutputCount());
        assertEquals("SPAT", result.get(2).getMessageType());
        assertEquals(0L, result.get(2).getOdeInputCount());
        assertEquals(0L, result.get(2).getOdeOutputCount());
    }

    @Test
    void testGetOrganizationMessageCounts() throws Exception {
        String messageType = "BSM";
        Long startTime = 1640995200000L;
        Long endTime = 1641081600000L;

        when(organizationRepository.findByName(testOrganization.getName())).thenReturn(Optional.of(testOrganization));
        when(rsuRepository.findAllByOrganization(eq(testOrganization), isNull(), any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of(
                        mockRsu("10.11.81.13", "I-25"),
                        mockRsu("10.11.81.14", "I-70"))));

        String mockResponse = """
                {
                    "status": "success",
                    "data": {
                        "result": [
                            {
                                "metric": {
                                    "topic": "topic.OdeBsmRawEncodedJson",
                                    "rsu_ip": "10.11.81.13"
                                },
                                "value": [1640995200, "50"]
                            },
                            {
                                "metric": {
                                    "topic": "topic.OdeBsmRawEncodedJson",
                                    "rsu_ip": "10.11.81.14"
                                },
                                "value": [1640995200, "25"]
                            },
                            {
                                "metric": {
                                    "topic": "topic.OdeBsmJson",
                                    "rsu_ip": "10.11.81.13"
                                },
                                "value": [1640995200, "100"]
                            },
                            {
                                "metric": {
                                    "topic": "topic.OdeBsmJson",
                                    "rsu_ip": "10.11.81.14"
                                },
                                "value": [1640995200, "50"]
                            },
                            {
                                "metric": {
                                    "topic": "topic.OdeMapJson",
                                    "rsu_ip": "10.11.81.13"
                                },
                                "value": [1640995200, "999"]
                            }
                        ]
                    }
                }
                """;

        when(prometheusService.getOrganizationRsuCounts(any(), any(), eq(startTime.longValue()),
                eq(endTime.longValue())))
                .thenReturn(mockResponse);

        List<MessageCount> result = repository.getRsuOrganizationMessageCounts(
                testOrganization.getName(), messageType, startTime, endTime);

        ArgumentCaptor<String> topicRegexCaptor = ArgumentCaptor.forClass(String.class);
        verify(prometheusService).getOrganizationRsuCounts(any(), topicRegexCaptor.capture(),
                eq(startTime.longValue()), eq(endTime.longValue()));
        assertEquals("topic[.]Ode.*[Bb][Ss][Mm].*Json", topicRegexCaptor.getValue());
        Pattern topicPattern = Pattern.compile(topicRegexCaptor.getValue());
        assertTrue(topicPattern.matcher("topic.OdeBsmJson").matches());
        assertTrue(topicPattern.matcher("topic.OdeRawEncodedBSMJson").matches());
        assertTrue(topicPattern.matcher("topic.OdeBsmRawEncodedJson").matches());
        assertFalse(topicPattern.matcher("topic.OdeMapJson").matches());

        assertNotNull(result);
        assertEquals(2, result.size());

        MessageCount rsu1 = result.stream()
                .filter(mc -> mc.getRsuIp().equals("10.11.81.13"))
                .findFirst().orElse(null);
        assertNotNull(rsu1);
        assertEquals("BSM", rsu1.getMessageType());
        assertEquals(50L, rsu1.getOdeInputCount());
        assertEquals(100L, rsu1.getOdeOutputCount());
        assertEquals("I-25", rsu1.getRoad());

        MessageCount rsu2 = result.stream()
                .filter(mc -> mc.getRsuIp().equals("10.11.81.14"))
                .findFirst().orElse(null);
        assertNotNull(rsu2);
        assertEquals("BSM", rsu2.getMessageType());
        assertEquals(25L, rsu2.getOdeInputCount());
        assertEquals(50L, rsu2.getOdeOutputCount());
        assertEquals("I-70", rsu2.getRoad());
    }

    @Test
    void testGetOrganizationMessageCounts_EmptyOrganization() {
        String messageType = "BSM";
        Long startTime = 1640995200000L;
        Long endTime = 1641081600000L;

        when(organizationRepository.findByName(testOrganization.getName())).thenReturn(Optional.of(testOrganization));
        when(rsuRepository.findAllByOrganization(eq(testOrganization), isNull(), any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of()));

        List<MessageCount> result = repository.getRsuOrganizationMessageCounts(
                testOrganization.getName(), messageType, startTime, endTime);

        assertNotNull(result);
        assertTrue(result.isEmpty());
    }

    @Test
    void testGetMessageCounts_PrometheusError() throws Exception {
        String rsuIp = "10.11.81.13";
        Long startTime = 1640995200000L;
        Long endTime = 1641081600000L;

        when(prometheusService.getRsuMessageCounts(rsuIp, startTime.longValue(), endTime.longValue()))
                .thenThrow(new RuntimeException("Prometheus error"));
        when(rsuRepository.findByIpv4Address(RsuManagementService.toIpv4Address(rsuIp)))
                .thenReturn(mockRsu(rsuIp, "I-25"));

        List<MessageCount> result = repository.getRsuMessageCounts(rsuIp, List.of("BSM"), startTime, endTime);

        assertNotNull(result);
        assertEquals(1, result.size());
        assertEquals(0L, result.get(0).getOdeInputCount());
        assertEquals(0L, result.get(0).getOdeOutputCount());
        assertEquals("BSM", result.get(0).getMessageType());
        assertEquals(rsuIp, result.get(0).getRsuIp());
        assertEquals("I-25", result.get(0).getRoad());
    }

    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void testGetOrganizationMessageCounts_PrometheusError(boolean transportFailure) throws Exception {
        String messageType = "BSM";
        Long startTime = 1640995200000L;
        Long endTime = 1641081600000L;

        when(organizationRepository.findByName(testOrganization.getName())).thenReturn(Optional.of(testOrganization));
        when(rsuRepository.findAllByOrganization(eq(testOrganization), isNull(), any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of(
                        mockRsu("10.11.81.13", "I-25"),
                        mockRsu("10.11.81.14", "I-70"))));
        when(prometheusService.getOrganizationRsuCounts(any(), any(), eq(startTime.longValue()),
                eq(endTime.longValue())))
                .thenAnswer(invocation -> {
                    if (transportFailure) throw new RuntimeException("Prometheus error");
                    return "{\"status\":\"error\"}";
                });

        ResponseStatusException failure = assertThrows(ResponseStatusException.class,
                () -> repository.getRsuOrganizationMessageCounts(testOrganization.getName(), messageType, startTime, endTime));
        assertEquals(HttpStatus.BAD_GATEWAY, failure.getStatusCode());
    }

    @Test
    void testGetMessageCounts_PrometheusOomPropagatesAsBadRequest() throws Exception {
        String rsuIp = "10.11.81.13";
        Long startTime = 1640995200000L;
        Long endTime = 1641081600000L;
        ResponseStatusException oom = new ResponseStatusException(HttpStatus.BAD_REQUEST,
                PrometheusService.OOM_USER_MESSAGE);

        when(prometheusService.getRsuMessageCounts(rsuIp, startTime.longValue(), endTime.longValue()))
                .thenThrow(oom);
        when(rsuRepository.findByIpv4Address(RsuManagementService.toIpv4Address(rsuIp)))
                .thenReturn(mockRsu(rsuIp, "I-25"));

        ResponseStatusException thrown = assertThrows(ResponseStatusException.class,
                () -> repository.getRsuMessageCounts(rsuIp, List.of("BSM"), startTime, endTime));

        assertEquals(HttpStatus.BAD_REQUEST, thrown.getStatusCode());
        assertEquals(PrometheusService.OOM_USER_MESSAGE, thrown.getReason());
    }

    @Test
    void testGetOrganizationMessageCounts_PrometheusOomPropagatesAsBadRequest() throws Exception {
        String messageType = "BSM";
        Long startTime = 1640995200000L;
        Long endTime = 1641081600000L;
        ResponseStatusException oom = new ResponseStatusException(HttpStatus.BAD_REQUEST,
                PrometheusService.OOM_USER_MESSAGE);

        when(organizationRepository.findByName(testOrganization.getName())).thenReturn(Optional.of(testOrganization));
        when(rsuRepository.findAllByOrganization(eq(testOrganization), isNull(), any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of(mockRsu("10.11.81.13", "I-25"))));
        when(prometheusService.getOrganizationRsuCounts(any(), any(), eq(startTime.longValue()),
                eq(endTime.longValue())))
                .thenThrow(oom);

        ResponseStatusException thrown = assertThrows(ResponseStatusException.class,
                () -> repository.getRsuOrganizationMessageCounts(testOrganization.getName(), messageType, startTime,
                        endTime));

        assertEquals(HttpStatus.BAD_REQUEST, thrown.getStatusCode());
        assertEquals(PrometheusService.OOM_USER_MESSAGE, thrown.getReason());
    }
}

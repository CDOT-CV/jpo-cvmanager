package us.dot.its.jpo.rsustatusmonitor.services;

import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.stereotype.Service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.micrometer.core.instrument.MeterRegistry;

import lombok.extern.slf4j.Slf4j;
import us.dot.its.jpo.geojsonconverter.partitioner.RsuIntersectionKey;
import us.dot.its.jpo.rsustatusmonitor.kafka.KafkaTopics;
import us.dot.its.jpo.rsustatusmonitor.models.snmp.RsuState;

@Service
@Slf4j
public class KafkaProducerService {

    private final KafkaTemplate<String, String> kafkaTemplate;

    private final ObjectMapper objectMapper;
    private final KafkaTopics kafkaTopics;
    private final MeterRegistry meters;

    public KafkaProducerService(KafkaTemplate<String, String> kafkaTemplate, ObjectMapper objectMapper,
            KafkaTopics kafkaTopics, MeterRegistry meters) {
        this.objectMapper = objectMapper;
        this.kafkaTemplate = kafkaTemplate;
        this.kafkaTopics = kafkaTopics;
        this.meters = meters;
    }

    public void sendMessage(String topic, String key, String message) {
        kafkaTemplate.send(topic, key, message);
    }

    public void sendRsuStatus(RsuIntersectionKey key, RsuState message) {
        try {
            String jsonMessage = objectMapper.writeValueAsString(message);
            String jsonKey = objectMapper.writeValueAsString(key);
            kafkaTemplate.send(kafkaTopics.getMonitoringStatus(), jsonKey, jsonMessage)
                    .whenComplete((result, failure) -> recordDelivery(key, failure));
        } catch (JsonProcessingException | RuntimeException failure) {
            recordDelivery(key, failure);
        }
    }

    private void recordDelivery(RsuIntersectionKey key, Throwable failure) {
        meters.counter("rsu.kafka.delivery", "outcome", failure == null ? "succeeded" : "failed").increment();
        if (failure != null) {
            log.warn("Kafka status delivery failed for RSU {} ({})",
                    key == null ? null : key.getRsuId(), failure.getClass().getSimpleName());
        }
    }
}

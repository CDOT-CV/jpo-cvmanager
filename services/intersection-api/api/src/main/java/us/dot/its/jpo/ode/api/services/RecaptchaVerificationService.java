package us.dot.its.jpo.ode.api.services;

import java.io.IOException;
import java.net.URI;
import java.time.Duration;
import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.server.ResponseStatusException;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

import lombok.extern.slf4j.Slf4j;
import us.dot.its.jpo.ode.api.storage.GcpStorageClientProvider;

@Service
@Slf4j
public class RecaptchaVerificationService {
    private static final int MAX_TOKEN_LENGTH = 8192;
    private static final String VERIFICATION_UNAVAILABLE = "Human verification is unavailable";
    private static final String ACTION = "access_request";
    private static final URI ENDPOINT = URI.create("https://recaptchaenterprise.googleapis.com");

    private final Settings settings;
    private final RestClient client;
    private final GcpStorageClientProvider clientProvider;

    @Autowired
    public RecaptchaVerificationService(@Value("${recaptcha.enabled:false}") boolean enabled,
            @Value("${recaptcha.project-id:}") String projectId,
            @Value("${recaptcha.site-key:}") String siteKey,
            @Value("${recaptcha.hostname:}") String hostname,
            @Value("${recaptcha.minimum-score:0.5}") double minimumScore, GcpStorageClientProvider clientProvider) {
        this(new Settings(enabled, projectId, siteKey, hostname, minimumScore), createClient(), clientProvider);
    }

    RecaptchaVerificationService(Settings settings, RestClient client, GcpStorageClientProvider clientProvider) {
        this.settings = settings;
        this.client = client;
        this.clientProvider = clientProvider;
    }

    public void verifySupportRequest(String token) {
        if (!settings.enabled()) {
            return;
        }
        if (token == null || token.isBlank() || token.length() > MAX_TOKEN_LENGTH) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Complete the human verification");
        }

        if (settings.projectId().isBlank() || settings.siteKey().isBlank() || settings.hostname().isBlank()
                || !(settings.minimumScore() > 0 && settings.minimumScore() <= 1)) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, VERIFICATION_UNAVAILABLE);
        }

        Assessment assessment;
        try {
            var event = new Event(token, settings.siteKey(), ACTION);
            var authHeaders = clientProvider.getCredentials().getRequestMetadata(ENDPOINT);
            assessment = client.post()
                    .uri("/v1/projects/{projectId}/assessments", settings.projectId())
                    .headers(headers -> authHeaders.forEach(headers::put))
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("event", event))
                    .retrieve()
                    .body(Assessment.class);
        } catch (IOException | RestClientException exception) {
            // Provider exceptions can contain credential or assessment data.
            log.warn("Google reCAPTCHA assessment unavailable ({})", exception.getClass().getSimpleName());
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, VERIFICATION_UNAVAILABLE);
        }

        if (assessment == null) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, VERIFICATION_UNAVAILABLE);
        }

        var properties = assessment.tokenProperties();
        var risk = assessment.riskAnalysis();
        var rejectionReason = rejectionReason(properties, risk);
        if (rejectionReason != null) {
            log.info("reCAPTCHA assessment rejected: reason={}, invalidReason={}, score={}, minimumScore={}, riskReasons={}",
                    rejectionReason, properties == null ? null : properties.invalidReason(),
                    risk == null ? null : risk.score(), settings.minimumScore(), risk == null ? null : risk.reasons());
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Human verification failed");
        }
    }

    private String rejectionReason(TokenProperties properties, RiskAnalysis risk) {
        if (properties == null) {
            return "missing_token_properties";
        }
        if (!properties.valid()) {
            return "invalid_token";
        }
        if (!ACTION.equals(properties.action())) {
            return "action_mismatch";
        }
        if (!settings.hostname().equalsIgnoreCase(properties.hostname())) {
            return "hostname_mismatch";
        }
        if (risk == null) {
            return "missing_risk_analysis";
        }
        if (!(risk.score() >= settings.minimumScore() && risk.score() <= 1)) {
            return "score_outside_allowed_range";
        }
        return null;
    }

    private static RestClient createClient() {
        var requestFactory = new SimpleClientHttpRequestFactory();
        requestFactory.setConnectTimeout(Duration.ofSeconds(3));
        requestFactory.setReadTimeout(Duration.ofSeconds(5));
        return RestClient.builder().baseUrl(ENDPOINT.toString()).requestFactory(requestFactory).build();
    }

    record Settings(boolean enabled, String projectId, String siteKey, String hostname, double minimumScore) {
    }

    private record Event(String token, String siteKey, String expectedAction) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    private record Assessment(TokenProperties tokenProperties, RiskAnalysis riskAnalysis) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    private record TokenProperties(boolean valid, String hostname, String action, String invalidReason) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    private record RiskAnalysis(double score, List<String> reasons) {
    }
}

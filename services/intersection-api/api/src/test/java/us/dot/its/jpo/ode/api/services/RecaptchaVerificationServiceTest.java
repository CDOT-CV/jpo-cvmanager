package us.dot.its.jpo.ode.api.services;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.content;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withNoContent;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withServerError;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

import java.io.IOException;
import java.time.Instant;
import java.util.Date;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;
import org.springframework.web.server.ResponseStatusException;

import com.google.auth.oauth2.AccessToken;
import com.google.auth.oauth2.GoogleCredentials;

import us.dot.its.jpo.ode.api.storage.GcpStorageClientProvider;

class RecaptchaVerificationServiceTest {
    private static final String BASE_URL = "https://recaptchaenterprise.googleapis.com";
    private static final String ASSESSMENTS = BASE_URL + "/v1/projects/test-project/assessments";

    private MockRestServiceServer server;
    private RestClient client;
    private RecaptchaVerificationService verifier;
    private GcpStorageClientProvider clientProvider;

    @BeforeEach
    void setUp() throws IOException {
        RestClient.Builder builder = RestClient.builder().baseUrl(BASE_URL);
        server = MockRestServiceServer.bindTo(builder).build();
        client = builder.build();
        var credentials = GoogleCredentials.create(
                new AccessToken("test-access-token", Date.from(Instant.now().plusSeconds(3600))));
        clientProvider = mock(GcpStorageClientProvider.class);
        when(clientProvider.getCredentials()).thenReturn(credentials);
        verifier = new RecaptchaVerificationService(
                new RecaptchaVerificationService.Settings(true, "test-project", "test-site-key", "localhost", 0.5),
                client, clientProvider);
    }

    @Test
    void disabledDoesNotRequireTokenConfigurationOrGoogleCredentials() {
        var disabled = new RecaptchaVerificationService(
                new RecaptchaVerificationService.Settings(false, "", "", "", 0.5), client, clientProvider);

        disabled.verifySupportRequest(null);

        verifyNoInteractions(clientProvider);
        server.verify();
    }

    @Test
    void acceptsValidAssessmentAndSendsAnAuthenticatedGoogleRequest() throws IOException {
        server.expect(requestTo(ASSESSMENTS))
                .andExpect(method(HttpMethod.POST))
                .andExpect(header("Authorization", "Bearer test-access-token"))
                .andExpect(content().json("""
                        {"event":{"token":"test-token","siteKey":"test-site-key","expectedAction":"access_request"}}
                        """))
                .andRespond(withSuccess("""
                        {"tokenProperties":{"valid":true,"hostname":"localhost","action":"access_request"},
                         "riskAnalysis":{"score":0.5,"reasons":[]},"name":"test-assessment"}
                        """, MediaType.APPLICATION_JSON));

        verifier.verifySupportRequest("test-token");

        verify(clientProvider).getCredentials();
        server.verify();
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = " ")
    void rejectsMissingTokenWithoutCallingGoogle(String token) {
        assertRejected(token, HttpStatus.FORBIDDEN);
        server.verify();
    }

    @ParameterizedTest
    @CsvSource({
            "'', test-site-key, localhost, 0.5",
            "test-project, '', localhost, 0.5",
            "test-project, test-site-key, '', 0.5",
            "test-project, test-site-key, localhost, 0",
            "test-project, test-site-key, localhost, 1.1"
    })
    void rejectsInvalidConfigurationWithoutCallingGoogle(String projectId, String siteKey, String hostname,
            double minimumScore) {
        verifier = new RecaptchaVerificationService(
                new RecaptchaVerificationService.Settings(true, projectId, siteKey, hostname, minimumScore),
                client, clientProvider);

        assertRejected("test-token", HttpStatus.SERVICE_UNAVAILABLE);
        verifyNoInteractions(clientProvider);
        server.verify();
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "{\"riskAnalysis\":{\"score\":0.9}}",
            "{\"tokenProperties\":{\"valid\":false,\"invalidReason\":\"DUPE\"}}",
            "{\"tokenProperties\":{\"valid\":true,\"hostname\":\"other.example\",\"action\":\"access_request\"},\"riskAnalysis\":{\"score\":0.9}}",
            "{\"tokenProperties\":{\"valid\":true,\"hostname\":\"localhost\",\"action\":\"other_form\"},\"riskAnalysis\":{\"score\":0.9}}",
            "{\"tokenProperties\":{\"valid\":true,\"hostname\":\"localhost\",\"action\":\"access_request\"}}",
            "{\"tokenProperties\":{\"valid\":true,\"hostname\":\"localhost\",\"action\":\"access_request\"},\"riskAnalysis\":{\"score\":0.3}}",
            "{\"tokenProperties\":{\"valid\":true,\"hostname\":\"localhost\",\"action\":\"access_request\"},\"riskAnalysis\":{\"score\":1.1}}"
    })
    void rejectsInvalidAssessmentOrLowScore(String response) {
        server.expect(requestTo(ASSESSMENTS)).andRespond(withSuccess(response, MediaType.APPLICATION_JSON));

        assertRejected("test-token", HttpStatus.FORBIDDEN);

        server.verify();
    }

    @Test
    @ExtendWith(OutputCaptureExtension.class)
    void logsRejectionReasonsWithoutLoggingTokensOrAssessmentPayload(CapturedOutput output) {
        server.expect(requestTo(ASSESSMENTS)).andRespond(withSuccess("""
                {"tokenProperties":{"valid":false,"invalidReason":"EXPIRED"}}
                """, MediaType.APPLICATION_JSON));
        server.expect(requestTo(ASSESSMENTS)).andRespond(withSuccess("""
                {"event":{"token":"response-token","siteKey":"response-site-key"},
                 "tokenProperties":{"valid":true,"hostname":"localhost","action":"access_request"},
                 "riskAnalysis":{"score":0.3,"reasons":["AUTOMATION"]}}
                """, MediaType.APPLICATION_JSON));

        assertRejected("test-token", HttpStatus.FORBIDDEN);
        assertRejected("test-token", HttpStatus.FORBIDDEN);

        assertThat(output)
                .contains("reason=invalid_token, invalidReason=EXPIRED")
                .contains("reason=score_outside_allowed_range")
                .contains("score=0.3, minimumScore=0.5, riskReasons=[AUTOMATION]")
                .doesNotContain("test-token", "test-access-token", "response-token", "response-site-key");
        server.verify();
    }

    @Test
    void rejectsWhenGoogleIsUnavailable() {
        server.expect(requestTo(ASSESSMENTS)).andRespond(withServerError());

        assertRejected("test-token", HttpStatus.SERVICE_UNAVAILABLE);

        server.verify();
    }

    @Test
    void rejectsAnEmptyAssessmentAsUnavailable() {
        server.expect(requestTo(ASSESSMENTS)).andRespond(withNoContent());

        assertRejected("test-token", HttpStatus.SERVICE_UNAVAILABLE);

        server.verify();
    }

    @Test
    void rejectsWhenSharedCredentialsAreUnavailable() throws IOException {
        when(clientProvider.getCredentials()).thenThrow(new IOException("Credentials unavailable"));

        assertRejected("test-token", HttpStatus.SERVICE_UNAVAILABLE);

        server.verify();
    }

    private void assertRejected(String token, HttpStatus status) {
        assertThatThrownBy(() -> verifier.verifySupportRequest(token))
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        exception -> assertThat(exception.getStatusCode()).isEqualTo(status));
    }
}

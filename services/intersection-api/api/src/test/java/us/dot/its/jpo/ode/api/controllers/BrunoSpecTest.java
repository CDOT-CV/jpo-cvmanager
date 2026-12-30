package us.dot.its.jpo.ode.api.controllers;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.nio.file.Files;
import java.nio.file.Path;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import us.dot.its.jpo.ode.api.TestcontainersConfiguration;

@SpringBootTest(properties = {
        "enable.api=true", "enable.email=true", "enable.report=true", "enable.wzdx-feed=true",
        "enable.haas=true", "wzdx-feed.api-key=test", "wzdx-feed.base-url=http://localhost",
        "springdoc.api-docs.enabled=true", "springdoc.enable-data-rest=false",
        "springdoc.packages-to-exclude=us.dot.its.jpo.ode.api.controllers.advice"
})
@ActiveProfiles("integration-test")
@AutoConfigureMockMvc(addFilters = false)
@Import(TestcontainersConfiguration.class)
class BrunoSpecTest {
    @Test
    void exportContract(@Autowired MockMvc mvc) throws Exception {
        var response = mvc.perform(get("/v3/api-docs"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$['paths']['/timesync/utc-millis']['get']['responses']['409']"
                        + "['content']['application/problem+json']['schema']['$ref']")
                        .value("#/components/schemas/ProblemDetail"))
                .andReturn().getResponse();
        Files.write(Path.of("target", "intersection-api.json"), response.getContentAsByteArray());
    }
}

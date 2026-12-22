package us.dot.its.jpo.ode.api.config;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;

import jakarta.servlet.http.HttpServlet;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.tomcat.servlet.TomcatServletWebServerFactory;

class RobotsTxtConfigTest {

    @ParameterizedTest
    @ValueSource(strings = { "/api", "/gateway/api" })
    void servesRobotsAtRootWithoutMovingApiRoutes(String prefix) throws Exception {
        var factory = new TomcatServletWebServerFactory();
        factory.setPort(0);
        factory.setContextPath(prefix);
        new RobotsTxtConfig().rootRobotsTxt().customize(factory);

        var server = factory.getWebServer(context -> {
            var probe = context.addServlet("probe", new HttpServlet() {
                @Override
                protected void doGet(HttpServletRequest request, HttpServletResponse response) {
                    response.setStatus(HttpServletResponse.SC_NO_CONTENT);
                }
            });
            probe.addMapping("/probe");
        });

        try (var client = HttpClient.newHttpClient()) {
            server.start();
            var root = URI.create("http://127.0.0.1:" + server.getPort());
            var robots = HttpRequest.newBuilder(root.resolve("/robots.txt"));
            var response = client.send(robots.GET().build(), HttpResponse.BodyHandlers.ofString());
            assertThat(response.statusCode()).isEqualTo(200);
            assertThat(response.headers().firstValue("Content-Type")).contains("text/plain;charset=UTF-8");
            assertThat(response.body().lines()).containsExactly(
                    "User-agent: *",
                    "Disallow: " + prefix + "/emails/",
                    "Disallow: " + prefix + "/users/unsubscribe/");

            var head = client.send(robots.method("HEAD", HttpRequest.BodyPublishers.noBody()).build(),
                    HttpResponse.BodyHandlers.ofString());
            assertThat(head.statusCode()).isEqualTo(200);
            assertThat(head.body()).isEmpty();

            var post = client.send(robots.POST(HttpRequest.BodyPublishers.noBody()).build(),
                    HttpResponse.BodyHandlers.discarding());
            assertThat(post.statusCode()).isEqualTo(404);

            var probe = client.send(HttpRequest.newBuilder(root.resolve(prefix + "/probe")).build(),
                    HttpResponse.BodyHandlers.discarding());
            assertThat(probe.statusCode()).isEqualTo(204);
            var rootProbe = client.send(HttpRequest.newBuilder(root.resolve("/probe")).build(),
                    HttpResponse.BodyHandlers.discarding());
            assertThat(rootProbe.statusCode()).isEqualTo(404);
        } finally {
            server.stop();
        }
    }
}

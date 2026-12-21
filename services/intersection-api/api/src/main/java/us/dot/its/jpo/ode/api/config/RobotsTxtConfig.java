package us.dot.its.jpo.ode.api.config;

import java.io.IOException;
import java.nio.charset.StandardCharsets;

import jakarta.servlet.ServletException;
import org.apache.catalina.connector.Request;
import org.apache.catalina.connector.Response;
import org.apache.catalina.valves.ValveBase;
import org.springframework.boot.tomcat.servlet.TomcatServletWebServerFactory;
import org.springframework.boot.web.server.WebServerFactoryCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.HttpMethod;
import org.springframework.web.servlet.config.annotation.ResourceHandlerRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@Configuration
public class RobotsTxtConfig implements WebMvcConfigurer {

    @Override
    public void addResourceHandlers(ResourceHandlerRegistry registry) {
        registry.addResourceHandler("/robots.txt").addResourceLocations("classpath:/static/");
    }

    @Bean
    WebServerFactoryCustomizer<TomcatServletWebServerFactory> rootRobotsTxt() {
        return factory -> {
            String prefix = factory.getContextPath();
            if (!prefix.isEmpty() && !"/".equals(prefix)) {
                factory.addEngineValves(new RootRobotsTxtValve(prefix));
            }
        };
    }

    private static final class RootRobotsTxtValve extends ValveBase {
        private final byte[] policy;

        private RootRobotsTxtValve(String prefix) {
            super(true);
            try {
                String path = prefix.replace("*", "%2A").replace("$", "%24");
                policy = new ClassPathResource("static/robots.txt").getContentAsString(StandardCharsets.UTF_8)
                        .replace("Disallow: /", "Disallow: " + path + "/")
                        .getBytes(StandardCharsets.UTF_8);
            } catch (IOException exception) {
                throw new IllegalStateException("Could not read the Intersection API robots.txt policy", exception);
            }
        }

        @Override
        public void invoke(Request request, Response response) throws IOException, ServletException {
            boolean get = HttpMethod.GET.matches(request.getMethod());
            if (!"/robots.txt".equals(request.getRequestURI()) || (!get && !HttpMethod.HEAD.matches(request.getMethod()))) {
                getNext().invoke(request, response);
                return;
            }

            response.setContentType("text/plain;charset=UTF-8");
            response.setContentLength(policy.length);
            if (get) {
                response.getOutputStream().write(policy);
            }
        }
    }
}

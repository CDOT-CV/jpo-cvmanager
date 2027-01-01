package us.dot.its.jpo.ode.api;

import j2735ffm.LibraryDetector;
import j2735ffm.MessageFrameCodec;

import java.nio.file.Path;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
@ConditionalOnProperty(name = "enable.asn1-decoder", havingValue = "true", matchIfMissing = true)
public class CodecConfig {

    @Value("${j2735.api.library-directory}")
    private String libraryDirectory;

    @Value("${j2735.api.text-buffer-size}")
    private long textBufferSize;

    @Value("${j2735.api.uper-buffer-size}")
    private long uperBufferSize;

    @Value("${j2735.api.error-buffer-size}")
    private long errorBufferSize;

    @Bean
    public MessageFrameCodec messageFrameCodec() {
        return new MessageFrameCodec(
                textBufferSize,
                uperBufferSize,
                errorBufferSize,
                LibraryDetector.findLibrary(Path.of(libraryDirectory), "asnapplication"));
    }
}

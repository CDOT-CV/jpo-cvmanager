package us.dot.its.jpo.ode.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import j2735ffm.ConvertException;
import j2735ffm.MessageFrameCodec;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HexFormat;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.DisabledOnOs;
import org.junit.jupiter.api.condition.OS;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.ConfigDataApplicationContextInitializer;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.junit.jupiter.SpringJUnitConfig;
import org.xmlunit.builder.DiffBuilder;
import org.xmlunit.diff.Diff;

/** Decodes with the native library. The codec has no macOS library. */
@DisabledOnOs(OS.MAC)
@SpringJUnitConfig(classes = CodecConfig.class, initializers = ConfigDataApplicationContextInitializer.class)
@TestPropertySource(properties = "spring.config.location=file:src/main/resources/application.yaml")
class CodecConfigTest {

    private static final Path RESOURCES = Path.of("src/test/resources");

    @Autowired
    private MessageFrameCodec codec;

    @ParameterizedTest
    @CsvSource({ "Bsm,0014", "Map,0012", "Psm,0020", "Spat,0013", "Srm,001d", "Ssm,001e", "Tim,001f" })
    void decodesReferenceMessage(String type, String messageId) throws IOException {
        String uper = Files.readString(RESOURCES.resolve("uper/Reference" + type + "UPER.txt")).strip().toLowerCase();
        String expected = Files.readString(RESOURCES.resolve("xml/Ode.Reference" + type + "XER.xml"));

        // Skip the header that some reference files have.
        String frame = uper.substring(uper.indexOf(messageId));
        String xer = codec.uperToXer(HexFormat.of().parseHex(frame));

        Diff diff = DiffBuilder.compare(expected).withTest(xer).ignoreWhitespace().checkForIdentical().build();
        assertThat(diff.hasDifferences()).as(diff.toString()).isFalse();
    }

    @Test
    void rejectsInvalidMessage() {
        byte[] invalid = HexFormat.of().parseHex("0012ffff");

        assertThatThrownBy(() -> codec.uperToXer(invalid)).hasCauseInstanceOf(ConvertException.class);
    }
}

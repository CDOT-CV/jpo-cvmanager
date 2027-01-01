package us.dot.its.jpo.ode.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.fasterxml.jackson.dataformat.xml.XmlMapper;
import j2735ffm.ConvertException;
import j2735ffm.MessageFrameCodec;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HexFormat;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.DisabledOnOs;
import org.junit.jupiter.api.condition.OS;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.test.util.ReflectionTestUtils;

/** Decodes with the native library. The codec has no macOS library. */
@DisabledOnOs(OS.MAC)
class CodecConfigTest {

    private static final Path RESOURCES = Path.of("src/test/resources");
    private static final XmlMapper XML = new XmlMapper();

    // The codec allows one native library path per JVM, so all tests share one codec.
    private static MessageFrameCodec codec;

    @BeforeAll
    static void createCodec() {
        CodecConfig config = new CodecConfig();
        ReflectionTestUtils.setField(config, "libraryDirectory", "target/libs");
        ReflectionTestUtils.setField(config, "textBufferSize", 262144L);
        ReflectionTestUtils.setField(config, "uperBufferSize", 8192L);
        ReflectionTestUtils.setField(config, "errorBufferSize", 256L);
        codec = config.messageFrameCodec();
    }

    @ParameterizedTest
    @CsvSource({ "Bsm,0014", "Map,0012", "Psm,0020", "Spat,0013", "Srm,001d", "Ssm,001e", "Tim,001f" })
    void decodesReferenceMessage(String type, String messageId) throws IOException {
        String uper = Files.readString(RESOURCES.resolve("uper/Reference" + type + "UPER.txt")).strip().toLowerCase();
        String expected = Files.readString(RESOURCES.resolve("xml/Ode.Reference" + type + "XER.xml"));

        // Skip the header that some reference files have.
        String frame = uper.substring(uper.indexOf(messageId));
        String xer = codec.uperToXer(HexFormat.of().parseHex(frame));

        assertThat(XML.readTree(xer)).isEqualTo(XML.readTree(expected));
    }

    @Test
    void rejectsInvalidMessage() {
        byte[] invalid = HexFormat.of().parseHex("0012ffff");

        assertThatThrownBy(() -> codec.uperToXer(invalid)).hasCauseInstanceOf(ConvertException.class);
    }
}

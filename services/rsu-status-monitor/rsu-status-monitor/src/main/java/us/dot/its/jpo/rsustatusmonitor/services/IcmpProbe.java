package us.dot.its.jpo.rsustatusmonitor.services;

import java.io.IOException;
import java.util.concurrent.TimeUnit;
import org.springframework.stereotype.Component;

/** Runs bounded Linux ICMP echo attempts against addresses from the RSU inventory. */
@Component
public class IcmpProbe {

    public enum Outcome { REACHABLE, UNREACHABLE, ERROR }

    public Outcome ping(String address, int timeoutSeconds, int attempts) throws InterruptedException {
        try {
            boolean error = false;
            for (int attempt = 0; attempt < attempts; attempt++) {
                var outcome = attempt(address, timeoutSeconds);
                if (outcome == Outcome.REACHABLE) {
                    return Outcome.REACHABLE;
                }
                error |= outcome == Outcome.ERROR;
            }
            return error ? Outcome.ERROR : Outcome.UNREACHABLE;
        } catch (IOException e) {
            return Outcome.ERROR;
        }
    }

    private Outcome attempt(String address, int timeoutSeconds) throws IOException, InterruptedException {
        Process process = start(address, timeoutSeconds);
        try {
            // Allow a little time for process startup beyond iputils' own reply deadline.
            if (!process.waitFor(timeoutSeconds + 1L, TimeUnit.SECONDS)) {
                return Outcome.ERROR;
            }
            return switch (process.exitValue()) {
                case 0 -> Outcome.REACHABLE;
                case 1 -> Outcome.UNREACHABLE;
                default -> Outcome.ERROR;
            };
        } finally {
            if (process.isAlive()) {
                process.destroyForcibly();
            }
        }
    }

    Process start(String address, int timeoutSeconds) throws IOException {
        return new ProcessBuilder("ping", "-n", "-c", "1", "-W", Integer.toString(timeoutSeconds), "--", address)
                .redirectOutput(ProcessBuilder.Redirect.DISCARD)
                .redirectError(ProcessBuilder.Redirect.DISCARD)
                .start();
    }
}

package us.dot.its.jpo.rsustatusmonitor.services;

import java.io.IOException;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import us.dot.its.jpo.rsustatusmonitor.services.IcmpProbe.Outcome;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.*;

class IcmpProbeTest {
    private static final String ADDRESS = "192.0.2.10";
    private final IcmpProbe probe = spy(new IcmpProbe());

    @Test
    void retriesAMissedReplyAndAcceptsTheSecondReply() throws Exception {
        doReturn(exited(1), exited(0)).when(probe).start(ADDRESS, 2);

        assertEquals(Outcome.REACHABLE, probe.ping(ADDRESS, 2, 2));
        verify(probe, times(2)).start(ADDRESS, 2);
    }

    @Test
    void reportsOfflineWhenBothAttemptsMiss() throws Exception {
        doReturn(exited(1), exited(1)).when(probe).start(ADDRESS, 2);

        assertEquals(Outcome.UNREACHABLE, probe.ping(ADDRESS, 2, 2));
        verify(probe, times(2)).start(ADDRESS, 2);
    }

    @Test
    void killsAStuckProcessAndDoesNotTreatItAsAnOfflineDevice() throws Exception {
        var stuck = mock(Process.class);
        when(stuck.isAlive()).thenReturn(true);
        doReturn(stuck, exited(1)).when(probe).start(ADDRESS, 2);

        assertEquals(Outcome.ERROR, probe.ping(ADDRESS, 2, 2));
        verify(stuck).waitFor(3, TimeUnit.SECONDS);
        verify(stuck).destroyForcibly();
    }

    @Test
    void keepsLaunchFailuresDistinctFromMissedReplies() throws Exception {
        doThrow(new IOException("ping is unavailable")).when(probe).start(ADDRESS, 2);

        assertEquals(Outcome.ERROR, probe.ping(ADDRESS, 2, 2));
        verify(probe).start(ADDRESS, 2);
    }

    private Process exited(int code) throws InterruptedException {
        var process = mock(Process.class);
        when(process.waitFor(3, TimeUnit.SECONDS)).thenReturn(true);
        when(process.exitValue()).thenReturn(code);
        return process;
    }
}

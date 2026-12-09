package us.dot.its.jpo.ode.api.tasks;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Instant;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;

import us.dot.its.jpo.conflictmonitor.monitor.models.notifications.ConnectionOfTravelNotification;
import us.dot.its.jpo.conflictmonitor.monitor.models.notifications.Notification;
import us.dot.its.jpo.ode.api.accessors.counts.CountsRepository;
import us.dot.its.jpo.ode.api.models.postgres.tables.Intersection;
import us.dot.its.jpo.ode.api.models.postgres.tables.IntersectionOrganization;
import us.dot.its.jpo.ode.api.accessors.notifications.active_notification.ActiveNotificationRepository;
import us.dot.its.jpo.ode.api.emails.generators.IntersectionNotificationSummaryEmailGenerator;
import us.dot.its.jpo.ode.api.models.MessageCount;
import us.dot.its.jpo.ode.api.models.postgres.tables.Organization;
import us.dot.its.jpo.ode.api.models.emails.EmailCategory;
import us.dot.its.jpo.ode.api.models.emails.EmailContent;
import us.dot.its.jpo.ode.api.models.emails.EmailFrequency;
import us.dot.its.jpo.ode.api.models.emails.EmailRecipient;
import us.dot.its.jpo.ode.api.models.emails.contents.message_counts.MessageCountEmailContents;
import us.dot.its.jpo.ode.api.models.emails.contents.message_counts.MessageCountRsuItem;
import us.dot.its.jpo.ode.api.models.emails.contents.IntersectionNotificationSummaryEmailContents;
import us.dot.its.jpo.ode.api.repositories.IntersectionOrganizationRepository;
import us.dot.its.jpo.ode.api.repositories.OrganizationRepository;
import us.dot.its.jpo.ode.api.services.EmailService;

@ExtendWith(MockitoExtension.class)
public class EmailTaskTest {

    private static IntersectionOrganization assignment(String intersectionNumber, String orgName) {
        Intersection intersection = new Intersection();
        intersection.setIntersectionNumber(intersectionNumber);
        Organization organization = new Organization();
        organization.setName(orgName);
        IntersectionOrganization assignment = new IntersectionOrganization();
        assignment.setIntersection(intersection);
        assignment.setOrganization(organization);
        return assignment;
    }

    @Mock
    private EmailService emailService;

    @Mock
    private ActiveNotificationRepository activeNotificationRepo;

    @Mock
    private IntersectionNotificationSummaryEmailGenerator emailGenerator;

    @Mock
    private CountsRepository countsRepository;

    @Mock
    private OrganizationRepository organizationRepository;

    @Mock
    private IntersectionOrganizationRepository intersectionOrganizationRepository;

    private EmailTask emailTask;

    private final int maximumResponseSize = 10;

    @BeforeEach
    void setUp() {
        emailTask = new EmailTask(emailService, activeNotificationRepo, maximumResponseSize, emailGenerator,
                countsRepository, organizationRepository, intersectionOrganizationRepository, "test");
    }

    Notification createNotification(String key, String heading, String text, int intersectionId, long generatedAt) {
        Notification n = new ConnectionOfTravelNotification();
        n.key = key;
        n.setNotificationHeading(heading);
        n.setNotificationText(text);
        n.setIntersectionID(intersectionId);
        n.setNotificationGeneratedAt(generatedAt);
        return n;
    }

    private static Organization organization(String name) {
        Organization org = new Organization();
        org.setName(name);
        return org;
    }

    @Test
    void testSendDailyCountEmails() {
        when(organizationRepository.findAll()).thenReturn(List.of(organization("Test Organization")));
        when(countsRepository.getRsuOrganizationMessageCounts(eq("Test Organization"), eq("BSM"), anyLong(),
                anyLong()))
                .thenReturn(List.of(new MessageCount("BSM", "192.168.1.1", 100L, 95L, "I-25")));
        when(countsRepository.getRsuOrganizationMessageCounts(eq("Test Organization"), eq("Map"), anyLong(),
                anyLong()))
                .thenReturn(List.of(new MessageCount("MAP", "192.168.1.1", 3600L, 1L, "I-25")));
        when(countsRepository.getRsuOrganizationMessageCounts(eq("Test Organization"), eq("SPaT"), anyLong(),
                anyLong()))
                .thenReturn(List.of(new MessageCount("SPAT", "192.168.1.1", 50L, 50L, "I-25")));
        when(countsRepository.getRsuOrganizationMessageCounts(eq("Test Organization"), eq("TIM"), anyLong(),
                anyLong()))
                .thenReturn(Collections.emptyList());
        when(countsRepository.getRsuOrganizationMessageCounts(eq("Test Organization"), eq("SRM"), anyLong(),
                anyLong()))
                .thenReturn(Collections.emptyList());
        when(countsRepository.getRsuOrganizationMessageCounts(eq("Test Organization"), eq("SSM"), anyLong(),
                anyLong()))
                .thenReturn(Collections.emptyList());

        emailTask.sendDailyCountEmails();

        ArgumentCaptor<MessageCountEmailContents> captor = ArgumentCaptor.forClass(MessageCountEmailContents.class);
        verify(emailService, times(1)).sendMessageCounts(captor.capture());
        verify(emailService, never()).sendEmails(anyList(), any());

        MessageCountEmailContents sent = captor.getValue();
        assertThat(sent.getOrganizationName()).isEqualTo("Test Organization");
        assertThat(sent.getDeploymentTitle()).isEqualTo("test Environment Counts - Test Organization");
        assertThat(sent.getMessageTypeList()).containsExactly("BSM", "TIM", "Map", "SPaT", "SRM", "SSM");
        assertThat(sent.getStartDate()).isNotNull();
        assertThat(sent.getEndDate()).isNotNull();
        assertThat(sent.getRsuCounts()).hasSize(1);

        MessageCountRsuItem rsuItem = sent.getRsuCounts().get(0);
        assertThat(rsuItem.getRsuIp()).isEqualTo("192.168.1.1");
        assertThat(rsuItem.getPrimaryRoute()).isEqualTo("I-25");
        assertThat(rsuItem.getMessageCountsByType().get("BSM").getIn()).isEqualTo(100);
        assertThat(rsuItem.getMessageCountsByType().get("BSM").getOut()).isEqualTo(95);
        assertThat(rsuItem.getMessageCountsByType().get("Map").getIn()).isEqualTo(3600);
        assertThat(rsuItem.getMessageCountsByType().get("Map").getOut()).isEqualTo(1);
        assertThat(rsuItem.getMessageCountsByType().get("SPaT").getIn()).isEqualTo(50);
        assertThat(rsuItem.getMessageCountsByType().get("SPaT").getOut()).isEqualTo(50);
        assertThat(rsuItem.getMessageCountsByType().get("TIM").getIn()).isEqualTo(0);
        assertThat(rsuItem.getMessageCountsByType().get("TIM").getOut()).isEqualTo(0);
        assertThat(rsuItem.getMessageCountsByType().get("SRM").getIn()).isEqualTo(0);
        assertThat(rsuItem.getMessageCountsByType().get("SSM").getIn()).isEqualTo(0);
    }

    @Test
    void testSendDailyCountEmails_EmptyCounts() {
        when(organizationRepository.findAll()).thenReturn(List.of(organization("Test Organization")));
        when(countsRepository.getRsuOrganizationMessageCounts(anyString(), anyString(), anyLong(), anyLong()))
                .thenReturn(Collections.emptyList());

        emailTask.sendDailyCountEmails();

        verify(emailService, never()).sendMessageCounts(any());
        verify(emailService, never()).sendEmails(any(), any());
    }

    @Test
    void testToMessageCountEmailContentsGroupsByRsuAndCanonicalizesTypes() {
        List<MessageCount> counts = new ArrayList<>();
        counts.add(new MessageCount("BSM", "10.0.0.1", 10L, 9L, "US-36"));
        counts.add(new MessageCount("MAP", "10.0.0.1", 3600L, 1L, "US-36"));
        counts.add(new MessageCount("SPAT", "10.0.0.2", 20L, 20L, "I-70"));

        LocalDateTime end = LocalDateTime.of(2026, 9, 2, 0, 0, 0);
        LocalDateTime start = end.minusDays(1);

        MessageCountEmailContents contents = emailTask.toMessageCountEmailContents("CDOT", counts, start, end);

        assertThat(contents.getOrganizationName()).isEqualTo("CDOT");
        assertThat(contents.getRsuCounts()).hasSize(2);

        MessageCountRsuItem first = contents.getRsuCounts().get(0);
        assertThat(first.getRsuIp()).isEqualTo("10.0.0.1");
        assertThat(first.getPrimaryRoute()).isEqualTo("US-36");
        assertThat(first.getMessageCountsByType()).containsKeys("BSM", "TIM", "Map", "SPaT", "SRM", "SSM");
        assertThat(first.getMessageCountsByType().get("BSM").getIn()).isEqualTo(10);
        assertThat(first.getMessageCountsByType().get("Map").getOut()).isEqualTo(1);

        MessageCountRsuItem second = contents.getRsuCounts().get(1);
        assertThat(second.getRsuIp()).isEqualTo("10.0.0.2");
        assertThat(second.getMessageCountsByType().get("SPaT").getIn()).isEqualTo(20);
        assertThat(second.getMessageCountsByType().get("BSM").getIn()).isEqualTo(0);
    }

    @Test
    void testToMessageCountEmailContentsSkipsNullIps() {
        List<MessageCount> counts = List.of(new MessageCount("BSM", null, 10L, 9L, "US-36"));
        LocalDateTime end = LocalDateTime.of(2026, 9, 2, 0, 0, 0);

        MessageCountEmailContents contents = emailTask.toMessageCountEmailContents("CDOT", counts, end.minusDays(1),
                end);

        assertThat(contents.getRsuCounts()).isEmpty();
    }

    @Test
    void testGetActiveNotificationsReturnsContent() {
        Notification n1 = createNotification("k1", "h1", "t1", 1, Instant.now().toEpochMilli());
        Notification n2 = createNotification("k2", "h2", "t2", 2, Instant.now().toEpochMilli());
        List<Notification> notifications = Arrays.asList(n1, n2);
        Page<Notification> page = new PageImpl<>(notifications, PageRequest.of(0, maximumResponseSize),
                notifications.size());
        when(activeNotificationRepo.find(null, null, null, PageRequest.of(0, maximumResponseSize))).thenReturn(page);

        List<Notification> result = emailTask.getActiveNotifications();
        assertThat(result).containsExactly(n1, n2);
    }

    @Test
    void testGetNewNotificationsFindsNew() {
        Notification old1 = createNotification("k1", "h1", "t1", 1, 1000);
        Notification new1 = createNotification("k2", "h2", "t2", 2, 2000);
        List<Notification> oldList = Collections.singletonList(old1);
        List<Notification> newList = Arrays.asList(old1, new1);

        List<Notification> result = emailTask.getNewNotifications(newList, oldList);
        assertThat(result).containsExactly(new1);
    }

    @Test
    void testGetNewNotificationsNoneNew() {
        Notification old1 = createNotification("k1", "h1", "t1", 1, 1000);
        List<Notification> oldList = Collections.singletonList(old1);
        List<Notification> newList = Collections.singletonList(old1);

        List<Notification> result = emailTask.getNewNotifications(newList, oldList);
        assertThat(result).isEmpty();
    }

    @Test
    void testSendHourlyNotificationsFirstRunSetsLastHourList() {
        Notification n1 = createNotification("k1", "h1", "t1", 1, 1000);
        List<Notification> notifications = Collections.singletonList(n1);
        Page<Notification> page = new PageImpl<>(notifications, PageRequest.of(0, maximumResponseSize),
                notifications.size());
        when(activeNotificationRepo.find(null, null, null, PageRequest.of(0, maximumResponseSize))).thenReturn(page);

        emailTask.sendHourlyNotifications();

        // Should set lastHourList and not send email
        verify(emailService, never()).sendEmails(anyList(), any());
    }

    @Test
    void testSendHourlyNotificationsSendsEmailOnNew() {
        Notification old1 = createNotification("k1", "h1", "t1", 1, 1000);
        Notification new1 = createNotification("k2", "h2", "t2", 2, 2000);
        List<Notification> oldList = Collections.singletonList(old1);
        List<Notification> newList = Arrays.asList(old1, new1);

        Page<Notification> page1 = new PageImpl<>(oldList, PageRequest.of(0, maximumResponseSize), oldList.size());
        Page<Notification> page2 = new PageImpl<>(newList, PageRequest.of(0, maximumResponseSize), newList.size());

        when(activeNotificationRepo.find(null, null, null, PageRequest.of(0, maximumResponseSize)))
                .thenReturn(page1)
                .thenReturn(page2);

        emailTask.sendHourlyNotifications();

        List<EmailRecipient> recipients = List.of(new EmailRecipient("email", "name"));
        when(intersectionOrganizationRepository.findAllByIntersectionNumbers(List.of("2")))
                .thenReturn(List.of(assignment("2", "Org A")));
        when(emailService.getUsersForNotificationTypeByOrganization(EmailCategory.INTERSECTION_NOTIFICATION_SUMMARY,
                "Org A", EmailFrequency.ONCE_PER_HOUR)).thenReturn(recipients);

        EmailContent content = new EmailContent("subject", "body");
        when(emailGenerator.generateEmailBody(any())).thenReturn(content);

        emailTask.sendHourlyNotifications();

        verify(emailService).sendEmails(eq(recipients), eq(content));
    }

    @Test
    void testDoNotSendHourlyNotificationsWhenNoRecipients() {
        Notification old1 = createNotification("k1", "h1", "t1", 1, 1000);
        Notification new1 = createNotification("k2", "h2", "t2", 2, 2000);
        List<Notification> oldList = Collections.singletonList(old1);
        List<Notification> newList = Arrays.asList(old1, new1);

        Page<Notification> page1 = new PageImpl<>(oldList, PageRequest.of(0, maximumResponseSize), oldList.size());
        Page<Notification> page2 = new PageImpl<>(newList, PageRequest.of(0, maximumResponseSize), newList.size());

        when(activeNotificationRepo.find(null, null, null, PageRequest.of(0, maximumResponseSize)))
                .thenReturn(page1)
                .thenReturn(page2);

        emailTask.sendHourlyNotifications();

        List<EmailRecipient> recipients = Collections.emptyList();
        when(intersectionOrganizationRepository.findAllByIntersectionNumbers(List.of("2")))
                .thenReturn(List.of(assignment("2", "Org A")));
        when(emailService.getUsersForNotificationTypeByOrganization(EmailCategory.INTERSECTION_NOTIFICATION_SUMMARY,
                "Org A", EmailFrequency.ONCE_PER_HOUR)).thenReturn(recipients);

        emailTask.sendHourlyNotifications();

        verify(emailService, never()).sendEmails(anyList(), any(EmailContent.class));
    }

    @Test
    void testSendDailyNotificationsFirstRunSetsLastDayList() {
        Notification n1 = createNotification("k1", "h1", "t1", 1, 1000);
        List<Notification> notifications = Collections.singletonList(n1);
        Page<Notification> page = new PageImpl<>(notifications, PageRequest.of(0, maximumResponseSize),
                notifications.size());
        when(activeNotificationRepo.find(null, null, null, PageRequest.of(0, maximumResponseSize))).thenReturn(page);

        emailTask.sendDailyNotifications();

        verify(emailService, never()).sendEmails(anyList(), any());
    }

    @Test
    void testSendDailyNotificationsSendsEmailOnNew() {
        Notification old1 = createNotification("k1", "h1", "t1", 1, 1000);
        Notification new1 = createNotification("k2", "h2", "t2", 2, 2000);
        List<Notification> oldList = Collections.singletonList(old1);
        List<Notification> newList = Arrays.asList(old1, new1);

        Page<Notification> page1 = new PageImpl<>(oldList, PageRequest.of(0, maximumResponseSize), oldList.size());
        Page<Notification> page2 = new PageImpl<>(newList, PageRequest.of(0, maximumResponseSize), newList.size());

        when(activeNotificationRepo.find(null, null, null, PageRequest.of(0, maximumResponseSize)))
                .thenReturn(page1)
                .thenReturn(page2);

        emailTask.sendDailyNotifications();

        List<EmailRecipient> recipients = List.of(new EmailRecipient("email", "name"));
        when(intersectionOrganizationRepository.findAllByIntersectionNumbers(List.of("2")))
                .thenReturn(List.of(assignment("2", "Org A")));
        when(emailService.getUsersForNotificationTypeByOrganization(EmailCategory.INTERSECTION_NOTIFICATION_SUMMARY,
                "Org A", EmailFrequency.ONCE_PER_DAY)).thenReturn(recipients);

        EmailContent content = new EmailContent("subject", "body");
        when(emailGenerator.generateEmailBody(any())).thenReturn(content);

        emailTask.sendDailyNotifications();

        verify(emailService).sendEmails(eq(recipients), eq(content));
    }

    @Test
    void testSendWeeklyNotificationsFirstRunSetsLastWeekList() {
        Notification n1 = createNotification("k1", "h1", "t1", 1, 1000);
        List<Notification> notifications = Collections.singletonList(n1);
        Page<Notification> page = new PageImpl<>(notifications, PageRequest.of(0, maximumResponseSize),
                notifications.size());
        when(activeNotificationRepo.find(null, null, null, PageRequest.of(0, maximumResponseSize))).thenReturn(page);

        emailTask.sendWeeklyNotifications();

        verify(emailService, never()).sendEmails(anyList(), any());
    }

    @Test
    void testSendWeeklyNotificationsSendsEmailOnNew() {
        Notification old1 = createNotification("k1", "h1", "t1", 1, 1000);
        Notification new1 = createNotification("k2", "h2", "t2", 2, 2000);
        List<Notification> oldList = Collections.singletonList(old1);
        List<Notification> newList = Arrays.asList(old1, new1);

        Page<Notification> page1 = new PageImpl<>(oldList, PageRequest.of(0, maximumResponseSize), oldList.size());
        Page<Notification> page2 = new PageImpl<>(newList, PageRequest.of(0, maximumResponseSize), newList.size());

        when(activeNotificationRepo.find(null, null, null, PageRequest.of(0, maximumResponseSize)))
                .thenReturn(page1)
                .thenReturn(page2);

        emailTask.sendWeeklyNotifications();

        List<EmailRecipient> recipients = List.of(new EmailRecipient("email", "name"));
        when(intersectionOrganizationRepository.findAllByIntersectionNumbers(List.of("2")))
                .thenReturn(List.of(assignment("2", "Org A")));
        when(emailService.getUsersForNotificationTypeByOrganization(EmailCategory.INTERSECTION_NOTIFICATION_SUMMARY,
                "Org A", EmailFrequency.ONCE_PER_WEEK)).thenReturn(recipients);

        EmailContent content = new EmailContent("subject", "body");
        when(emailGenerator.generateEmailBody(any())).thenReturn(content);

        emailTask.sendWeeklyNotifications();

        verify(emailService).sendEmails(eq(recipients), eq(content));
    }

    @Test
    void testSendMonthlyNotificationsFirstRunSetsLastMonthList() {
        Notification n1 = createNotification("k1", "h1", "t1", 1, 1000);
        List<Notification> notifications = Collections.singletonList(n1);
        Page<Notification> page = new PageImpl<>(notifications, PageRequest.of(0, maximumResponseSize),
                notifications.size());
        when(activeNotificationRepo.find(null, null, null, PageRequest.of(0, maximumResponseSize))).thenReturn(page);

        emailTask.sendMonthlyNotifications();

        verify(emailService, never()).sendEmails(anyList(), any());
    }

    @Test
    void testSendMonthlyNotificationsSendsEmailOnNew() {
        Notification old1 = createNotification("k1", "h1", "t1", 1, 1000);
        Notification new1 = createNotification("k2", "h2", "t2", 2, 2000);
        List<Notification> oldList = Collections.singletonList(old1);
        List<Notification> newList = Arrays.asList(old1, new1);

        Page<Notification> page1 = new PageImpl<>(oldList, PageRequest.of(0, maximumResponseSize), oldList.size());
        Page<Notification> page2 = new PageImpl<>(newList, PageRequest.of(0, maximumResponseSize), newList.size());

        when(activeNotificationRepo.find(null, null, null, PageRequest.of(0, maximumResponseSize)))
                .thenReturn(page1)
                .thenReturn(page2);

        emailTask.sendMonthlyNotifications();

        List<EmailRecipient> recipients = List.of(new EmailRecipient("email", "name"));
        when(intersectionOrganizationRepository.findAllByIntersectionNumbers(List.of("2")))
                .thenReturn(List.of(assignment("2", "Org A")));
        when(emailService.getUsersForNotificationTypeByOrganization(EmailCategory.INTERSECTION_NOTIFICATION_SUMMARY,
                "Org A", EmailFrequency.ONCE_PER_MONTH)).thenReturn(recipients);

        EmailContent content = new EmailContent("subject", "body");
        when(emailGenerator.generateEmailBody(any())).thenReturn(content);

        emailTask.sendMonthlyNotifications();

        verify(emailService).sendEmails(eq(recipients), eq(content));
    }

    @Test
    void testSendIntersectionNotificationSummariesGroupsByOrganization() {
        Notification sharedIntersection = createNotification("k1", "h1", "t1", 1, 1000);
        Notification orgAOnly = createNotification("k2", "h2", "t2", 2, 2000);
        Notification unassigned = createNotification("k3", "h3", "t3", 3, 3000);

        when(intersectionOrganizationRepository.findAllByIntersectionNumbers(List.of("1", "2", "3")))
                .thenReturn(List.of(
                        assignment("1", "Org A"),
                        assignment("1", "Org B"),
                        assignment("2", "Org A")));
        List<EmailRecipient> orgARecipients = List.of(new EmailRecipient("a@example.com", null));
        List<EmailRecipient> orgBRecipients = List.of(new EmailRecipient("b@example.com", null));
        when(emailService.getUsersForNotificationTypeByOrganization(EmailCategory.INTERSECTION_NOTIFICATION_SUMMARY,
                "Org A", EmailFrequency.ONCE_PER_DAY)).thenReturn(orgARecipients);
        when(emailService.getUsersForNotificationTypeByOrganization(EmailCategory.INTERSECTION_NOTIFICATION_SUMMARY,
                "Org B", EmailFrequency.ONCE_PER_DAY)).thenReturn(orgBRecipients);
        EmailContent content = new EmailContent("subject", "body");
        ArgumentCaptor<IntersectionNotificationSummaryEmailContents> contentsCaptor = ArgumentCaptor
                .forClass(IntersectionNotificationSummaryEmailContents.class);
        when(emailGenerator.generateEmailBody(contentsCaptor.capture())).thenReturn(content);

        emailTask.sendIntersectionNotificationSummaries(List.of(sharedIntersection, orgAOnly, unassigned),
                EmailFrequency.ONCE_PER_DAY);

        // Org A gets both of its intersections; Org B only the shared one; intersection 3 is skipped
        assertThat(contentsCaptor.getAllValues()).hasSize(2);
        assertThat(contentsCaptor.getAllValues().get(0).getNotifications())
                .containsExactly(sharedIntersection, orgAOnly);
        assertThat(contentsCaptor.getAllValues().get(1).getNotifications())
                .containsExactly(sharedIntersection);
        verify(emailService).sendEmails(orgARecipients, content);
        verify(emailService).sendEmails(orgBRecipients, content);
    }

    @Test
    void testSendIntersectionNotificationSummariesSendsSharedIntersectionOncePerRecipient() {
        Notification sharedIntersection = createNotification("k1", "h1", "t1", 1, 1000);
        Notification orgAOnly = createNotification("k2", "h2", "t2", 2, 2000);
        Notification orgBOnly = createNotification("k3", "h3", "t3", 3, 3000);

        when(intersectionOrganizationRepository.findAllByIntersectionNumbers(List.of("1", "2", "3")))
                .thenReturn(List.of(
                        assignment("1", "Org A"),
                        assignment("1", "Org B"),
                        assignment("2", "Org A"),
                        assignment("3", "Org B")));
        EmailRecipient bothOrgs = new EmailRecipient("both@example.com", null);
        EmailRecipient orgAOnlyRecipient = new EmailRecipient("a@example.com", null);
        when(emailService.getUsersForNotificationTypeByOrganization(EmailCategory.INTERSECTION_NOTIFICATION_SUMMARY,
                "Org A", EmailFrequency.ONCE_PER_DAY)).thenReturn(List.of(bothOrgs, orgAOnlyRecipient));
        when(emailService.getUsersForNotificationTypeByOrganization(EmailCategory.INTERSECTION_NOTIFICATION_SUMMARY,
                "Org B", EmailFrequency.ONCE_PER_DAY)).thenReturn(List.of(bothOrgs));
        ArgumentCaptor<IntersectionNotificationSummaryEmailContents> contentsCaptor = ArgumentCaptor
                .forClass(IntersectionNotificationSummaryEmailContents.class);
        EmailContent bothOrgsContent = new EmailContent("subject", "both");
        EmailContent orgAContent = new EmailContent("subject", "org a");
        when(emailGenerator.generateEmailBody(contentsCaptor.capture())).thenReturn(bothOrgsContent, orgAContent);

        emailTask.sendIntersectionNotificationSummaries(List.of(sharedIntersection, orgAOnly, orgBOnly),
                EmailFrequency.ONCE_PER_DAY);

        // The recipient in both organizations gets one email with the shared intersection listed once
        assertThat(contentsCaptor.getAllValues()).hasSize(2);
        assertThat(contentsCaptor.getAllValues().get(0).getNotifications())
                .containsExactly(sharedIntersection, orgAOnly, orgBOnly);
        assertThat(contentsCaptor.getAllValues().get(1).getNotifications())
                .containsExactly(sharedIntersection, orgAOnly);
        verify(emailService).sendEmails(List.of(bothOrgs), bothOrgsContent);
        verify(emailService).sendEmails(List.of(orgAOnlyRecipient), orgAContent);
        verify(emailService, times(2)).sendEmails(anyList(), any());
    }

    @Test
    void testSendIntersectionNotificationSummariesSkipsUnassignedIntersections() {
        Notification unassigned = createNotification("k1", "h1", "t1", 9, 1000);
        when(intersectionOrganizationRepository.findAllByIntersectionNumbers(List.of("9")))
                .thenReturn(List.of());

        emailTask.sendIntersectionNotificationSummaries(List.of(unassigned), EmailFrequency.ONCE_PER_HOUR);

        verify(emailService, never()).getUsersForNotificationTypeByOrganization(any(), anyString(), any());
        verify(emailService, never()).sendEmails(anyList(), any());
    }
}

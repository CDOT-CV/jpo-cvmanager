package us.dot.its.jpo.ode.api.services;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.Spy;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import us.dot.its.jpo.ode.api.models.UserRole;
import us.dot.its.jpo.ode.api.models.keycloak.CvManagerAuthToken;
import us.dot.its.jpo.ode.api.models.postgres.tables.Organization;
import us.dot.its.jpo.ode.api.repositories.IntersectionRepository;
import us.dot.its.jpo.ode.api.repositories.RsuCredentialRepository;
import us.dot.its.jpo.ode.api.repositories.RsuRepository;
import us.dot.its.jpo.ode.api.repositories.SnmpCredentialRepository;

import java.net.InetAddress;
import java.net.UnknownHostException;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class PermissionServiceTest {

    @Mock
    private IntersectionRepository intersectionRepository;

    @Mock
    private RsuRepository rsuRepository;

    @Mock
    private RsuCredentialRepository rsuCredentialRepository;

    @Mock
    private SnmpCredentialRepository snmpCredentialRepository;

    @Mock
    private SecurityContext securityContext;

    @Mock
    private CvManagerAuthToken authToken;

    @Spy
    @InjectMocks
    private PermissionService permissionService;

    private String tokenString = "mock-token";
    private Organization testOrg = new Organization();

    @BeforeEach
    void setUp() {
        SecurityContextHolder.setContext(securityContext);
        testOrg.setName("TestOrg");
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
        RequestContextHolder.resetRequestAttributes();
    }

    private JwtAuthenticationToken createAuthenticatedToken(String email) {
        Jwt jwt = Jwt.withTokenValue("token")
                .header("alg", "none")
                .claim("preferred_username", email)
                .build();
        JwtAuthenticationToken token = new JwtAuthenticationToken(jwt);
        token.setAuthenticated(true);
        return token;
    }

    /**
     * Sets up both Authorization and Organization headers
     */
    private void setupRequestWithHeaders(String bearerToken, String organization) {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.addHeader("Authorization", "Bearer " + bearerToken);
        if (organization != null) {
            request.addHeader("Organization", organization);
        }
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));
    }

    // ==================== getOrganizationById Tests ====================

    @Test
    void testGetOrganizationById_Found() {
        testOrg.setId(123);
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        when(authToken.getQualifiedOrgList(UserRole.USER)).thenReturn(List.of(testOrg));

        assertSame(testOrg, permissionService.getOrganizationById(123));
    }

    @Test
    void testGetOrganizationById_NotFound() {
        testOrg.setId(123);
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        when(authToken.getQualifiedOrgList(UserRole.USER)).thenReturn(List.of(testOrg));

        assertThrows(AccessDeniedException.class, () -> permissionService.getOrganizationById(456));
    }

    // ==================== getAllowedIntersectionIds Tests ====================

    @Test
    void testGetAllowedIntersectionIdsByEmail() {
        when(intersectionRepository.findAllowedIntersectionIdsByEmail("test@example.com"))
                .thenReturn(List.of("123", "456", "789"));

        List<Integer> result = permissionService.getAllowedIntersectionIdsByEmail("test@example.com");

        assertEquals(List.of(123, 456, 789), result);
        verify(intersectionRepository).findAllowedIntersectionIdsByEmail("test@example.com");
    }

    @Test
    void testGetAllowedIntersectionIdsByOrganization() {
        when(intersectionRepository.findIntersectionsByOrganizationId(1))
                .thenReturn(List.of("111", "222"));

        List<Integer> result = permissionService.getAllowedIntersectionIdsByOrganization(1);

        assertEquals(List.of(111, 222), result);
        verify(intersectionRepository).findIntersectionsByOrganizationId(1);
    }

    // ==================== hasRole Tests ====================

    @Test
    void testHasRole_SuperUserAlwaysHasRole() {
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        when(authToken.isSuperUser()).thenReturn(true);

        assertTrue(permissionService.hasRole(UserRole.ADMIN));
        assertTrue(permissionService.hasRole(UserRole.OPERATOR));
        assertTrue(permissionService.hasRole(UserRole.USER));
    }

    @Test
    void testHasRole_WithOrganizationHeader_HasSufficientRole() {
        setupRequestWithHeaders(tokenString, "TestOrg");

        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        when(authToken.isSuperUser()).thenReturn(false);
        when(authToken.findRoleInOrg("TestOrg")).thenReturn(Optional.of(UserRole.ADMIN));

        assertTrue(permissionService.hasRole(UserRole.OPERATOR));
    }

    @Test
    void testHasRole_WithOrganizationHeader_InsufficientRole() {
        setupRequestWithHeaders(tokenString, "TestOrg");

        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        when(authToken.isSuperUser()).thenReturn(false);
        when(authToken.findRoleInOrg("TestOrg")).thenReturn(Optional.of(UserRole.USER));

        assertFalse(permissionService.hasRole(UserRole.ADMIN));
    }

    @Test
    void testHasRole_WithoutOrganizationHeader_HasRoleInSomeOrg() {
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        when(authToken.isSuperUser()).thenReturn(false);
        when(authToken.getQualifiedOrgList(UserRole.OPERATOR)).thenReturn(List.of(new Organization()));

        assertTrue(permissionService.hasRole(UserRole.OPERATOR));
    }

    @Test
    void testHasRole_WithoutOrganizationHeader_NoQualifiedOrgs() {
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        when(authToken.isSuperUser()).thenReturn(false);
        when(authToken.getQualifiedOrgList(UserRole.ADMIN)).thenReturn(List.of());

        assertFalse(permissionService.hasRole(UserRole.ADMIN));
    }

    @Test
    void testHasRole_NotAuthenticated() {
        JwtAuthenticationToken token = createAuthenticatedToken("test@example.com");
        token.setAuthenticated(false);
        when(securityContext.getAuthentication()).thenReturn(token);

        assertThrows(AccessDeniedException.class, () -> permissionService.hasRole(UserRole.USER));
    }

    // ==================== hasRoleInOrg Tests ====================

    @Test
    void testHasRoleInOrg_NotAuthenticated() {
        JwtAuthenticationToken token = createAuthenticatedToken("test@example.com");
        token.setAuthenticated(false);
        when(securityContext.getAuthentication()).thenReturn(token);

        assertThrows(AccessDeniedException.class, () -> permissionService.hasRole(UserRole.USER));
        verify(authToken, never()).getQualifiedOrgList(any());
    }

    @Test
    void testHasRoleInOrg_SuperUser() {
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        doReturn(true).when(authToken).isSuperUser();

        assertTrue(permissionService.hasRoleInOrg("TestOrg", "ADMIN"));
        verify(authToken, never()).findRoleInOrg(anyString());
    }

    @Test
    void testHasRoleInOrg_HasExactRole() {
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        doReturn(Optional.of(UserRole.OPERATOR)).when(authToken).findRoleInOrg("TestOrg");

        assertTrue(permissionService.hasRoleInOrg("TestOrg", "OPERATOR"));
    }

    @Test
    void testHasRoleInOrg_HasSufficientRole() {
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        doReturn(Optional.of(UserRole.ADMIN)).when(authToken).findRoleInOrg("TestOrg");

        assertTrue(permissionService.hasRoleInOrg("TestOrg", "OPERATOR"));
        assertTrue(permissionService.hasRoleInOrg("TestOrg", "USER"));
    }

    @Test
    void testHasRoleInOrg_InsufficientRole() {
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        doReturn(Optional.of(UserRole.USER)).when(authToken).findRoleInOrg("TestOrg");

        assertFalse(permissionService.hasRoleInOrg("TestOrg", "OPERATOR"));
        assertFalse(permissionService.hasRoleInOrg("TestOrg", "ADMIN"));
    }

    @Test
    void testHasRoleInOrg_NoRoleInOrganization() {
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        doReturn(Optional.empty()).when(authToken).findRoleInOrg("TestOrg");

        assertFalse(permissionService.hasRoleInOrg("TestOrg", "USER"));
    }

    // ==================== hasRoleInOrgIds Tests ====================

    @Test
    void testHasRoleInOrgIds_SuperUser() {
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        when(authToken.isSuperUser()).thenReturn(true);

        assertTrue(permissionService.hasRoleInOrgIds(UserRole.USER, List.of(123)));
    }

    @Test
    void testHasRoleInOrgIds_NoQualifiedOrganizations() {
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        when(authToken.isSuperUser()).thenReturn(false);
        when(authToken.getQualifiedOrgList(UserRole.USER)).thenReturn(null, List.of());

        assertFalse(permissionService.hasRoleInOrgIds(UserRole.USER, List.of(123)));
        assertFalse(permissionService.hasRoleInOrgIds(UserRole.USER, List.of(123)));
    }

    @Test
    void testHasRoleInOrgIds_QualifiedOrganizationsMatchRequestedIds() {
        Organization organization = new Organization();
        organization.setId(123);
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        when(authToken.isSuperUser()).thenReturn(false);
        when(authToken.getQualifiedOrgList(UserRole.USER)).thenReturn(List.of(organization));

        assertTrue(permissionService.hasRoleInOrgIds(UserRole.USER, List.of(123)));
        assertFalse(permissionService.hasRoleInOrgIds("USER", List.of(123, 456)));
    }

    // ==================== hasRoleInOrgNames Tests ====================

    @Test
    void testHasRoleInOrgNames_SuperUser() {
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        when(authToken.isSuperUser()).thenReturn(true);

        assertTrue(permissionService.hasRoleInOrgNames(UserRole.USER, List.of("TestOrg")));
    }

    @Test
    void testHasRoleInOrgNames_NoQualifiedOrganizations() {
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        when(authToken.isSuperUser()).thenReturn(false);
        when(authToken.getQualifiedOrgList(UserRole.USER)).thenReturn(null, List.of());

        assertFalse(permissionService.hasRoleInOrgNames(UserRole.USER, List.of("TestOrg")));
        assertFalse(permissionService.hasRoleInOrgNames(UserRole.USER, List.of("TestOrg")));
    }

    @Test
    void testHasRoleInOrgNames_QualifiedOrganizationsMatchRequestedNames() {
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        when(authToken.isSuperUser()).thenReturn(false);
        when(authToken.getQualifiedOrgList(UserRole.USER)).thenReturn(List.of(testOrg));

        assertTrue(permissionService.hasRoleInOrgNames(UserRole.USER, List.of("TestOrg")));
        assertFalse(permissionService.hasRoleInOrgNames("USER", List.of("TestOrg", "OtherOrg")));
    }

    // ==================== hasIntersection Tests ====================

    @Test
    void testHasIntersection_NullIntersectionId() {
        assertTrue(permissionService.hasIntersection(null, "USER"));
        verify(intersectionRepository, never())
                .existsByIntersectionNumberAndIntersectionOrganizationsOrganizationNameIn(anyString(), anyList());
    }

    @Test
    void testHasIntersection_NegativeIntersectionId() {
        assertTrue(permissionService.hasIntersection(-1, "USER"));
        verify(intersectionRepository, never())
                .existsByIntersectionNumberAndIntersectionOrganizationsOrganizationNameIn(anyString(), anyList());
    }

    @Test
    void testHasIntersection_SuperUser() {
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        when(authToken.isSuperUser()).thenReturn(true);

        assertTrue(permissionService.hasIntersection(123, "USER"));
        verify(intersectionRepository, never())
                .existsByIntersectionNumberAndIntersectionOrganizationsOrganizationNameIn(anyString(), anyList());
    }

    @Test
    void testHasIntersection_WithOrganizationHeader_HasAccess() {
        when(authToken.isSuperUser()).thenReturn(false);

        MockHttpServletRequest request = new MockHttpServletRequest();
        request.addHeader("Organization", "TestOrg");
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));

        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        when(authToken.getQualifiedOrgList(UserRole.USER)).thenReturn(List.of(testOrg));
        when(intersectionRepository.existsByIntersectionNumberAndIntersectionOrganizationsOrganizationNameIn("123",
                List.of("TestOrg")))
                .thenReturn(true);

        assertTrue(permissionService.hasIntersection(123, "USER"));
    }

    @Test
    void testHasIntersection_WithOrganizationHeader_NoAccess() {
        when(authToken.isSuperUser()).thenReturn(false);

        MockHttpServletRequest request = new MockHttpServletRequest();
        request.addHeader("Organization", "TestOrg");
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));

        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        when(authToken.getQualifiedOrgList(UserRole.USER)).thenReturn(List.of(testOrg));
        when(intersectionRepository.existsByIntersectionNumberAndIntersectionOrganizationsOrganizationNameIn("123",
                List.of("TestOrg")))
                .thenReturn(false);

        assertFalse(permissionService.hasIntersection(123, "USER"));
        verify(intersectionRepository).existsByIntersectionNumberAndIntersectionOrganizationsOrganizationNameIn("123",
                List.of("TestOrg"));
    }

    @Test
    void testHasIntersection_WithoutOrganizationHeader_HasAccessInQualifiedOrg() {
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        when(authToken.isSuperUser()).thenReturn(false);

        when(authToken.getQualifiedOrgList(UserRole.OPERATOR)).thenReturn(List.of(testOrg));
        when(intersectionRepository.existsByIntersectionNumberAndIntersectionOrganizationsOrganizationNameIn("123",
                List.of("TestOrg")))
                .thenReturn(true);
        assertTrue(permissionService.hasIntersection(123, "OPERATOR"));
    }

    @Test
    void testHasIntersection_WithQualifiedOrganizationIdHeader() {
        testOrg.setId(123);
        setupRequestWithHeaders(tokenString, "123");
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        when(authToken.isSuperUser()).thenReturn(false);
        when(authToken.getQualifiedOrgList(UserRole.USER)).thenReturn(List.of(testOrg));
        when(intersectionRepository.existsByIntersectionNumberAndIntersectionOrganizationsOrganizationNameIn(
                "123", List.of("TestOrg"))).thenReturn(true);

        assertTrue(permissionService.hasIntersection(123, "USER"));
    }

    @Test
    void testHasIntersection_WithUnqualifiedOrganizationIdHeader() {
        testOrg.setId(123);
        setupRequestWithHeaders(tokenString, "456");
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        when(authToken.isSuperUser()).thenReturn(false);
        when(authToken.getQualifiedOrgList(UserRole.USER)).thenReturn(List.of(testOrg));

        assertFalse(permissionService.hasIntersection(123, "USER"));
        verify(intersectionRepository, never())
                .existsByIntersectionNumberAndIntersectionOrganizationsOrganizationNameIn(anyString(), anyList());
    }

    // ==================== hasRsu Tests ====================

    @Test
    void testHasRSU_SuperUser() {
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        when(authToken.isSuperUser()).thenReturn(true);

        assertTrue(permissionService.hasRsu("192.168.1.1", "USER"));
        verify(rsuRepository, never())
                .existsByIpv4AddressAndRsuOrganizationsOrganizationIn(
                        any(), anyList());
    }

    @Test
    void testHasRSU_WithOrganizationHeader_HasAccess() throws UnknownHostException {
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        when(authToken.isSuperUser()).thenReturn(false);

        MockHttpServletRequest request = new MockHttpServletRequest();
        request.addHeader("Organization", "TestOrg");
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));

        when(authToken.getQualifiedOrgList(UserRole.USER)).thenReturn(List.of(testOrg));
        when(rsuRepository
                .existsByIpv4AddressAndRsuOrganizationsOrganizationIn(
                        RsuManagementService.toIpv4Address("192.168.1.1"), List.of(testOrg)))
                .thenReturn(true);

        assertTrue(permissionService.hasRsu("192.168.1.1", "USER"));
    }

    @Test
    void testHasRSU_WithOrganizationHeader_NoAccess() throws UnknownHostException {
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        when(authToken.isSuperUser()).thenReturn(false);
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.addHeader("Organization", "TestOrg");
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));

        when(authToken.getQualifiedOrgList(UserRole.USER)).thenReturn(List.of(testOrg));
        when(rsuRepository
                .existsByIpv4AddressAndRsuOrganizationsOrganizationIn(
                        RsuManagementService.toIpv4Address("192.168.1.1"), List.of(testOrg)))
                .thenReturn(false);

        assertFalse(permissionService.hasRsu("192.168.1.1", "USER"));
        verify(rsuRepository)
                .existsByIpv4AddressAndRsuOrganizationsOrganizationIn(
                        RsuManagementService.toIpv4Address("192.168.1.1"),
                                List.of(testOrg));
    }

    @Test
    void testHasRSU_WithoutOrganizationHeader_HasAccessInQualifiedOrg() throws UnknownHostException {
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        when(authToken.isSuperUser()).thenReturn(false);

        when(authToken.getQualifiedOrgList(UserRole.OPERATOR)).thenReturn(List.of(testOrg));
        when(rsuRepository
                .existsByIpv4AddressAndRsuOrganizationsOrganizationIn(
                        RsuManagementService.toIpv4Address("192.168.1.1"), List.of(testOrg)))
                .thenReturn(true);

        assertTrue(permissionService.hasRsu("192.168.1.1", "OPERATOR"));
    }

    // ==================== isRsuOwner Tests ====================

    @Test
    void testIsRsuOwner_SuperUser() {
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        when(authToken.isSuperUser()).thenReturn(true);

        assertTrue(permissionService.isRsuOwner("192.168.1.1", "OPERATOR"));
        verify(rsuRepository, never()).existsByIpv4AddressAndCredentialOwnerOrganizationIn(any(), anyList());
    }

    @Test
    void testIsRsuOwner_WithOrganizationHeader_HasAccess() throws UnknownHostException {
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        when(authToken.isSuperUser()).thenReturn(false);

        setupRequestWithHeaders(tokenString, "TestOrg");

        when(authToken.getQualifiedOrgList(UserRole.OPERATOR)).thenReturn(List.of(testOrg));
        when(rsuRepository.existsByIpv4AddressAndCredentialOwnerOrganizationIn(
                RsuManagementService.toIpv4Address("192.168.1.1"), List.of(testOrg)))
                .thenReturn(true);

        assertTrue(permissionService.isRsuOwner("192.168.1.1", "OPERATOR"));
    }

    @Test
    void testIsRsuOwner_WithOrganizationHeader_NoAccess() throws UnknownHostException {
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        when(authToken.isSuperUser()).thenReturn(false);

        setupRequestWithHeaders(tokenString, "TestOrg");

        when(authToken.getQualifiedOrgList(UserRole.OPERATOR)).thenReturn(List.of(testOrg));
        when(rsuRepository.existsByIpv4AddressAndCredentialOwnerOrganizationIn(
                RsuManagementService.toIpv4Address("192.168.1.1"), List.of(testOrg)))
                .thenReturn(false);

        assertFalse(permissionService.isRsuOwner("192.168.1.1", "OPERATOR"));
        verify(rsuRepository).existsByIpv4AddressAndCredentialOwnerOrganizationIn(
                        RsuManagementService.toIpv4Address("192.168.1.1"),
                List.of(testOrg));
    }

    @Test
    void testIsRsuOwner_WithoutOrganizationHeader_HasAccessInQualifiedOrg() throws UnknownHostException {
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        when(authToken.isSuperUser()).thenReturn(false);

        when(authToken.getQualifiedOrgList(UserRole.OPERATOR)).thenReturn(List.of(testOrg));
        when(rsuRepository.existsByIpv4AddressAndCredentialOwnerOrganizationIn(
                RsuManagementService.toIpv4Address("192.168.1.1"), List.of(testOrg)))
                .thenReturn(true);

        assertTrue(permissionService.isRsuOwner("192.168.1.1", "OPERATOR"));
    }

    // ==================== hasRsuCredential Tests ====================

    @Test
    void testHasRsuCredential_SuperUser() {
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        when(authToken.isSuperUser()).thenReturn(true);

        assertTrue(permissionService.hasRsuCredential("cred", "ADMIN"));
        verify(rsuCredentialRepository, never()).existsByNicknameAndOwnerOrganizationIn(any(), anyList());
    }

    @Test
    void testHasRsuCredential_AdminOfOwningOrganization() {
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        when(authToken.getQualifiedOrgList(UserRole.ADMIN)).thenReturn(List.of(testOrg));
        when(rsuCredentialRepository.existsByNicknameAndOwnerOrganizationIn("cred", List.of(testOrg)))
                .thenReturn(true);

        assertTrue(permissionService.hasRsuCredential("cred", "ADMIN"));
    }

    @Test
    void testHasRsuCredential_AdminOfViewerOrganization() {
        Organization viewerOrg = new Organization();
        viewerOrg.setName("ViewerOrg");
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        when(authToken.getQualifiedOrgList(UserRole.ADMIN)).thenReturn(List.of(viewerOrg));
        // Owned by testOrg only, so a check against any other organization list does not match
        lenient().when(rsuCredentialRepository.existsByNicknameAndOwnerOrganizationIn("cred", List.of(testOrg)))
                .thenReturn(true);

        assertFalse(permissionService.hasRsuCredential("cred", "ADMIN"));
        verify(rsuCredentialRepository).existsByNicknameAndOwnerOrganizationIn("cred", List.of(viewerOrg));
    }

    @Test
    void testHasRsuCredential_NonAdminOfOwningOrganization() {
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        lenient().when(authToken.getQualifiedOrgList(UserRole.OPERATOR)).thenReturn(List.of(testOrg));
        when(authToken.getQualifiedOrgList(UserRole.ADMIN)).thenReturn(List.of());
        lenient().when(rsuCredentialRepository.existsByNicknameAndOwnerOrganizationIn("cred", List.of(testOrg)))
                .thenReturn(true);

        assertFalse(permissionService.hasRsuCredential("cred", "ADMIN"));
    }

    // ==================== hasSnmpCredential Tests ====================

    @Test
    void testHasSnmpCredential_SuperUser() {
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        when(authToken.isSuperUser()).thenReturn(true);

        assertTrue(permissionService.hasSnmpCredential("cred", "ADMIN"));
        verify(snmpCredentialRepository, never()).existsByNicknameAndOwnerOrganizationIn(any(), anyList());
    }

    @Test
    void testHasSnmpCredential_AdminOfOwningOrganization() {
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        when(authToken.getQualifiedOrgList(UserRole.ADMIN)).thenReturn(List.of(testOrg));
        when(snmpCredentialRepository.existsByNicknameAndOwnerOrganizationIn("cred", List.of(testOrg)))
                .thenReturn(true);

        assertTrue(permissionService.hasSnmpCredential("cred", "ADMIN"));
    }

    @Test
    void testHasSnmpCredential_AdminOfViewerOrganization() {
        Organization viewerOrg = new Organization();
        viewerOrg.setName("ViewerOrg");
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        when(authToken.getQualifiedOrgList(UserRole.ADMIN)).thenReturn(List.of(viewerOrg));
        // Owned by testOrg only, so a check against any other organization list does not match
        lenient().when(snmpCredentialRepository.existsByNicknameAndOwnerOrganizationIn("cred", List.of(testOrg)))
                .thenReturn(true);

        assertFalse(permissionService.hasSnmpCredential("cred", "ADMIN"));
        verify(snmpCredentialRepository).existsByNicknameAndOwnerOrganizationIn("cred", List.of(viewerOrg));
    }

    @Test
    void testHasSnmpCredential_NonAdminOfOwningOrganization() {
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        lenient().when(authToken.getQualifiedOrgList(UserRole.OPERATOR)).thenReturn(List.of(testOrg));
        when(authToken.getQualifiedOrgList(UserRole.ADMIN)).thenReturn(List.of());
        lenient().when(snmpCredentialRepository.existsByNicknameAndOwnerOrganizationIn("cred", List.of(testOrg)))
                .thenReturn(true);

        assertFalse(permissionService.hasSnmpCredential("cred", "ADMIN"));
    }

    // ==================== findUnauthorizedRsus Tests ====================

    @Test
    void testFindUnauthorizedRsus_SuperUser() {
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        when(authToken.isSuperUser()).thenReturn(true);

        assertTrue(permissionService.findUnauthorizedRsus(List.of("192.168.1.1", "192.168.1.2"), "OPERATOR")
                .isEmpty());
        verify(rsuRepository, never()).findOwnedRsuIpsInOrganizations(anyList(), anyList());
    }

    @Test
    void testFindUnauthorizedRsus_WithOrganizationHeader_AllOwned() throws UnknownHostException {
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        when(authToken.isSuperUser()).thenReturn(false);

        setupRequestWithHeaders(tokenString, "TestOrg");

        List<InetAddress> ips = List.of(RsuManagementService.toIpv4Address("192.168.1.1"),
                RsuManagementService.toIpv4Address("192.168.1.2"));
        when(authToken.getQualifiedOrgList(UserRole.OPERATOR)).thenReturn(List.of(testOrg));
        when(rsuRepository.findOwnedRsuIpsInOrganizations(List.of(testOrg), ips)).thenReturn(ips);

        assertTrue(permissionService.findUnauthorizedRsus(List.of("192.168.1.1", "192.168.1.2"), "OPERATOR")
                .isEmpty());
    }

    @Test
    void testFindUnauthorizedRsus_WithOrganizationHeader_PartialOwnership_ReturnsUnownedSubset()
            throws UnknownHostException {
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        when(authToken.isSuperUser()).thenReturn(false);

        setupRequestWithHeaders(tokenString, "TestOrg");

        List<InetAddress> requestedIps = List.of(RsuManagementService.toIpv4Address("192.168.1.1"),
                RsuManagementService.toIpv4Address("192.168.1.2"));
        when(authToken.getQualifiedOrgList(UserRole.OPERATOR)).thenReturn(List.of(testOrg));
        when(rsuRepository.findOwnedRsuIpsInOrganizations(List.of(testOrg), requestedIps))
                .thenReturn(List.of(RsuManagementService.toIpv4Address("192.168.1.1")));

        List<String> unauthorized = permissionService.findUnauthorizedRsus(
                List.of("192.168.1.1", "192.168.1.2"), "OPERATOR");

        assertEquals(List.of("192.168.1.2"), unauthorized);
    }

    @Test
    void testFindUnauthorizedRsus_WithoutOrganizationHeader_AllOwned() throws UnknownHostException {
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        when(authToken.isSuperUser()).thenReturn(false);

        List<InetAddress> ips = List.of(RsuManagementService.toIpv4Address("192.168.1.1"));
        when(authToken.getQualifiedOrgList(UserRole.OPERATOR)).thenReturn(List.of(testOrg));
        when(rsuRepository.findOwnedRsuIpsInOrganizations(List.of(testOrg), ips)).thenReturn(ips);

        assertTrue(permissionService.findUnauthorizedRsus(List.of("192.168.1.1"), "OPERATOR").isEmpty());
    }

    @Test
    void testFindUnauthorizedRsus_NoQualifiedOrgs_ReturnsAllRequestedAsUnauthorized() {
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        when(authToken.isSuperUser()).thenReturn(false);
        when(authToken.getQualifiedOrgList(UserRole.OPERATOR)).thenReturn(List.of());

        List<String> unauthorized = permissionService.findUnauthorizedRsus(
                List.of("192.168.1.1", "192.168.1.2"), "OPERATOR");

        assertEquals(List.of("192.168.1.1", "192.168.1.2"), unauthorized);
        verify(rsuRepository, never()).findOwnedRsuIpsInOrganizations(anyList(), anyList());
    }

    @Test
    void testFindUnauthorizedRsus_WithQualifiedOrganizationIdHeader() throws UnknownHostException {
        testOrg.setId(123);
        setupRequestWithHeaders(tokenString, "123");
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        when(authToken.isSuperUser()).thenReturn(false);
        when(authToken.getQualifiedOrgList(UserRole.OPERATOR)).thenReturn(List.of(testOrg));
        when(rsuRepository.findOwnedRsuIpsInOrganizations(
                List.of(testOrg), List.of(RsuManagementService.toIpv4Address("192.168.1.1"))))
                .thenReturn(List.of());

        assertEquals(List.of("192.168.1.1"),
                permissionService.findUnauthorizedRsus(List.of("192.168.1.1"), "OPERATOR"));
        verify(rsuRepository).findOwnedRsuIpsInOrganizations(
                List.of(testOrg), List.of(RsuManagementService.toIpv4Address("192.168.1.1")));
    }

    @Test
    void testFindUnauthorizedRsus_WithUnqualifiedOrganizationIdHeader() {
        testOrg.setId(123);
        setupRequestWithHeaders(tokenString, "456");
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        when(authToken.isSuperUser()).thenReturn(false);
        when(authToken.getQualifiedOrgList(UserRole.OPERATOR)).thenReturn(List.of(testOrg));

        List<String> requestedIps = List.of("192.168.1.1");
        assertEquals(requestedIps, permissionService.findUnauthorizedRsus(requestedIps, "OPERATOR"));
        verify(rsuRepository, never()).findOwnedRsuIpsInOrganizations(anyList(), anyList());
    }

    @Test
    void testFindUnauthorizedRsus_OrganizationHeaderNotQualified_ReturnsAllRequestedAsUnauthorized() {
        doReturn(authToken).when(permissionService).getCvManagerAuthToken();
        when(authToken.isSuperUser()).thenReturn(false);

        setupRequestWithHeaders(tokenString, "OtherOrg");

        when(authToken.getQualifiedOrgList(UserRole.OPERATOR)).thenReturn(List.of(testOrg));

        List<String> unauthorized = permissionService.findUnauthorizedRsus(
                List.of("192.168.1.1", "192.168.1.2"), "OPERATOR");

        assertEquals(List.of("192.168.1.1", "192.168.1.2"), unauthorized);
        verify(rsuRepository, never()).findOwnedRsuIpsInOrganizations(anyList(), anyList());
    }

    @Test
    void testFindUnauthorizedRsus_InvalidIp_ThrowsBadRequest() {
        assertThrows(IllegalArgumentException.class,
                () -> permissionService.findUnauthorizedRsus(List.of("not-a-valid-ip"), "OPERATOR"));
    }

    // ==================== isAuthValid Tests ====================

    @Test
    void testIsAuthValid_ValidJwtAuthentication() {
        JwtAuthenticationToken token = createAuthenticatedToken("test@example.com");

        assertTrue(permissionService.isAuthValid(token));
    }

    @Test
    void testIsAuthValid_NotAuthenticated() {
        JwtAuthenticationToken token = createAuthenticatedToken("test@example.com");
        token.setAuthenticated(false);

        assertFalse(permissionService.isAuthValid(token));
    }

    @Test
    void testIsAuthValid_NotJwtAuthentication() {
        Authentication nonJwtAuth = mock(Authentication.class);
        when(nonJwtAuth.isAuthenticated()).thenReturn(true);

        assertFalse(permissionService.isAuthValid(nonJwtAuth));
    }

    // ==================== Static Utility Tests ====================

    @Test
    void testGetUsername() {
        JwtAuthenticationToken token = createAuthenticatedToken("test@example.com");
        String username = PermissionService.getUsername(token);

        assertEquals("test@example.com", username);
    }

    @Test
    void testGetOrganizationFromHeader_WithHeader() {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.addHeader("Organization", "TestOrg");
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));

        String organization = PermissionService.getOrganizationFromHeader();

        assertEquals("TestOrg", organization);
    }

    @Test
    void testGetOrganizationFromHeader_WithoutHeader() {
        MockHttpServletRequest request = new MockHttpServletRequest();
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));

        String organization = PermissionService.getOrganizationFromHeader();

        assertNull(organization);
    }

    @Test
    void testGetOrganizationFromHeader_NoRequestContext() {
        RequestContextHolder.resetRequestAttributes();

        String organization = PermissionService.getOrganizationFromHeader();

        assertNull(organization);
    }
}
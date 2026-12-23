package us.dot.its.jpo.ode.api.controllers.admin;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.Collections;
import java.util.List;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.ArgumentCaptor;
import org.mockito.Mockito;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.server.ResponseStatusException;

import com.fasterxml.jackson.databind.ObjectMapper;

import jakarta.persistence.EntityNotFoundException;
import us.dot.its.jpo.ode.api.TestcontainersConfiguration;
import us.dot.its.jpo.ode.api.models.UserRole;
import us.dot.its.jpo.ode.api.models.admin.intersection.AllowedSelections;
import us.dot.its.jpo.ode.api.models.admin.intersection.IntersectionCreate;
import us.dot.its.jpo.ode.api.models.admin.intersection.IntersectionDto;
import us.dot.its.jpo.ode.api.models.admin.intersection.IntersectionListResponse;
import us.dot.its.jpo.ode.api.models.admin.intersection.IntersectionPatch;
import us.dot.its.jpo.ode.api.models.admin.intersection.RefPt;
import us.dot.its.jpo.ode.api.models.keycloak.CvManagerAuthToken;
import us.dot.its.jpo.ode.api.models.postgres.tables.Organization;
import us.dot.its.jpo.ode.api.repositories.IntersectionRepository;
import us.dot.its.jpo.ode.api.repositories.RsuRepository;
import us.dot.its.jpo.ode.api.services.AdminIntersectionService;
import us.dot.its.jpo.ode.api.services.PermissionService;

/**
 * <p>
 * Tests the full HTTP request/response cycle including:
 * <ul>
 * <li>Authorization: {@code @PreAuthorize} enforcement via the mocked
 * {@link PermissionService}</li>
 * <li>In-method org restriction enforcement (PATCH endpoint)</li>
 * <li>Bean Validation: {@code @NotNull}/{@code @NotBlank} constraints on
 * request body and params</li>
 * <li>Response shape: JSON field names, types, and values</li>
 * <li>Service delegation: verifies the correct service method is called with
 * the right arguments</li>
 * </ul>
 *
 * <p>
 * <b>Security note:</b>
 * {@link us.dot.its.jpo.ode.api.controllers.advice.GlobalExceptionHandler}
 * intercepts {@link org.springframework.security.access.AccessDeniedException}
 * (thrown by
 * {@code @PreAuthorize} when it evaluates to {@code false}) and returns HTTP
 * 403. As a result,
 * both unauthenticated requests and authenticated-but-unauthorized requests
 * consistently yield 403.
 *
 * <p>
 * <b>Validation ordering note:</b> {@code @RequestBody @Validated} constraints
 * are resolved
 * during Spring MVC argument binding — before the {@code @PreAuthorize} AOP
 * advice runs. Validation
 * failures therefore return 400 regardless of the caller's permissions.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.MOCK)
@ActiveProfiles("integration-test")
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class AdminIntersectionControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @MockitoBean
    private PermissionService permissionService;

    @MockitoBean
    private AdminIntersectionService adminIntersectionService;

    @MockitoBean
    IntersectionRepository intersectionRepository;

    @MockitoBean
    RsuRepository rsuRepository;

    /**
     * Concrete-class mock; created fresh per test to avoid cross-test stubbing
     * bleed.
     */
    private CvManagerAuthToken authToken;

    private IntersectionListResponse sampleListResponse;
    private Page<IntersectionDto> samplePage;
    private IntersectionDto sampleDto;
    private IntersectionPatch validPatch;
    private IntersectionCreate validCreate;
    private AllowedSelections sampleAllowedSelections;
    private Organization sampleOrganization;

    @BeforeEach
    void setUp() {
        authToken = Mockito.mock(CvManagerAuthToken.class);

        RefPt refPt = new RefPt(39.7392, -104.9903);

        sampleDto = new IntersectionDto(
                12109,
                refPt,
                null,
                "Main St & 1st Ave",
                "192.168.1.1",
                List.of(1),
                List.of("10.0.0.1"));

        sampleListResponse = new IntersectionListResponse(List.of(sampleDto));
        samplePage = new PageImpl<>(List.of(sampleDto), PageRequest.of(0, 25), 1);

        validPatch = new IntersectionPatch(
                12109, refPt,
                null, "Main St & 1st Ave", null,
                List.of(), List.of(), List.of(), List.of());

        validCreate = new IntersectionCreate(
                12109, refPt,
                List.of(1), List.of(),
                null, "Main St & 1st Ave", null);

        sampleAllowedSelections = new AllowedSelections(
                List.of(1, 2),
                List.of("10.0.0.1", "10.0.0.2"));

        sampleOrganization = new Organization();
        sampleOrganization.setId(1);
        sampleOrganization.setName("TestOrg");
    }

    @Nested
    @DisplayName("GET /admin/intersections — list all intersections")
    class GetAllIntersections {

        @Test
        @DisplayName("returns 401 when no permissions are granted (unauthenticated)")
        void noPermissions_returns401() throws Exception {
            // Spring Security filter runs before argument binding; unauthenticated → 401
            mockMvc.perform(get("/admin/intersections")
                    .header("Organization", 1))
                    .andExpect(status().isUnauthorized());
        }

        @Test
        @WithMockUser
        @DisplayName("returns 400 when Organization header is missing")
        void missingOrganizationHeader_returns400() throws Exception {
            // Argument binding runs before @PreAuthorize; missing required header → 400
            mockMvc.perform(get("/admin/intersections"))
                    .andExpect(status().isBadRequest());
        }

        @Test
        @WithMockUser
        @DisplayName("returns 403 when authenticated but neither isSuperUser nor hasRole('USER')")
        void authenticated_insufficientPermissions_returns403() throws Exception {
            when(permissionService.isSuperUser()).thenReturn(false);
            when(permissionService.hasRole(UserRole.USER)).thenReturn(false);

            mockMvc.perform(get("/admin/intersections")
                    .header("Organization", 1))
                    .andExpect(status().isForbidden());
        }

        @Test
        @WithMockUser
        @DisplayName("returns 200 with intersection list when isSuperUser returns true")
        void superUser_returns200WithIntersectionList() throws Exception {
            when(permissionService.isSuperUser()).thenReturn(true);
            when(permissionService.getOrganizationById(1)).thenReturn(sampleOrganization);
            when(adminIntersectionService.getAllIntersections(eq(sampleOrganization), any(Pageable.class), anyString()))
                    .thenReturn(samplePage);

            mockMvc.perform(get("/admin/intersections")
                    .header("Organization", 1))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.content").isArray())
                    .andExpect(jsonPath("$.content[0].intersection_id").value(12109))
                    .andExpect(jsonPath("$.content[0].intersection_name").value("Main St & 1st Ave"))
                    .andExpect(jsonPath("$.content[0].organizations[0]").value(1))
                    .andExpect(jsonPath("$.totalElements").value(1))
                    .andExpect(jsonPath("$.size").value(25))
                    .andExpect(jsonPath("$.number").value(0));

            ArgumentCaptor<Pageable> request = ArgumentCaptor.forClass(Pageable.class);
            verify(adminIntersectionService).getAllIntersections(eq(sampleOrganization), request.capture(), eq(""));
            assertEquals(25, request.getValue().getPageSize());
            assertEquals(0, request.getValue().getPageNumber());
        }

        @Test
        @WithMockUser
        @DisplayName("returns 200 when hasRole('USER') returns true (non-superuser path)")
        void userWithRole_returns200() throws Exception {
            when(permissionService.isSuperUser()).thenReturn(false);
            when(permissionService.hasRole(UserRole.USER)).thenReturn(true);
            when(permissionService.getOrganizationById(1)).thenReturn(sampleOrganization);
            when(adminIntersectionService.getAllIntersections(eq(sampleOrganization), any(Pageable.class), anyString()))
                    .thenReturn(samplePage);

            mockMvc.perform(get("/admin/intersections")
                    .header("Organization", 1))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.content[0].intersection_id").value(12109));
        }

        @Test
        @WithMockUser
        @DisplayName("passes the Organization header value to the service")
        void organizationHeader_isForwardedToService() throws Exception {
            when(permissionService.isSuperUser()).thenReturn(true);
            when(permissionService.getOrganizationById(1)).thenReturn(sampleOrganization);
            when(adminIntersectionService.getAllIntersections(eq(sampleOrganization), any(Pageable.class), anyString()))
                    .thenReturn(samplePage);

            mockMvc.perform(get("/admin/intersections")
                    .header("Organization", 1))
                    .andExpect(status().isOk());

            verify(adminIntersectionService).getAllIntersections(eq(sampleOrganization), any(Pageable.class), eq(""));
        }

        @ParameterizedTest
        @CsvSource({ "intersection_name,intersectionName", "origin_ip,originIp" })
        @WithMockUser
        void sortsTiesByPrimaryKey(String field, String property) throws Exception {
            when(permissionService.isSuperUser()).thenReturn(true);
            when(permissionService.getOrganizationById(1)).thenReturn(sampleOrganization);
            when(adminIntersectionService.getAllIntersections(eq(sampleOrganization), any(Pageable.class), anyString()))
                    .thenReturn(samplePage);

            mockMvc.perform(get("/admin/intersections").header("Organization", 1)
                    .param("sort", field + ",desc")).andExpect(status().isOk());

            ArgumentCaptor<Pageable> request = ArgumentCaptor.forClass(Pageable.class);
            verify(adminIntersectionService).getAllIntersections(eq(sampleOrganization), request.capture(), eq(""));
            assertEquals(Sort.by(Sort.Order.desc(property), Sort.Order.asc("id")), request.getValue().getSort());
        }

        @Test
        @WithMockUser
        @DisplayName("sorts intersection IDs numerically before paging")
        void intersectionIdSort_usesNumericConversion() throws Exception {
            when(permissionService.isSuperUser()).thenReturn(true);
            when(permissionService.getOrganizationById(1)).thenReturn(sampleOrganization);
            when(adminIntersectionService.getAllIntersections(eq(sampleOrganization), any(Pageable.class), anyString()))
                    .thenReturn(samplePage);

            mockMvc.perform(get("/admin/intersections")
                    .header("Organization", 1)
                    .param("page", "1")
                    .param("size", "2")
                    .param("sort", "intersection_id,asc"))
                    .andExpect(status().isOk());

            ArgumentCaptor<Pageable> pageableCaptor = ArgumentCaptor.forClass(Pageable.class);
            verify(adminIntersectionService)
                    .getAllIntersections(eq(sampleOrganization), pageableCaptor.capture(), eq(""));
            Pageable pageable = pageableCaptor.getValue();
            assertEquals(1, pageable.getPageNumber());
            assertEquals(2, pageable.getPageSize());
            assertEquals("CAST(i.intersectionNumber AS integer)", pageable.getSort().iterator().next().getProperty());
            assertEquals("id", pageable.getSort().toList().get(1).getProperty());
        }

        @Test
        @WithMockUser
        @DisplayName("returns 200 with empty list when no intersections are found for the organization")
        void noAccessibleIntersections_returns200WithEmptyList() throws Exception {
            when(permissionService.isSuperUser()).thenReturn(true);
            when(adminIntersectionService.getAllIntersections(any(), any(Pageable.class), anyString()))
                    .thenReturn(new PageImpl<>(List.of(), PageRequest.of(0, 25), 0));

            mockMvc.perform(get("/admin/intersections")
                    .header("Organization", 1))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.content").isArray())
                    .andExpect(jsonPath("$.content").isEmpty())
                    .andExpect(jsonPath("$.totalElements").value(0));
        }
    }

    @Nested
    @DisplayName("GET /admin/intersections/{intersectionId} — single intersection")
    class GetSingleIntersection {

        @Test
        @DisplayName("returns 401 when no permissions are granted")
        void noPermissions_returns401() throws Exception {
            mockMvc.perform(get("/admin/intersections/12109"))
                    .andExpect(status().isUnauthorized());
        }

        @Test
        @WithMockUser
        @DisplayName("returns 403 when authenticated but neither isSuperUser nor hasRole('USER')")
        void authenticated_insufficientPermissions_returns403() throws Exception {
            when(permissionService.isSuperUser()).thenReturn(false);
            when(permissionService.hasRole(UserRole.USER)).thenReturn(false);

            mockMvc.perform(get("/admin/intersections/12109"))
                    .andExpect(status().isForbidden());
        }

        @Test
        @WithMockUser
        @DisplayName("returns 200 with intersection_data and allowed_selections for super user")
        void superUser_returns200WithFullResponseShape() throws Exception {
            when(permissionService.isSuperUser()).thenReturn(true);
            when(permissionService.getCvManagerAuthToken()).thenReturn(authToken);
            when(authToken.getQualifiedOrgList(UserRole.USER)).thenReturn(Collections.emptyList());
            when(authToken.getQualifiedOrgList(UserRole.OPERATOR)).thenReturn(Collections.emptyList());
            when(adminIntersectionService.getIntersection(eq(12109))).thenReturn(sampleDto);

            mockMvc.perform(get("/admin/intersections/12109"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.intersection_id").value(12109));

        }

        @Test
        @WithMockUser
        @DisplayName("returns 404 when intersection is not found")
        void intersectionNotFound_returns404() throws Exception {
            when(permissionService.isSuperUser()).thenReturn(true);
            when(permissionService.getCvManagerAuthToken()).thenReturn(authToken);
            when(authToken.getQualifiedOrgList(UserRole.USER)).thenReturn(Collections.emptyList());
            when(authToken.getQualifiedOrgList(UserRole.OPERATOR)).thenReturn(Collections.emptyList());
            doThrow(new EntityNotFoundException("Intersection with id 99999 not found"))
                    .when(adminIntersectionService).getIntersection(99999);

            mockMvc.perform(get("/admin/intersections/99999"))
                    .andExpect(status().isNotFound());
        }

        @Test
        @WithMockUser
        @DisplayName("non-superuser with USER role and intersection access returns 200")
        void organizationHeader_passedToServiceWithCorrectOrgLists() throws Exception {
            when(permissionService.isSuperUser()).thenReturn(false);
            when(permissionService.hasRole(UserRole.USER)).thenReturn(true);
            when(permissionService.hasIntersection(eq(12109), eq("USER"))).thenReturn(true);
            when(adminIntersectionService.getIntersection(12109)).thenReturn(sampleDto);

            mockMvc.perform(get("/admin/intersections/12109")
                    .header("Organization", 1))
                    .andExpect(status().isOk());

            verify(adminIntersectionService).getIntersection(eq(12109));
        }
    }

    @Nested
    @DisplayName("PATCH /admin/intersections — update intersection")
    class PatchIntersection {

        @Test
        @DisplayName("returns 401 when no permissions are granted")
        void noPermissions_returns401() throws Exception {
            mockMvc.perform(patch("/admin/intersections/12109")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(validPatch)))
                    .andExpect(status().isUnauthorized());
        }

        @Test
        @WithMockUser
        @DisplayName("returns 403 when authenticated but hasRole('OPERATOR') returns false")
        void noOperatorRole_returns403() throws Exception {
            when(permissionService.isSuperUser()).thenReturn(false);
            when(permissionService.hasRole(UserRole.OPERATOR)).thenReturn(false);

            mockMvc.perform(patch("/admin/intersections/12109")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(validPatch)))
                    .andExpect(status().isForbidden());
        }

        @Test
        @WithMockUser
        @DisplayName("returns 403 when operator role is granted but hasIntersection returns false")
        void operatorWithoutIntersectionAccess_returns403() throws Exception {
            when(permissionService.isSuperUser()).thenReturn(false);
            when(permissionService.hasRole(UserRole.OPERATOR)).thenReturn(true);
            when(permissionService.hasIntersection(eq(12109), eq("OPERATOR"))).thenReturn(false);

            mockMvc.perform(patch("/admin/intersections/12109")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(validPatch)))
                    .andExpect(status().isForbidden());
        }

        @Test
        @WithMockUser
        @DisplayName("returns 403 when organizations_to_add contains an org outside the user's qualified orgs")
        void unqualifiedOrgInOrganizationsToAdd_returns403() throws Exception {
            IntersectionPatch patchWithUnqualifiedOrg = new IntersectionPatch(
                    12109, new RefPt(39.7392, -104.9903),
                            null, null, null,
                    List.of(3), List.of(), List.of(), List.of());

            when(permissionService.isSuperUser()).thenReturn(false);
            when(permissionService.hasRole(UserRole.OPERATOR)).thenReturn(true);
            when(permissionService.hasIntersection(eq(12109), eq("OPERATOR"))).thenReturn(true);
            when(permissionService.hasRoleInOrgIds(eq("OPERATOR"), eq(List.of(3)))).thenReturn(false);
            when(permissionService.hasRoleInOrgIds(eq("OPERATOR"), eq(List.of()))).thenReturn(false);
            when(permissionService.hasRsus(eq(List.of()), eq("OPERATOR"))).thenReturn(true);
            when(permissionService.getCvManagerAuthToken()).thenReturn(authToken);
            when(authToken.getQualifiedOrgList(UserRole.OPERATOR)).thenReturn(List.of(sampleOrganization));

            mockMvc.perform(patch("/admin/intersections/12109")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(patchWithUnqualifiedOrg)))
                    .andExpect(status().isForbidden());

            verify(adminIntersectionService, never()).patchIntersection(eq(12109), any(), anyList());
        }

        @Test
        @WithMockUser
        @DisplayName("returns 403 when organizations_to_remove contains an org outside the user's qualified orgs")
        void unqualifiedOrgInOrganizationsToRemove_returns403() throws Exception {
            IntersectionPatch patchWithUnqualifiedOrgRemove = new IntersectionPatch(
                    12109, new RefPt(39.7392, -104.9903),
                            null, null, null,
                    List.of(), List.of(3), List.of(), List.of());

            when(permissionService.isSuperUser()).thenReturn(false);
            when(permissionService.hasRole(UserRole.OPERATOR)).thenReturn(true);
            when(permissionService.hasIntersection(eq(12109), eq("OPERATOR"))).thenReturn(true);
            when(permissionService.hasRoleInOrgIds(eq("OPERATOR"), eq(List.of(3)))).thenReturn(false);
            when(permissionService.hasRoleInOrgIds(eq("OPERATOR"), eq(List.of()))).thenReturn(true);
            when(permissionService.hasRsus(eq(List.of()), eq("OPERATOR"))).thenReturn(true);
            when(permissionService.getCvManagerAuthToken()).thenReturn(authToken);
            when(authToken.getQualifiedOrgList(UserRole.OPERATOR)).thenReturn(List.of(sampleOrganization));

            mockMvc.perform(patch("/admin/intersections/12109")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(patchWithUnqualifiedOrgRemove)))
                    .andExpect(status().isForbidden());

            verify(adminIntersectionService, never()).patchIntersection(eq(12109), any(), anyList());
        }

        @Test
        @WithMockUser
        @DisplayName("returns 403 when rsus_to_add contains an RSU outside the user's qualified RSUs")
        void unqualifiedRsuInRsusToAdd_returns403() throws Exception {
            IntersectionPatch patchWithUnqualifiedRsu = new IntersectionPatch(
                    12109, new RefPt(39.7392, -104.9903),
                            null, null, null,
                    List.of(), List.of(), List.of("192.168.1.99"), List.of());

            when(permissionService.isSuperUser()).thenReturn(false);
            when(permissionService.hasRole(UserRole.OPERATOR)).thenReturn(true);
            when(permissionService.hasIntersection(eq(12109), eq("OPERATOR"))).thenReturn(true);
            when(permissionService.hasRoleInOrgIds(eq("OPERATOR"), eq(List.of()))).thenReturn(true);
            when(permissionService.hasRsus(eq(List.of("192.168.1.99")), eq("OPERATOR"))).thenReturn(false);
            when(permissionService.hasRsus(eq(List.of()), eq("OPERATOR"))).thenReturn(true);
            when(permissionService.getCvManagerAuthToken()).thenReturn(authToken);
            when(authToken.getQualifiedOrgList(UserRole.OPERATOR)).thenReturn(List.of(sampleOrganization));
            when(permissionService.hasRsus(eq(List.of("192.168.1.99")), eq("OPERATOR"))).thenReturn(false);

            mockMvc.perform(patch("/admin/intersections/12109")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(patchWithUnqualifiedRsu)))
                    .andExpect(status().isForbidden());

            verify(adminIntersectionService, never()).patchIntersection(eq(12109), any(), anyList());
        }

        @Test
        @WithMockUser
        @DisplayName("returns 403 when rsus_to_remove contains an RSU outside the user's qualified RSUs")
        void unqualifiedRsuInRsusToRemove_returns403() throws Exception {
            IntersectionPatch patchWithUnqualifiedRsuRemove = new IntersectionPatch(
                    12109, new RefPt(39.7392, -104.9903),
                            null, null, null,
                    List.of(), List.of(), List.of(), List.of("192.168.1.99"));

            when(permissionService.isSuperUser()).thenReturn(false);
            when(permissionService.hasRole(UserRole.OPERATOR)).thenReturn(true);
            when(permissionService.hasIntersection(eq(12109), eq("OPERATOR"))).thenReturn(true);
            when(permissionService.hasRoleInOrgIds(eq("OPERATOR"), eq(List.of()))).thenReturn(true);
            when(permissionService.hasRoleInOrgIds(eq("OPERATOR"), eq(List.of()))).thenReturn(true);
            when(permissionService.hasRsus(eq(List.of()), eq("OPERATOR"))).thenReturn(true);
            when(permissionService.hasRsus(eq(List.of("192.168.1.99")), eq("OPERATOR"))).thenReturn(false);

            mockMvc.perform(patch("/admin/intersections/12109")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(patchWithUnqualifiedRsuRemove)))
                    .andExpect(status().isForbidden());

            verify(adminIntersectionService, never()).patchIntersection(eq(12109), any(), anyList());
        }

        @Test
        @WithMockUser
        @DisplayName("super user bypasses org restriction check entirely")
        void superUser_bypassesOrgRestriction_returns200() throws Exception {
            IntersectionPatch patchWithAnyOrg = new IntersectionPatch(
                    12109, new RefPt(39.7392, -104.9903),
                            null, null, null,
                    List.of(1), List.of(), List.of(), List.of());

            when(permissionService.isSuperUser()).thenReturn(true);
            when(permissionService.getCvManagerAuthToken()).thenReturn(authToken);
            when(authToken.getQualifiedOrgList(UserRole.ADMIN)).thenReturn(List.of(sampleOrganization));

            mockMvc.perform(patch("/admin/intersections/12109")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(patchWithAnyOrg)))
                    .andExpect(status().isOk());
        }

        @Test
        @WithMockUser
        @DisplayName("uses the path ID when orig_intersection_id is absent from the request body")
        void pathIdSuppliesOriginalIntersectionId() throws Exception {
            allowPatchAsSuperUser();
            String bodyMissingOrigId = """
                    {
                      "intersection_id": 12109,
                      "ref_pt": {"latitude": 39.7392, "longitude": -104.9903},
                      "organizations_to_add": [],
                      "organizations_to_remove": [],
                      "rsus_to_add": [],
                      "rsus_to_remove": []
                    }
                    """;

            mockMvc.perform(patch("/admin/intersections/12109")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(bodyMissingOrigId))
                    .andExpect(status().isOk());

            verify(adminIntersectionService).patchIntersection(eq(12109), any(), anyList());
        }

        @Test
        @WithMockUser
        @DisplayName("allows ref_pt to be omitted from a partial update")
        void missingRefPt_isAllowedForPartialUpdate() throws Exception {
            allowPatchAsSuperUser();
            String bodyMissingRefPt = """
                    {
                      "orig_intersection_id": 12109,
                      "intersection_id": 12109,
                      "organizations_to_add": [],
                      "organizations_to_remove": [],
                      "rsus_to_add": [],
                      "rsus_to_remove": []
                    }
                    """;

            mockMvc.perform(patch("/admin/intersections/12109")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(bodyMissingRefPt))
                    .andExpect(status().isOk());

            verify(adminIntersectionService).patchIntersection(eq(12109), any(), anyList());
        }

        @Test
        @WithMockUser
        @DisplayName("allows organizations_to_add to be null when omitted from a partial update")
        void nullOrganizationsToAdd_isAllowedForPartialUpdate() throws Exception {
            allowPatchAsSuperUser();
            String bodyWithNullOrgs = """
                    {
                      "orig_intersection_id": 12109,
                      "intersection_id": 12109,
                      "ref_pt": {"latitude": 39.7392, "longitude": -104.9903},
                      "organizations_to_add": null,
                      "organizations_to_remove": [],
                      "rsus_to_add": [],
                      "rsus_to_remove": []
                    }
                    """;

            mockMvc.perform(patch("/admin/intersections/12109")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(bodyWithNullOrgs))
                    .andExpect(status().isOk());

            verify(adminIntersectionService).patchIntersection(eq(12109), any(), anyList());
        }

        private void allowPatchAsSuperUser() {
            when(permissionService.isSuperUser()).thenReturn(true);
            when(permissionService.getCvManagerAuthToken()).thenReturn(authToken);
            when(authToken.getQualifiedOrgList(UserRole.ADMIN)).thenReturn(List.of(sampleOrganization));
        }

        @Test
        @WithMockUser
        @DisplayName("qualified operator with intersection access returns 200 with success message")
        void qualifiedOperator_returns200WithSuccessMessage() throws Exception {
            when(permissionService.isSuperUser()).thenReturn(false);
            when(permissionService.hasRoleInOrgIds("ADMIN", List.of())).thenReturn(true);
            when(permissionService.hasRole(UserRole.OPERATOR)).thenReturn(true);
            when(permissionService.hasIntersection(eq(12109), eq("OPERATOR"))).thenReturn(true);
            when(permissionService.getCvManagerAuthToken()).thenReturn(authToken);
            when(authToken.getQualifiedOrgList(UserRole.OPERATOR)).thenReturn(List.of(sampleOrganization));
            when(permissionService.hasRsus(anyList(), eq("OPERATOR"))).thenReturn(true);

            mockMvc.perform(patch("/admin/intersections/12109")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(validPatch)))
                    .andExpect(status().isOk());

            verify(adminIntersectionService).patchIntersection(eq(12109), any(), anyList());
        }

        @Test
        @WithMockUser
        @DisplayName("returns 404 when service throws ResponseStatusException with NOT_FOUND")
        void serviceThrowsNotFound_returns404() throws Exception {
            when(permissionService.getCvManagerAuthToken()).thenReturn(authToken);
            when(authToken.getQualifiedOrgList(UserRole.OPERATOR)).thenReturn(List.of(sampleOrganization));
            when(permissionService.isSuperUser()).thenReturn(true);
            doThrow(new ResponseStatusException(
                    HttpStatus.NOT_FOUND, "Intersection not found: 12109")).when(adminIntersectionService)
                    .patchIntersection(eq(12109), any(), anyList());

            mockMvc.perform(patch("/admin/intersections/12109")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(validPatch)))
                    .andExpect(status().isNotFound());
        }
    }

    @Nested
    @DisplayName("DELETE /admin/intersections — delete intersection")
    class DeleteIntersection {

        @Test
        @DisplayName("returns 401 when no permissions are granted")
        void noPermissions_returns401() throws Exception {
            mockMvc.perform(delete("/admin/intersections/12109"))
                    .andExpect(status().isUnauthorized());
        }

        @Test
        @WithMockUser
        @DisplayName("returns 403 when authenticated but hasRole('OPERATOR') returns false")
        void noOperatorRole_returns403() throws Exception {
            when(permissionService.isSuperUser()).thenReturn(false);
            when(permissionService.hasRole(UserRole.OPERATOR)).thenReturn(false);

            mockMvc.perform(delete("/admin/intersections/12109"))
                    .andExpect(status().isForbidden());
        }

        @Test
        @WithMockUser
        @DisplayName("returns 403 when operator role is granted but hasIntersection returns false")
        void operatorWithoutIntersectionAccess_returns403() throws Exception {
            when(permissionService.isSuperUser()).thenReturn(false);
            when(permissionService.hasRole(UserRole.OPERATOR)).thenReturn(true);
            when(permissionService.hasIntersection(eq(12109), eq("OPERATOR"))).thenReturn(false);

            mockMvc.perform(delete("/admin/intersections/12109"))
                    .andExpect(status().isForbidden());
        }

        @Test
        @WithMockUser
        @DisplayName("super user returns 200 with success message")
        void superUser_returns200WithSuccessMessage() throws Exception {
            when(permissionService.isSuperUser()).thenReturn(true);

            mockMvc.perform(delete("/admin/intersections/12109"))
                    .andExpect(status().isOk());
        }

        @Test
        @WithMockUser
        @DisplayName("qualified operator with intersection access returns 200 with success message")
        void qualifiedOperator_returns200() throws Exception {
            when(permissionService.isSuperUser()).thenReturn(false);
            when(permissionService.hasRole(UserRole.OPERATOR)).thenReturn(true);
            when(permissionService.hasIntersection(eq(12109), eq("OPERATOR"))).thenReturn(true);

            mockMvc.perform(delete("/admin/intersections/12109"))
                    .andExpect(status().isOk());
        }

        @Test
        @WithMockUser
        @DisplayName("returns 404 when service throws ResponseStatusException with NOT_FOUND")
        void serviceThrowsNotFound_returns404() throws Exception {
            when(permissionService.isSuperUser()).thenReturn(true);
            doThrow(new ResponseStatusException(
                    HttpStatus.NOT_FOUND, "Intersection not found: 99999")).when(adminIntersectionService)
                    .deleteIntersection(any());

            mockMvc.perform(delete("/admin/intersections/99999"))
                    .andExpect(status().isNotFound());
        }
    }

    @Nested
    @DisplayName("GET /admin/intersections/allowed-selections — get allowed selections for creating an intersection")
    class GetAllowedSelections {

        @Test
        @DisplayName("returns 401 when no permissions are granted")
        void noPermissions_returns401() throws Exception {
            mockMvc.perform(get("/admin/intersections/allowed-selections"))
                    .andExpect(status().isUnauthorized());
        }

        @Test
        @WithMockUser
        @DisplayName("returns 403 when authenticated but neither isSuperUser nor hasRole('USER')")
        void authenticated_insufficientPermissions_returns403() throws Exception {
            when(permissionService.isSuperUser()).thenReturn(false);
            when(permissionService.hasRole(UserRole.USER)).thenReturn(false);

            mockMvc.perform(get("/admin/intersections/allowed-selections"))
                    .andExpect(status().isForbidden());
        }

        @Test
        @WithMockUser
        @DisplayName("super user returns 200 with organizations and rsus")
        void superUser_returns200WithAllowedSelections() throws Exception {
            when(permissionService.isSuperUser()).thenReturn(true);
            when(permissionService.getCvManagerAuthToken()).thenReturn(authToken);
            List<Organization> qualifiedOrgs = List.of(sampleOrganization);
            when(authToken.getQualifiedOrgList(UserRole.ADMIN)).thenReturn(qualifiedOrgs);
            when(adminIntersectionService.getAllowedSelections(qualifiedOrgs)).thenReturn(sampleAllowedSelections);

            mockMvc.perform(get("/admin/intersections/allowed-selections"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.organizations").isArray())
                    .andExpect(jsonPath("$.organizations[0]").value(1))
                    .andExpect(jsonPath("$.rsus").isArray())
                    .andExpect(jsonPath("$.rsus[0]").value("10.0.0.1"));
        }

        @Test
        @WithMockUser
        @DisplayName("non-superuser with USER role returns 200")
        void userWithRole_returns200() throws Exception {
            when(permissionService.isSuperUser()).thenReturn(false);
            when(permissionService.hasRole(UserRole.USER)).thenReturn(true);
            when(permissionService.getCvManagerAuthToken()).thenReturn(authToken);
            List<Organization> qualifiedOrgs = List.of(sampleOrganization);
            when(authToken.getQualifiedOrgList(UserRole.ADMIN)).thenReturn(qualifiedOrgs);
            when(adminIntersectionService.getAllowedSelections(qualifiedOrgs)).thenReturn(sampleAllowedSelections);

            mockMvc.perform(get("/admin/intersections/allowed-selections"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.organizations").isArray());

            verify(adminIntersectionService).getAllowedSelections(qualifiedOrgs);
        }
    }

    @Nested
    @DisplayName("GET /admin/intersections/available — intersections not in organization")
    class GetIntersectionsNotInOrganization {

        @Test
        @DisplayName("returns 401 when no permissions are granted (unauthenticated)")
        void noPermissions_returns401() throws Exception {
            mockMvc.perform(get("/admin/intersections/available")
                    .header("Organization", 1))
                    .andExpect(status().isUnauthorized());
        }

        @Test
        @WithMockUser
        @DisplayName("returns 400 when Organization header is missing")
        void missingOrganizationHeader_returns400() throws Exception {
            mockMvc.perform(get("/admin/intersections/available"))
                    .andExpect(status().isBadRequest());
        }

        @Test
        @WithMockUser
        @DisplayName("returns 403 when authenticated but neither isSuperUser nor hasRole('ADMIN')")
        void authenticated_insufficientPermissions_returns403() throws Exception {
            when(permissionService.isSuperUser()).thenReturn(false);
            when(permissionService.hasRole(UserRole.ADMIN)).thenReturn(false);

            mockMvc.perform(get("/admin/intersections/available")
                    .header("Organization", 1))
                    .andExpect(status().isForbidden());
        }

        @Test
        @WithMockUser
        @DisplayName("super user returns 200 with intersection list")
        void superUser_returns200WithIntersectionList() throws Exception {
            when(permissionService.isSuperUser()).thenReturn(true);
            when(permissionService.getOrganizationById(1)).thenReturn(sampleOrganization);
            when(adminIntersectionService.getIntersectionsNotInOrganization(eq(sampleOrganization)))
                    .thenReturn(sampleListResponse);

            mockMvc.perform(get("/admin/intersections/available")
                    .header("Organization", 1))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.intersection_data").isArray())
                    .andExpect(jsonPath("$.intersection_data[0].intersection_id").value(12109))
                    .andExpect(jsonPath("$.intersection_data[0].intersection_name").value("Main St & 1st Ave"))
                    .andExpect(jsonPath("$.intersection_data[0].rsus[0]").value("10.0.0.1"));
        }

        @Test
        @WithMockUser
        @DisplayName("non-superuser with ADMIN role returns 200")
        void adminRole_returns200() throws Exception {
            when(permissionService.isSuperUser()).thenReturn(false);
            when(permissionService.hasRole(UserRole.ADMIN)).thenReturn(true);
            when(permissionService.getOrganizationById(1)).thenReturn(sampleOrganization);
            when(adminIntersectionService.getIntersectionsNotInOrganization(eq(sampleOrganization)))
                    .thenReturn(sampleListResponse);

            mockMvc.perform(get("/admin/intersections/available")
                    .header("Organization", 1))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.intersection_data[0].intersection_id").value(12109));

            verify(adminIntersectionService).getIntersectionsNotInOrganization(eq(sampleOrganization));
        }

        @Test
        @WithMockUser
        @DisplayName("returns 200 with empty list when no intersections are outside the organization")
        void emptyResult_returns200WithEmptyList() throws Exception {
            when(permissionService.isSuperUser()).thenReturn(true);
            when(adminIntersectionService.getIntersectionsNotInOrganization(any()))
                    .thenReturn(new IntersectionListResponse(List.of()));

            mockMvc.perform(get("/admin/intersections/available")
                    .header("Organization", 1))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.intersection_data").isArray())
                    .andExpect(jsonPath("$.intersection_data").isEmpty());
        }

        @Test
        @WithMockUser
        @DisplayName("passes the Organization header value to the service")
        void organizationHeader_isForwardedToService() throws Exception {
            when(permissionService.isSuperUser()).thenReturn(true);
            when(permissionService.getOrganizationById(1)).thenReturn(sampleOrganization);
            when(adminIntersectionService.getIntersectionsNotInOrganization(eq(sampleOrganization)))
                    .thenReturn(sampleListResponse);

            mockMvc.perform(get("/admin/intersections/available")
                    .header("Organization", 1))
                    .andExpect(status().isOk());

            verify(adminIntersectionService).getIntersectionsNotInOrganization(eq(sampleOrganization));
        }

        @Test
        @WithMockUser
        @DisplayName("propagates service exception (500)")
        void serviceThrows_returns500() throws Exception {
            when(permissionService.isSuperUser()).thenReturn(true);
            when(permissionService.getOrganizationById(1)).thenReturn(sampleOrganization);
            when(adminIntersectionService.getIntersectionsNotInOrganization(eq(sampleOrganization)))
                    .thenThrow(new RuntimeException("Database connection failed"));

            mockMvc.perform(get("/admin/intersections/available")
                    .header("Organization", 1))
                    .andExpect(status().isInternalServerError());
        }
    }

    @Nested
    @DisplayName("POST /admin/intersections — create intersection")
    class PostIntersection {

        @Test
        @DisplayName("returns 401 when no permissions are granted")
        void noPermissions_returns401() throws Exception {
            mockMvc.perform(post("/admin/intersections")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(validCreate)))
                    .andExpect(status().isUnauthorized());
        }

        @Test
        @WithMockUser
        @DisplayName("returns 403 when authenticated but hasRole('OPERATOR') returns false")
        void noOperatorRole_returns403() throws Exception {
            when(permissionService.isSuperUser()).thenReturn(false);
            when(permissionService.hasRole(UserRole.OPERATOR)).thenReturn(false);
            when(permissionService.hasRsus(List.of(), "OPERATOR")).thenReturn(false);

            mockMvc.perform(post("/admin/intersections")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(validCreate)))
                    .andExpect(status().isForbidden());
        }

        @Test
        @WithMockUser
        @DisplayName("super user bypasses org/RSU enforcement and returns 200")
        void superUser_bypassesEnforcement_returns200() throws Exception {
            IntersectionCreate createWithAnyOrg = new IntersectionCreate(
                    12109, new RefPt(39.7392, -104.9903),
                    List.of(sampleOrganization.getId()), List.of("192.168.1.1"),
                    null, null, null);

            when(permissionService.getCvManagerAuthToken()).thenReturn(authToken);
            when(authToken.getQualifiedOrgList(UserRole.OPERATOR)).thenReturn(List.of(sampleOrganization));
            when(permissionService.isSuperUser()).thenReturn(true);

            mockMvc.perform(post("/admin/intersections")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(createWithAnyOrg)))
                    .andExpect(status().isOk());

            verify(adminIntersectionService).createIntersection(any(), anyList());
        }

        @Test
        @WithMockUser
        @DisplayName("returns 403 when non-superuser requests org outside qualified list")
        void unqualifiedOrg_returns403() throws Exception {
            IntersectionCreate createWithUnqualifiedOrg = new IntersectionCreate(
                    12109, new RefPt(39.7392, -104.9903),
                    List.of(3), List.of(),
                    null, null, null);

            when(permissionService.isSuperUser()).thenReturn(false);
            when(permissionService.hasRole(UserRole.OPERATOR)).thenReturn(true);
            when(permissionService.getCvManagerAuthToken()).thenReturn(authToken);
            when(authToken.getQualifiedOrgList(UserRole.OPERATOR)).thenReturn(List.of(sampleOrganization));

            mockMvc.perform(post("/admin/intersections")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(createWithUnqualifiedOrg)))
                    .andExpect(status().isForbidden());

            verify(adminIntersectionService, never()).createIntersection(any(), anyList());
        }

        @Test
        @WithMockUser
        @DisplayName("returns 403 when non-superuser requests RSU outside qualified set")
        void unqualifiedRsu_returns403() throws Exception {
            IntersectionCreate createWithUnqualifiedRsu = new IntersectionCreate(
                    12109, new RefPt(39.7392, -104.9903),
                    List.of(1), List.of("192.168.1.99"),
                    null, null, null);

            when(permissionService.isSuperUser()).thenReturn(false);
            when(permissionService.hasRole(UserRole.OPERATOR)).thenReturn(true);
            when(permissionService.getCvManagerAuthToken()).thenReturn(authToken);
            when(authToken.getQualifiedOrgList(UserRole.OPERATOR)).thenReturn(List.of(sampleOrganization));
            when(permissionService.hasRsus(eq(List.of("192.168.1.99")), eq("OPERATOR"))).thenReturn(false);

            mockMvc.perform(post("/admin/intersections")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(createWithUnqualifiedRsu)))
                    .andExpect(status().isForbidden());

            verify(adminIntersectionService, never()).createIntersection(any(), anyList());
        }

        @Test
        @WithMockUser
        @DisplayName("qualified operator with valid orgs and RSUs returns 200")
        void qualifiedOperator_returns200() throws Exception {
            when(permissionService.isSuperUser()).thenReturn(false);
            when(permissionService.hasRole(UserRole.OPERATOR)).thenReturn(true);
            when(permissionService.getCvManagerAuthToken()).thenReturn(authToken);
            when(permissionService.hasRoleInOrgIds("ADMIN", List.of(sampleOrganization.getId())))
                    .thenReturn(true);
            when(permissionService.hasRsus(anyList(), eq("OPERATOR"))).thenReturn(true);
            when(authToken.getQualifiedOrgList(UserRole.OPERATOR)).thenReturn(List.of(sampleOrganization));

            mockMvc.perform(post("/admin/intersections")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(validCreate)))
                    .andExpect(status().isOk());

            verify(adminIntersectionService).createIntersection(any(), anyList());
        }

        @Test
        @WithMockUser
        @DisplayName("returns 400 when intersection_id is missing")
        void missingIntersectionId_returns400() throws Exception {
            String body = """
                    {
                      "ref_pt": {"latitude": 39.7392, "longitude": -104.9903},
                      "organizations": [1],
                      "rsus": []
                    }
                    """;

            mockMvc.perform(post("/admin/intersections")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(body))
                    .andExpect(status().isBadRequest());
        }

        @Test
        @WithMockUser
        @DisplayName("returns 400 when ref_pt is missing")
        void missingRefPt_returns400() throws Exception {
            String body = """
                    {
                      "intersection_id": 12109,
                      "organizations": [1],
                      "rsus": []
                    }
                    """;

            mockMvc.perform(post("/admin/intersections")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(body))
                    .andExpect(status().isBadRequest());
        }

        @Test
        @WithMockUser
        @DisplayName("returns 400 when ref_pt.latitude is missing")
        void missingRefPtLatitude_returns400() throws Exception {
            String body = """
                    {
                      "intersection_id": 12109,
                      "ref_pt": {"longitude": -104.9903},
                      "organizations": [1],
                      "rsus": []
                    }
                    """;

            mockMvc.perform(post("/admin/intersections")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(body))
                    .andExpect(status().isBadRequest());
        }

        @Test
        @WithMockUser
        @DisplayName("returns 400 when organizations list is empty")
        void emptyOrganizations_returns400() throws Exception {
            String body = """
                    {
                      "intersection_id": 12109,
                      "ref_pt": {"latitude": 39.7392, "longitude": -104.9903},
                      "organizations": [],
                      "rsus": []
                    }
                    """;

            mockMvc.perform(post("/admin/intersections")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(body))
                    .andExpect(status().isBadRequest());
        }

        @Test
        @WithMockUser
        @DisplayName("returns 400 when rsus contains invalid IPv4")
        void invalidIpv4InRsus_returns400() throws Exception {
            String body = """
                    {
                      "intersection_id": 12109,
                      "ref_pt": {"latitude": 39.7392, "longitude": -104.9903},
                      "organizations": [1],
                      "rsus": ["not-an-ip"]
                    }
                    """;

            mockMvc.perform(post("/admin/intersections")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(body))
                    .andExpect(status().isBadRequest());
        }

        @Test
        @WithMockUser
        @DisplayName("valid request with empty rsus list returns 200")
        void emptyRsusList_returns200() throws Exception {
            when(permissionService.getCvManagerAuthToken()).thenReturn(authToken);
            when(authToken.getQualifiedOrgList(UserRole.OPERATOR)).thenReturn(List.of(sampleOrganization));
            when(permissionService.isSuperUser()).thenReturn(true);

            IntersectionCreate createNoRsus = new IntersectionCreate(
                    12109, new RefPt(39.7392, -104.9903),
                    List.of(1), List.of(),
                            null, null, null);

            mockMvc.perform(post("/admin/intersections")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(createNoRsus)))
                    .andExpect(status().isOk());
        }

        @Test
        @WithMockUser
        @DisplayName("returns 404 when service throws EntityNotFoundException")
        void serviceThrowsNotFound_returns404() throws Exception {
            when(permissionService.getCvManagerAuthToken()).thenReturn(authToken);
            when(authToken.getQualifiedOrgList(UserRole.OPERATOR)).thenReturn(List.of(sampleOrganization));
            when(permissionService.isSuperUser()).thenReturn(true);
            doThrow(new EntityNotFoundException("Organization(s) not found: [BadOrg]"))
                    .when(adminIntersectionService).createIntersection(any(), anyList());

            mockMvc.perform(post("/admin/intersections")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(validCreate)))
                    .andExpect(status().isNotFound());
        }
    }
}
package us.dot.its.jpo.ode.api.controllers.admin;

import java.util.List;
import java.util.Map;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.JpaSort;
import org.springframework.data.web.PageableDefault;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.responses.ApiResponses;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import us.dot.its.jpo.ode.api.models.UserRole;
import us.dot.its.jpo.ode.api.models.admin.intersection.AllowedSelections;
import us.dot.its.jpo.ode.api.models.admin.intersection.IntersectionCreate;
import us.dot.its.jpo.ode.api.models.admin.intersection.IntersectionDto;
import us.dot.its.jpo.ode.api.models.admin.intersection.IntersectionListResponse;
import us.dot.its.jpo.ode.api.models.admin.intersection.IntersectionPatch;
import us.dot.its.jpo.ode.api.models.keycloak.CvManagerAuthToken;
import us.dot.its.jpo.ode.api.models.postgres.tables.Organization;
import us.dot.its.jpo.ode.api.services.AdminIntersectionService;
import us.dot.its.jpo.ode.api.services.PermissionService;

/**
 * REST controller for admin intersection management.
 * Migrated from the Python Flask AdminIntersection resource at
 * /admin-intersection.
 *
 * All authorization is handled in this layer (controller/auth), not in the
 * service:
 * - Role checks and intersection resource access are enforced via @PreAuthorize
 * expressions.
 * - Org/RSU restriction enforcement on POST and PATCH (requested orgs/RSUs must
 * be
 * within the
 * user's qualified set) is enforced in the method body via PermissionService.
 * - AdminIntersectionService is responsible only for database operations.
 */
@Slf4j
@RestController
@ConditionalOnProperty(name = "enable.api", havingValue = "true")
@RequestMapping("/admin/intersections")
@RequiredArgsConstructor
@Validated
@Tag(name = "Admin Intersection", description = "Manage traffic intersections and their organization/RSU relationships")
@ApiResponses(value = {
        @ApiResponse(responseCode = "401", description = "Unauthorized"),
        @ApiResponse(responseCode = "405", description = "Method Not Allowed"),
        @ApiResponse(responseCode = "500", description = "Internal Server Error"),
})
public class AdminIntersectionController {

    private final AdminIntersectionService adminIntersectionService;
    private final PermissionService permissionService;
    private static final Map<String, String> SORT_FIELD_MAPPING = Map.of(
            "intersection_name", "intersectionName",
            "origin_ip", "originIp");
    private static final String NUMERIC_INTERSECTION_NUMBER_SORT = "CAST(i.intersectionNumber AS integer)";

    /**
     * Returns one page of intersections for the specified organization.
     * The Organization header is required for all users, including super users.
     * Authorization (outer check) runs before query parameter validation.
     */
    @Operation(summary = "List a page of intersections", description = """
            Returns matching intersections in content with totalElements and totalPages.
            The zero-based page defaults to 0, size to 25, and sort to intersection_id,asc (numeric).
            Search matches intersection ID, name, origin IP, or linked RSU IP.
            The Organization header is required for all users, including super users.
            """)
    @ApiResponses(value = {
            @ApiResponse(responseCode = "200", description = "Success (empty content when no intersections match)"),
            @ApiResponse(responseCode = "400", description = "Missing Organization header"),
            @ApiResponse(responseCode = "403", description = "Forbidden - Requires USER role"),
    })
    @GetMapping(produces = "application/json")
    @PreAuthorize("@PermissionService.isSuperUser() || @PermissionService.hasRole('USER')")
    public Page<IntersectionDto> getAllIntersections(
            @Parameter(description = "Organization to scope results to", required = true) @RequestHeader(name = "Organization") Integer orgId,
            @Parameter(description = "Search intersections by ID, name, origin IP, or linked RSU IP") @RequestParam(defaultValue = "") String search,
            @PageableDefault(size = 25, sort = "intersection_id") Pageable pageable) {
        Organization organization = permissionService.getOrganizationById(orgId);
        return adminIntersectionService.getAllIntersections(organization, mapSortFields(pageable), search);
    }

    private Pageable mapSortFields(Pageable pageable) {
        Sort mappedSort = Sort.unsorted();
        for (Sort.Order order : pageable.getSort()) {
            if ("intersection_id".equals(order.getProperty())) {
                mappedSort = mappedSort.and(JpaSort.unsafe(order.getDirection(), NUMERIC_INTERSECTION_NUMBER_SORT));
            } else {
                String property = SORT_FIELD_MAPPING.getOrDefault(order.getProperty(), order.getProperty());
                mappedSort = mappedSort.and(Sort.by(order.getDirection(), property));
            }
        }
        // Keep ties in a stable order across page boundaries.
        if (mappedSort.getOrderFor("id") == null) {
            mappedSort = mappedSort.and(Sort.by("id"));
        }
        return PageRequest.of(pageable.getPageNumber(), pageable.getPageSize(), mappedSort);
    }

    /**
     * Returns the organizations and RSUs the requesting user may assign to a new
     * intersection.
     * Used to populate UI dropdowns when creating or editing an intersection.
     *
     * @return allowed organizations and RSU IP addresses for the current user
     */
    @Operation(summary = "Get allowed selections for creating an intersection", description = """
            Returns the organizations and RSU IP addresses the requesting user may assign
            when creating or editing an intersection. Superusers receive all; non-superusers
            receive only those within their OPERATOR-qualified organizations.
            """)
    @ApiResponses(value = {
            @ApiResponse(responseCode = "200", description = "Success"),
            @ApiResponse(responseCode = "403", description = "Forbidden - Requires USER role"),
    })
    @GetMapping(value = "/allowed-selections", produces = "application/json")
    @PreAuthorize("@PermissionService.isSuperUser() || @PermissionService.hasRole('USER')")
    public AllowedSelections getAllowedSelections() {
        List<Organization> qualifiedOrgs = permissionService.getCvManagerAuthToken()
                .getQualifiedOrgList(UserRole.ADMIN);
        return adminIntersectionService.getAllowedSelections(qualifiedOrgs);
    }

    /**
     * Returns intersections that are not associated with the specified
     * organization.
     * Used to populate the "available to add" dropdown when adding intersections to
     * an organization.
     */
    @Operation(summary = "List intersections not in organization", description = """
            Returns all intersections that are not currently associated with the specified organization.
            The Organization header is required. Role check: ADMIN required.
            """)
    @ApiResponses(value = {
            @ApiResponse(responseCode = "200", description = "Success (empty list when all intersections are already in the organization)"),
            @ApiResponse(responseCode = "400", description = "Missing Organization header"),
            @ApiResponse(responseCode = "403", description = "Forbidden - Requires ADMIN role"),
    })
    @GetMapping(value = "/available", produces = "application/json")
    @PreAuthorize("@PermissionService.isSuperUser() || @PermissionService.hasRole('ADMIN')")
    public IntersectionListResponse getIntersectionsNotInOrganization(
            @Parameter(description = "Organization to exclude intersections from", required = true) @RequestHeader(name = "Organization") Integer orgId) {
        Organization organization = permissionService.getOrganizationById(orgId);
        return adminIntersectionService.getIntersectionsNotInOrganization(organization);
    }

    /**
     * Creates a new intersection with organization and RSU associations.
     * Authorization:
     * 1. {@code @PreAuthorize}: OPERATOR role required.
     * 2. Method body: each org in organizations must be in the user's
     * qualified orgs, and each RSU must be accessible (superusers exempt).
     *
     * @param create the intersection creation request body
     */
    @Operation(summary = "Create a new intersection", description = """
            Creates a new intersection record with organization and RSU associations.
            Role check: OPERATOR required.
            Org enforcement: all organizations must be within the user's qualified organizations (superusers exempt).
            RSU enforcement: all RSUs must be accessible to the user (superusers exempt).
            """)
    @ApiResponses(value = {
            @ApiResponse(responseCode = "200", description = "Intersection successfully created"),
            @ApiResponse(responseCode = "400", description = "Missing or invalid required fields"),
            @ApiResponse(responseCode = "403", description = "Forbidden - Requires OPERATOR role or org/RSU restriction violation"),
            @ApiResponse(responseCode = "404", description = "Referenced organization or RSU not found"),
    })
    @PostMapping(produces = "application/json", consumes = "application/json")
    @PreAuthorize("@PermissionService.isSuperUser() || (@PermissionService.hasRole('OPERATOR') && " +
            "@PermissionService.hasRoleInOrgIds('ADMIN', #create.getOrganizations()) && " +
            "@PermissionService.hasRsus(#create.getRsus(), 'OPERATOR'))")
    public void createIntersection(@RequestBody @Validated IntersectionCreate create) {
        CvManagerAuthToken token = permissionService.getCvManagerAuthToken();
        List<Organization> qualifiedOrgs = token.getQualifiedOrgList(UserRole.OPERATOR);

        adminIntersectionService.createIntersection(create, qualifiedOrgs);
    }

    /**
     * Returns a single intersection and allowed_selections for UI dropdown
     * population.
     * Authorization: USER role + intersection access enforced by @PreAuthorize.
     * allowed_selections is the same data returned by GET /allowed-selections,
     * included here
     * for convenience so the edit form can populate dropdowns in a single request.
     */
    @Operation(summary = "Get a single intersection", description = """
            Returns a single intersection by number, plus allowed_selections for UI dropdown population.
            Role check: USER required.
            Intersection access check: user must have access to the specified intersection.
            """)
    @ApiResponses(value = {
            @ApiResponse(responseCode = "200", description = "Success"),
            @ApiResponse(responseCode = "403", description = "Forbidden - Requires USER role or no access to this intersection"),
            @ApiResponse(responseCode = "404", description = "Intersection not found"),
    })
    @GetMapping(value = "/{intersectionId}", produces = "application/json")
    @PreAuthorize("@PermissionService.isSuperUser() || (@PermissionService.hasRole('USER') && " +
            "@PermissionService.hasIntersection(#intersectionId, 'USER'))")
    public IntersectionDto getIntersection(
            @Parameter(description = "Intersection number to retrieve", example = "12109") @PathVariable Integer intersectionId) {
        return adminIntersectionService.getIntersection(intersectionId);
    }

    /**
     * Updates an intersection's properties and modifies its organization/RSU
     * relationships.
     * Request-body binding and validation occur before method-level permission checks.
     * Authorization (all enforced in this layer):
     * 1. @PreAuthorize: OPERATOR role AND access to the specific intersection.
     * 2. Method body: each org in organizations_to_add/remove must be in the user's
     * qualified orgs (superusers exempt). Returns 403 if any org is not allowed.
     */
    @Operation(summary = "Update an intersection", description = """
            Updates an existing intersection record and its organization/RSU associations.
            Role check: OPERATOR required.
            Intersection access check: user must have access to the specified intersection.
            Org enforcement: organizations_to_add and organizations_to_remove must each be
            within the user's qualified organizations (superusers exempt).
            """)
    @ApiResponses(value = {
            @ApiResponse(responseCode = "200", description = "Intersection successfully modified"),
            @ApiResponse(responseCode = "400", description = "Missing or invalid required fields"),
            @ApiResponse(responseCode = "403", description = "Forbidden - Requires OPERATOR role, intersection access, or org restriction violation"),
            @ApiResponse(responseCode = "404", description = "Intersection not found"),
    })
    @PatchMapping(path = "{intersection_number}", produces = "application/json", consumes = "application/json")
    @PreAuthorize("@PermissionService.isSuperUser() || (@PermissionService.hasRole('OPERATOR') && " +
            "@PermissionService.hasIntersection(#intersectionNumber, 'OPERATOR') && " +
            "@PermissionService.hasRoleInOrgIds('ADMIN', #patch.organizationsToAdd) && " +
            "@PermissionService.hasRoleInOrgIds('ADMIN', #patch.organizationsToRemove) && " +
            "@PermissionService.hasRsus(#patch.rsusToAdd, 'OPERATOR') && " +
            "@PermissionService.hasRsus(#patch.rsusToRemove, 'OPERATOR'))")
    public void patchIntersection(@PathVariable("intersection_number") Integer intersectionNumber,
            @RequestBody @Validated IntersectionPatch patch) {
        List<Organization> qualifiedOrgs = permissionService.getCvManagerAuthToken()
                .getQualifiedOrgList(UserRole.ADMIN);
        adminIntersectionService.patchIntersection(intersectionNumber, patch, qualifiedOrgs);
    }

    /**
     * Removes an intersection and all its relationship records in dependency order.
     * Request parameter validation runs after the permission check.
     * <p>
     * Authorization (enforced in this layer):
     * 1. @PreAuthorize: OPERATOR role AND access to the specific intersection.
     */
    @Operation(summary = "Delete an intersection", description = """
            Removes an intersection and its intersection_organization and rsu_intersection records.
            Role check: OPERATOR required.
            Intersection access check: user must have access to the specified intersection.
            Returns 404 if the intersection does not exist.
            """)
    @ApiResponses(value = {
            @ApiResponse(responseCode = "200", description = "Intersection successfully deleted"),
            @ApiResponse(responseCode = "400", description = "Missing or blank intersection_id parameter"),
            @ApiResponse(responseCode = "403", description = "Forbidden - Requires OPERATOR role or no access to this intersection"),
            @ApiResponse(responseCode = "404", description = "Intersection not found"),
    })
    @DeleteMapping(value = "/{intersectionId}", produces = "application/json")
    @PreAuthorize("@PermissionService.isSuperUser() || (@PermissionService.hasRole('OPERATOR') && @PermissionService.hasIntersection(#intersectionId, 'OPERATOR'))")
    public void deleteIntersection(
            @Parameter(description = "Intersection number to delete", example = "12109") @PathVariable String intersectionId) {
        adminIntersectionService.deleteIntersection(intersectionId);
    }
}

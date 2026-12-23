package us.dot.its.jpo.ode.api.controllers.users;

import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.JpaSort;
import org.springframework.data.web.PageableDefault;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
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
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.responses.ApiResponses;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import us.dot.its.jpo.ode.api.models.UserRole;
import us.dot.its.jpo.ode.api.models.keycloak.CvManagerAuthToken;
import us.dot.its.jpo.ode.api.models.postgres.tables.Organization;
import us.dot.its.jpo.ode.api.models.users.ModifyUserAllowedSelections;
import us.dot.its.jpo.ode.api.models.users.UserDto;
import us.dot.its.jpo.ode.api.models.users.UserOrganizationDto;
import us.dot.its.jpo.ode.api.models.users.UserPatch;
import us.dot.its.jpo.ode.api.services.PermissionService;
import us.dot.its.jpo.ode.api.services.UserManagementService;

@Slf4j
@RestController
@ConditionalOnProperty(name = "enable.api", havingValue = "true", matchIfMissing = false)
@ApiResponses(value = {
        @ApiResponse(responseCode = "401", description = "Unauthorized"),
        @ApiResponse(responseCode = "500", description = "Internal Server Error")
})
@RequestMapping("/users")
@RequiredArgsConstructor
public class UserController {
    private final UserManagementService userManagementService;
    private final PermissionService permissionService;

    private static final Map<String, String> SORT_FIELD_MAPPING = Map.of(
            "first_name", "firstName",
            "last_name", "lastName",
            "super_user", "superUser");
    // The repository's "ro" join is already scoped to the requested organization.
    private static final String ROLE_SORT_PROPERTY = "ro.role.name";

    @Operation(summary = "Get All Users for Organization", description = "Get summary data for all Users the user has access to in the specified organization. The role sort field orders users by their role in that organization.")
    @GetMapping(produces = "application/json")
    @PreAuthorize("@PermissionService.isSuperUser() || @PermissionService.hasRole('USER')")
    @ApiResponses(value = {
            @ApiResponse(responseCode = "200", description = "Success"),
            @ApiResponse(responseCode = "403", description = "Forbidden - Requires SUPER_USER or USER role"),
    })
    public Page<UserDto> getUsers(
            @RequestHeader(name = "Organization", required = true) Integer orgId,
                    @RequestParam(name = "search", required = false) String search,
            @PageableDefault(size = 100) Pageable pageable) {
        Pageable mappedPageable = mapSortFields(SORT_FIELD_MAPPING, pageable);
                
        Organization organization = permissionService.getOrganizationById(orgId);
        return userManagementService.getUsers(organization, search, mappedPageable);
    }

    @Operation(summary = "Get Single User Management Data", description = "Get User data required for User modification page. "
            + "Returns detailed data for the specified User along with allowed selections for modification.")
    @GetMapping(path = "{email}", produces = "application/json")
    @PreAuthorize("@PermissionService.isSuperUser() || (@PermissionService.hasUser(#email, 'USER') and @PermissionService.hasRole('USER'))")
    @ApiResponses(value = {
            @ApiResponse(responseCode = "200", description = "Success"),
            @ApiResponse(responseCode = "403", description = "Forbidden - Requires SUPER_USER or USER role with access to the User requested"),
    })
    public UserDto getSingleUser(
            @Parameter(description = "User email address", example = "user@example.com", required = true) @PathVariable(name = "email") String email) {
        return userManagementService.getUser(email);
    }

    @Operation(summary = "Get Allowed Selections for User Management", description = "Get User data required for User modification page. "
            + "Returns detailed data for the specified User along with allowed selections for modification.")
    @GetMapping(path = "/allowed-selections", produces = "application/json")
    @PreAuthorize("@PermissionService.isSuperUser() || @PermissionService.hasRole('ADMIN')")
    @ApiResponses(value = {
            @ApiResponse(responseCode = "200", description = "Success"),
            @ApiResponse(responseCode = "403", description = "Forbidden - Requires SUPER_USER or ADMIN role with access to the User requested"),
    })
    public ModifyUserAllowedSelections getAllowedSelections() {
        List<Organization> qualifiedOrgs = permissionService.getCvManagerAuthToken()
                .getQualifiedOrgList(UserRole.ADMIN);
        return userManagementService.getAllowedSelections(qualifiedOrgs);
    }

    @Operation(summary = "Create User", description = "Create a new User")
    @PostMapping(produces = "application/json")
    @PreAuthorize("@PermissionService.isSuperUser() || @PermissionService.hasRole('ADMIN')")
    @ApiResponses(value = {
            @ApiResponse(responseCode = "201", description = "Created"),
            @ApiResponse(responseCode = "403", description = "Forbidden - Requires SUPER_USER or ADMIN role"),
    })
    @ResponseStatus(HttpStatus.CREATED)
    public void createUser(@Validated @RequestBody UserDto body) {
        if (!permissionService.isSuperUser() && body.isSuperUser()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "Non-super user not qualified to create super user");
        }
        CvManagerAuthToken authToken = permissionService.getCvManagerAuthToken();
        List<Organization> qualifiedOrgs = authToken.getQualifiedOrgList(UserRole.ADMIN);

        // Pre-check unqualified orgs because keycloak user creation is not
        // automatically rolled back
        List<Integer> unqualifiedOrgIds = body.getOrganizations().stream()
                .filter(userOrgDto -> qualifiedOrgs.stream()
                        .noneMatch(org -> org.getId().equals(userOrgDto.getOrganization())))
                .map(UserOrganizationDto::getOrganization)
                .collect(Collectors.toList());

        if (!unqualifiedOrgIds.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "Organization not found or user not authorized for organizations: " + String.join(", ",
                            unqualifiedOrgIds.stream().map(String::valueOf).collect(Collectors.toList())));
        }

        userManagementService.createUser(body, qualifiedOrgs);
        return;
    }

    @Operation(summary = "Modify User", description = "Modify User information")
    @PatchMapping(path = "{email}", produces = "application/json")
    @PreAuthorize("@PermissionService.isSuperUser() || (@PermissionService.hasUser(#email, 'ADMIN') and " +
            "@PermissionService.hasRoleInOrgIds('ADMIN', #body.organizationsToRemove) and " +
            "@PermissionService.hasRole('ADMIN'))")
    @ApiResponses(value = {
            @ApiResponse(responseCode = "204", description = "Success"),
            @ApiResponse(responseCode = "403", description = "Forbidden - Requires SUPER_USER or ADMIN role with access to the User requested"),
    })
    public ResponseEntity<Void> modifyUser(
            @Parameter(description = "User email address", example = "user@example.com", required = true) @PathVariable(name = "email") String email,
            @Validated @RequestBody UserPatch body) {
        CvManagerAuthToken authToken = permissionService.getCvManagerAuthToken();
        List<Organization> qualifiedOrgs = authToken.getQualifiedOrgList(UserRole.ADMIN);

        if (!permissionService.isSuperUser() && Boolean.TRUE.equals(body.getSuperUser())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "Non-super user not qualified to change super user");
        }

        userManagementService.modifyUser(email, body, qualifiedOrgs);

        return ResponseEntity.noContent().build();
    }

    @Operation(summary = "Delete User", description = "Delete User from management system")
    @DeleteMapping(path = "{email}", produces = "application/json")
    @PreAuthorize("@PermissionService.isSuperUser() || (@PermissionService.hasUser(#email, 'ADMIN') and @PermissionService.hasRole('ADMIN'))")
    @ApiResponses(value = {
            @ApiResponse(responseCode = "204", description = "Success"),
            @ApiResponse(responseCode = "403", description = "Forbidden - Requires SUPER_USER or ADMIN role with access to the User requested"),
    })
    public ResponseEntity<Void> deleteUser(
            @Parameter(description = "User email address", example = "user@example.com", required = true) @PathVariable(name = "email") String email) {
        userManagementService.deleteUserByEmail(email);

        return ResponseEntity.noContent().build();
    }

    @Operation(summary = "Delete Multiple Users", description = "Delete Multiple Users from management system")
    @DeleteMapping(path = "/batch", produces = "application/json")
    @PreAuthorize("@PermissionService.isSuperUser() || (@PermissionService.hasUsers(#emails, 'ADMIN') && @PermissionService.hasRole('ADMIN'))")
    @ApiResponses(value = {
            @ApiResponse(responseCode = "204", description = "Success"),
            @ApiResponse(responseCode = "403", description = "Forbidden - Requires SUPER_USER or ADMIN role with access to the Users requested"),
    })
    public ResponseEntity<Void> deleteUsers(@RequestBody List<String> emails) {
        userManagementService.deleteMultipleUsersByEmail(emails);

        return ResponseEntity.noContent().build();
    }

    /*
     * Maps API sort fields to database fields. If no mapping is found, the original
     * field is used. This allows the API to use more user-friendly field names
     * while still supporting sorting on database fields.
     */
    private Pageable mapSortFields(Map<String, String> SORT_FIELD_MAPPING, Pageable pageable) {
        if (pageable.isUnpaged()) {
            return pageable;
        }

        Sort mappedSort = Sort.unsorted();

        for (Sort.Order order : pageable.getSort()) {
            String property = order.getProperty();
            if ("role".equals(property)) {
                mappedSort = mappedSort.and(JpaSort.unsafe(order.getDirection(), ROLE_SORT_PROPERTY));
            } else {
                String mappedProperty = SORT_FIELD_MAPPING.getOrDefault(property, property);
                mappedSort = mappedSort.and(Sort.by(order.getDirection(), mappedProperty));
            }
        }

        // Keep ties in a stable order across page boundaries.
        if (mappedSort.getOrderFor("id") == null) {
            mappedSort = mappedSort.and(Sort.by("id"));
        }
        return PageRequest.of(
                pageable.getPageNumber(),
                pageable.getPageSize(),
                mappedSort);
    }
}
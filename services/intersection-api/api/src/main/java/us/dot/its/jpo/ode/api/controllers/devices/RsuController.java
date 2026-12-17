package us.dot.its.jpo.ode.api.controllers.devices;

import java.util.List;
import java.util.Map;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.web.PageableDefault;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.responses.ApiResponses;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import us.dot.its.jpo.ode.api.models.devices.RsuOptionSummary;
import us.dot.its.jpo.ode.api.models.UserRole;
import us.dot.its.jpo.ode.api.models.devices.RsuInfoDto;
import us.dot.its.jpo.ode.api.models.devices.management.ModifyRsuAllowedSelections;
import us.dot.its.jpo.ode.api.models.devices.management.RsuPatch;
import us.dot.its.jpo.ode.api.models.keycloak.CvManagerAuthToken;
import us.dot.its.jpo.ode.api.models.postgres.tables.Organization;
import us.dot.its.jpo.ode.api.models.devices.management.RsuFirmwareOption;
import us.dot.its.jpo.ode.api.services.PermissionService;
import us.dot.its.jpo.ode.api.services.RsuManagementService;
import us.dot.its.jpo.ode.api.services.RsuOptionManagementService;

@Slf4j
@RestController
@ConditionalOnProperty(name = "enable.api", havingValue = "true", matchIfMissing = false)
@ApiResponses(value = {
        @ApiResponse(responseCode = "401", description = "Unauthorized"),
        @ApiResponse(responseCode = "500", description = "Internal Server Error")
})
@RequestMapping("/devices/rsus")
@RequiredArgsConstructor
public class RsuController {
    private final RsuManagementService rsuManagementService;
    private final PermissionService permissionService;
    private final RsuOptionManagementService rsuOptionManagementService;

    private static final Map<String, String> SORT_FIELD_MAPPING = Map.of(
            "ip", "ipv4Address",
            "primary_route", "primaryRoute",
            "serial_number", "serialNumber",
            "scms_id", "issScmsId",
            "tim_deposit", "rsuOption.timDeposit",
            "snmp_monitoring", "rsuOption.snmpMonitoring");

    @Operation(summary = "Get All RSUs for Organization", description = "Get summary data for all RSUs the user has access to in the specified organization.")
    @GetMapping(produces = "application/json", params = "!rsu_ip")
    @PreAuthorize("@PermissionService.isSuperUser() || @PermissionService.hasRole('USER')")
    @ApiResponses(value = {
            @ApiResponse(responseCode = "200", description = "Success"),
            @ApiResponse(responseCode = "403", description = "Forbidden - Requires SUPER_USER or USER role"),
    })
    public Page<RsuInfoDto> getAllRsus(
            @RequestHeader(name = "Organization", required = true) Integer orgId,
                    @RequestParam(name = "search", required = false) String search,
            @PageableDefault(size = 100) Pageable pageable) {
        Pageable mappedPageable = mapSortFields(pageable);

        Organization organization = permissionService.getOrganizationById(orgId);
        Page<RsuInfoDto> allRsuInfo = rsuManagementService.getAllRsuInfo(organization, search, mappedPageable);
        return allRsuInfo;
    }

    @Operation(summary = "Summarize TIM deposit and SNMP monitoring across all RSUs in the organization")
    @GetMapping(value = "/option-summary", produces = "application/json")
    @PreAuthorize("@PermissionService.isSuperUser() || @PermissionService.hasRole('USER')")
    public RsuOptionSummary getOptionSummary(@RequestHeader("Organization") Integer orgId) {
        return rsuManagementService.getOptionSummary(permissionService.getOrganizationById(orgId));
    }

    @Operation(summary = "Get Single RSU Management Data", description = "Get RSU data required for RSU modification page. "
            + "Returns detailed data for the specified RSU along with allowed selections for modification.")
    @GetMapping(produces = "application/json", params = "rsu_ip")
    @PreAuthorize("@PermissionService.isSuperUser() || (@PermissionService.hasRsu(#rsuIp, 'USER') and @PermissionService.hasRole('USER'))")
    @ApiResponses(value = {
            @ApiResponse(responseCode = "200", description = "Success"),
            @ApiResponse(responseCode = "403", description = "Forbidden - Requires SUPER_USER or USER role with access to the RSU requested"),
    })
    public RsuInfoDto getSingleRsuData(
            @RequestParam(name = "rsu_ip", required = true) String rsuIp) {
        RsuInfoDto rsuInfo = rsuManagementService.getRsuInfo(rsuIp);
        if (rsuInfo == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "RSU not found");
        }

        return rsuInfo;
    }

    @Operation(summary = "Get Allowed Selections for RSU Management", description = "Get RSU data required for RSU modification page. "
            + "Returns detailed data for the specified RSU along with allowed selections for modification.")
    @GetMapping(path = "/allowed-selections", produces = "application/json")
    @PreAuthorize("@PermissionService.isSuperUser() || @PermissionService.hasRole('OPERATOR')")
    @ApiResponses(value = {
            @ApiResponse(responseCode = "200", description = "Success"),
            @ApiResponse(responseCode = "403", description = "Forbidden - Requires SUPER_USER or OPERATOR role with access to the RSU requested"),
    })
    public ModifyRsuAllowedSelections getAllowedSelections() {
        List<Organization> qualifiedOrgs = permissionService.getCvManagerAuthToken()
                .getQualifiedOrgList(UserRole.ADMIN);
        return rsuManagementService.getAllowedSelections(qualifiedOrgs);
    }

    @Operation(summary = "Create RSU", description = "Create a new RSU")
    @PostMapping(produces = "application/json")
    @PreAuthorize("@PermissionService.isSuperUser() || (@PermissionService.hasRole('OPERATOR') && " +
            "@PermissionService.hasRoleInOrgIds('ADMIN', #body.organizations))")
    @ApiResponses(value = {
            @ApiResponse(responseCode = "201", description = "Created"),
            @ApiResponse(responseCode = "403", description = "Forbidden - Requires SUPER_USER or OPERATOR role"),
    })
    public ResponseEntity<Void> createRsu(@Validated(RsuInfoDto.Creation.class) @RequestBody RsuInfoDto body) {
        if (body.getOrganizations() == null || body.getOrganizations().isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "At least one organization is required");
        }

        CvManagerAuthToken authToken = permissionService.getCvManagerAuthToken();
        List<Organization> qualifiedOrgs = authToken.getQualifiedOrgList(UserRole.ADMIN);

        rsuManagementService.createRsu(body, qualifiedOrgs);

        return ResponseEntity.status(HttpStatus.CREATED).build();
    }

    @GetMapping(path = "/firmware-options", produces = "application/json")
    @PreAuthorize("@PermissionService.isSuperUser() || @PermissionService.hasRole('OPERATOR')")
    @Operation(summary = "List legacy and originally verified installed firmware options for an RSU model")
    public List<RsuFirmwareOption> getFirmwareOptions(
            @RequestParam(name = "model") String model) {
        return rsuManagementService.getFirmwareOptions(model);
    }

    @Operation(summary = "Modify RSU", description = "Modify RSU information")
    @PatchMapping(produces = "application/json", params = "rsu_ip")
    @PreAuthorize("@PermissionService.isSuperUser() || (@PermissionService.isRsuOwner(#rsuIp, 'OPERATOR') and " +
            "@PermissionService.hasRole('OPERATOR') and " +
            "@PermissionService.hasRoleInOrgIds('ADMIN', #body.organizationsToAdd) and " +
            "@PermissionService.hasRoleInOrgIds('ADMIN', #body.organizationsToRemove))")
    @ApiResponses(value = {
            @ApiResponse(responseCode = "204", description = "Success"),
            @ApiResponse(responseCode = "403", description = "Forbidden - Requires SUPER_USER or OPERATOR role with ownership of the RSU requested"),
    })
    public ResponseEntity<Void> modifyRsu(@RequestParam(name = "rsu_ip", required = true) String rsuIp,
            @Validated @RequestBody RsuPatch body) {
        List<Organization> qualifiedOrgs = permissionService.getCvManagerAuthToken()
                .getQualifiedOrgList(UserRole.ADMIN);
        rsuManagementService.modifyRsu(rsuIp, body, qualifiedOrgs);
        rsuOptionManagementService.modifyRsuOption(rsuIp, body);

        return ResponseEntity.noContent().build();
    }

    @Operation(summary = "Delete RSU", description = "Delete RSU from management system")
    @DeleteMapping(produces = "application/json", params = "rsu_ip")
    @PreAuthorize("@PermissionService.isSuperUser() || (@PermissionService.isRsuOwner(#rsuIp, 'OPERATOR') and @PermissionService.hasRole('OPERATOR'))")
    @ApiResponses(value = {
            @ApiResponse(responseCode = "204", description = "Success"),
            @ApiResponse(responseCode = "403", description = "Forbidden - Requires SUPER_USER or OPERATOR role with ownership of the RSU requested"),
    })
    public ResponseEntity<Void> deleteRsu(@RequestParam(name = "rsu_ip", required = true) String rsuIp) {
        rsuManagementService.deleteRsuByIpv4Address(rsuIp);

        return ResponseEntity.noContent().build();
    }

    @Operation(summary = "Delete Multiple RSUs", description = "Delete Multiple RSUs from management system")
    @DeleteMapping(path = "/batch", produces = "application/json")
    @PreAuthorize("@PermissionService.isSuperUser() || @PermissionService.hasRole('OPERATOR')")
    @ApiResponses(value = {
            @ApiResponse(responseCode = "204", description = "Success"),
            @ApiResponse(responseCode = "403", description = "Forbidden - Requires SUPER_USER or OPERATOR role with ownership of all requested RSUs"),
    })
    public ResponseEntity<Void> deleteRsus(@RequestBody List<String> rsuIps) {
        List<String> unauthorizedRsus = permissionService.findUnauthorizedRsus(rsuIps, "OPERATOR");
        if (!unauthorizedRsus.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "Organization does not own the following RSUs: " + String.join(", ", unauthorizedRsus) + ". No RSUs were deleted.");
        }

        rsuManagementService.deleteMultipleRsusByIpv4Address(rsuIps);

        return ResponseEntity.noContent().build();
    }

    /*
     * Maps API sort fields to database fields. If no mapping is found, the original
     * field is used. This allows the API to use more user-friendly field names
     * while still supporting sorting on database fields.
     */
    private Pageable mapSortFields(Pageable pageable) {
        if (pageable.isUnpaged()) {
            return pageable;
        }

        Sort mappedSort = Sort.unsorted();

        for (Sort.Order order : pageable.getSort()) {
            String property = order.getProperty();
            String mappedProperty = SORT_FIELD_MAPPING.getOrDefault(property, property);
            mappedSort = mappedSort.and(Sort.by(order.getDirection(), mappedProperty));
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

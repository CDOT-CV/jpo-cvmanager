package us.dot.its.jpo.ode.api.services;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doNothing;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.net.InetAddress;
import java.net.UnknownHostException;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import us.dot.its.jpo.ode.api.mappers.RsuInfoMapper;
import us.dot.its.jpo.ode.api.mappers.RsuPatchMapper;
import us.dot.its.jpo.ode.api.models.SimplePosition;
import us.dot.its.jpo.ode.api.models.devices.RsuInfoDto;
import us.dot.its.jpo.ode.api.models.devices.management.ModifyRsuAllowedSelections;
import us.dot.its.jpo.ode.api.models.devices.management.RsuPatch;
import us.dot.its.jpo.ode.api.models.postgres.tables.Organization;
import us.dot.its.jpo.ode.api.models.postgres.tables.Manufacturer;
import us.dot.its.jpo.ode.api.models.postgres.tables.FirmwareImage;
import us.dot.its.jpo.ode.api.models.postgres.tables.FirmwareUpload;
import us.dot.its.jpo.ode.api.models.postgres.tables.FirmwareUploadStatus;
import us.dot.its.jpo.ode.api.repositories.FirmwareImageRepository;
import us.dot.its.jpo.ode.api.models.postgres.tables.Rsu;
import us.dot.its.jpo.ode.api.models.postgres.tables.RsuCredential;
import us.dot.its.jpo.ode.api.models.postgres.tables.RsuModel;
import us.dot.its.jpo.ode.api.models.postgres.tables.RsuOption;
import us.dot.its.jpo.ode.api.models.postgres.tables.RsuOrganization;
import us.dot.its.jpo.ode.api.models.postgres.tables.SnmpCredential;
import us.dot.its.jpo.ode.api.models.postgres.tables.SnmpProtocol;
import us.dot.its.jpo.ode.api.repositories.MaxRetryLimitReachedInstanceRepository;
import us.dot.its.jpo.ode.api.repositories.OrganizationRepository;
import us.dot.its.jpo.ode.api.repositories.PingRepository;
import us.dot.its.jpo.ode.api.repositories.RsuCredentialRepository;
import us.dot.its.jpo.ode.api.repositories.RsuHealthRepository;
import us.dot.its.jpo.ode.api.repositories.RsuIntersectionRepository;
import us.dot.its.jpo.ode.api.repositories.RsuModelRepository;
import us.dot.its.jpo.ode.api.repositories.RsuOptionRepository;
import us.dot.its.jpo.ode.api.repositories.RsuOrganizationRepository;
import us.dot.its.jpo.ode.api.repositories.RsuRepository;
import us.dot.its.jpo.ode.api.repositories.ScmsHealthRepository;
import us.dot.its.jpo.ode.api.repositories.SnmpCredentialRepository;
import us.dot.its.jpo.ode.api.repositories.SnmpMsgfwdConfigRepository;
import us.dot.its.jpo.ode.api.repositories.SnmpProtocolRepository;

@ExtendWith(MockitoExtension.class)
class RsuManagementServiceTest {
    @Mock
    private FirmwareImageRepository firmwareImages;

    @Test
    void installedFirmwareIsRequiredForCreation() {
        assertThrows(IllegalArgumentException.class,
                () -> rsuManagementService.createRsu(new RsuInfoDto(), List.of()));
        verify(rsuRepository, never()).save(any());
    }

    @Test
    void organizationListIsRequiredForCreation() {
        var request = new RsuInfoDto();
        request.setFirmwareId(5);

        ResponseStatusException exception = assertThrows(
                ResponseStatusException.class,
                () -> rsuManagementService.createRsu(request, List.of()));

        assertEquals(HttpStatus.BAD_REQUEST, exception.getStatusCode());
        verify(rsuRepository, never()).save(any());
    }

    @Test
    void createsRsuWithLegacyOrOriginallyVerifiedFirmwareWithoutSettingATarget() {
        for (boolean legacy : List.of(true, false)) {
            var image = installedImage(1, legacy);
            var request = new RsuInfoDto();
            request.setFirmwareId(5);
            request.setOrganizations(List.of(1));
            var organization = new Organization();
            organization.setId(1);
            var rsu = new Rsu();
            rsu.setModel(image.getModel());
            when(rsuMapper.toEntity(request)).thenReturn(rsu);
            when(firmwareImages.findById(5)).thenReturn(Optional.of(image));
            when(rsuRepository.save(rsu)).thenReturn(rsu);

            var result = rsuManagementService.createRsu(request, List.of(organization));

            assertEquals(image, result.getFirmwareVersion());
            assertNull(result.getTargetFirmwareVersion());
        }
    }

    @Test
    void rejectsMissingWrongModelAndUnverifiedInstalledFirmware() {
        var request = new RsuInfoDto();
        request.setFirmwareId(5);
        request.setOrganizations(List.of(1));
        var rsu = new Rsu();
        rsu.setModel(installedImage(1, true).getModel());
        when(rsuMapper.toEntity(request)).thenReturn(rsu);
        when(firmwareImages.findById(5)).thenReturn(Optional.empty());
        assertThrows(IllegalArgumentException.class, () -> rsuManagementService.createRsu(request, List.of()));
        when(firmwareImages.findById(5)).thenReturn(Optional.of(installedImage(2, true)));
        assertThrows(IllegalArgumentException.class, () -> rsuManagementService.createRsu(request, List.of()));
        for (var status : List.of(FirmwareUploadStatus.PENDING, FirmwareUploadStatus.FAILED, FirmwareUploadStatus.EXPIRED)) {
            var image = installedImage(1, false);
            image.getVerifiedUpload().setStatus(status);
            when(firmwareImages.findById(5)).thenReturn(Optional.of(image));
            assertThrows(IllegalArgumentException.class, () -> rsuManagementService.createRsu(request, List.of()));
        }
        verify(rsuRepository, never()).save(any());
    }

    @Test
    void firmwareOptionsContainOnlyLegacyAndVerifiedImagesOfTheRequestedModel() {
        var legacy = installedImage(1, true);
        var verified = installedImage(1, false);
        verified.setId(6);
        verified.setVersion("v2");
        var failed = installedImage(1, false);
        failed.getVerifiedUpload().setStatus(FirmwareUploadStatus.FAILED);
        when(rsuModelRepository.findByNameAndManufacturerName("ITS-RS4-M", "Commsignia"))
                .thenReturn(Optional.of(legacy.getModel()));
        when(firmwareImages.findModelImages(1)).thenReturn(List.of(legacy, verified, failed));

        var result = rsuManagementService.getFirmwareOptions("Commsignia ITS-RS4-M");

        assertEquals(2, result.size());
        assertEquals(5, result.get(0).firmwareId());
        assertTrue(result.get(0).legacy());
        assertEquals("v2", result.get(1).version());
        assertEquals(false, result.get(1).legacy());
    }

    private FirmwareImage installedImage(int modelId, boolean legacy) {
        var manufacturer = new Manufacturer();
        manufacturer.setName("Commsignia");
        var model = new RsuModel();
        model.setId(modelId);
        model.setManufacturer(manufacturer);
        var image = new FirmwareImage();
        image.setId(5);
        image.setModel(model);
        image.setVersion("v1");
        if (!legacy) {
            var upload = new FirmwareUpload();
            upload.setStatus(FirmwareUploadStatus.VERIFIED);
            image.setVerifiedUpload(upload);
        }
        return image;
    }

    @Mock
    private MaxRetryLimitReachedInstanceRepository maxRetryLimitReachedInstanceRepository;

    @Mock
    private OrganizationRepository organizationRepository;

    @Mock
    private PermissionService permissionService;

    @Mock
    private PingRepository pingRepository;

    @Mock
    private RsuCredentialRepository rsuCredentialRepository;

    @Mock
    private RsuIntersectionRepository rsuIntersectionRepository;

    @Mock
    private RsuOrganizationRepository rsuOrganizationRepository;

    @Mock
    private RsuModelRepository rsuModelRepository;

    @Mock
    private RsuRepository rsuRepository;

    @Mock
    private RsuHealthRepository rsuHealthRepository;

    @Mock
    private RsuOptionRepository rsuOptionRepository;

    @Mock
    private ScmsHealthRepository scmsHealthRepository;

    @Mock
    private SnmpCredentialRepository snmpCredentialRepository;

    @Mock
    private SnmpMsgfwdConfigRepository snmpMsgfwdConfigRepository;

    @Mock
    private SnmpProtocolRepository snmpProtocolRepository;

    @Mock
    private RsuInfoMapper rsuMapper;

    @Mock
    private RsuPatchMapper rsuPatchMapper;

    @InjectMocks
    private RsuManagementService rsuManagementService;

    private Organization testOrg = new Organization();
    private Organization testOrg2 = new Organization();
    private Organization testOrg3 = new Organization();

    @BeforeEach
    void setUp() {
        testOrg.setId(1);
        testOrg.setName("Org1");
        testOrg2.setId(2);
        testOrg2.setName("Org2");
        testOrg3.setId(3);
        testOrg3.setName("Org3");
    }

    // ==================== GET RSU INFO TESTS ====================

    @Test
    void testGetRsuInfo_Success() throws UnknownHostException {
        String ipAddress = "192.168.1.100";
        InetAddress inetAddress = RsuManagementService.toIpv4Address(ipAddress);

        Rsu mockRsu = new Rsu();
        RsuInfoDto mockDto = new RsuInfoDto(
                null,
                ipAddress,
                new SimplePosition(39.7392, -105.0844),
                123.4,
                "I-25",
                "RSU123",
                "SCMS123",
                "Model X",
                "ssh-group",
                "snmp-group",
                "v3",
                Arrays.asList(1, 2),
                Boolean.TRUE,
                Boolean.TRUE,
                null,
                null);

        when(rsuRepository.findByIpv4Address(inetAddress)).thenReturn(mockRsu);
        when(rsuMapper.toDto(mockRsu)).thenReturn(mockDto);

        RsuInfoDto result = rsuManagementService.getRsuInfo(ipAddress);

        assertNotNull(result);
        assertEquals(ipAddress, result.getIpv4Address());
        assertEquals(123.4, result.getMilepost());
        assertEquals("I-25", result.getPrimaryRoute());
        verify(rsuRepository).findByIpv4Address(inetAddress);
        verify(rsuMapper).toDto(mockRsu);
    }

    @Test
    void testGetRsuInfo_NotFound() throws UnknownHostException {
        String ipAddress = "192.168.1.100";
        InetAddress inetAddress = RsuManagementService.toIpv4Address(ipAddress);

        when(rsuRepository.findByIpv4Address(inetAddress)).thenReturn(null);

        RsuInfoDto result = rsuManagementService.getRsuInfo(ipAddress);

        assertNull(result);
        verify(rsuRepository).findByIpv4Address(inetAddress);
        verify(rsuMapper, never()).toDto(any());
    }

    @Test
    void testGetRsuInfo_InvalidIpAddress() {
        String invalidIpAddress = "invalid-ip";

        IllegalArgumentException exception = assertThrows(
                        IllegalArgumentException.class,
                () -> rsuManagementService.getRsuInfo(invalidIpAddress));

        assertTrue(exception.getMessage()
                .equals("Invalid IP address, should be like #.#.#.#, but was " + invalidIpAddress));
        verify(rsuRepository, never()).findByIpv4Address(any());
    }

    @Test
    void createRsuRejectsLegacyProtocol() {
        var dto = new RsuInfoDto();
        dto.setFirmwareId(5);
        dto.setOrganizations(List.of(1));
        dto.setSnmpVersionGroup("RSU 4.1");
        var legacy = new SnmpProtocol();
        legacy.setProtocolCode("41");
        legacy.setNickname("RSU 4.1");
        when(rsuMapper.toEntity(dto)).thenReturn(new Rsu());
        when(snmpProtocolRepository.findByNickname("RSU 4.1")).thenReturn(Optional.of(legacy));

        var failure = assertThrows(ResponseStatusException.class,
                () -> rsuManagementService.createRsu(dto, List.of()));

        assertEquals(400, failure.getStatusCode().value());
        assertEquals("New SNMP protocol assignments require NTCIP 1218. Existing legacy assignments may be retained.",
                failure.getReason());
        verify(rsuRepository, never()).save(any());
    }

    @Test
    void modifyRsuRejectsSwitchToLegacyProtocol() throws Exception {
        var rsu = new Rsu();
        var legacy = new SnmpProtocol();
        legacy.setProtocolCode("41");
        legacy.setNickname("RSU 4.1");
        var patch = new RsuPatch();
        patch.setSnmpVersionGroup("RSU 4.1");
        when(rsuRepository.findByIpv4Address(InetAddress.getByName("192.0.2.1"))).thenReturn(rsu);
        when(snmpProtocolRepository.findByNickname("RSU 4.1")).thenReturn(Optional.of(legacy));

        var failure = assertThrows(ResponseStatusException.class,
                () -> rsuManagementService.modifyRsu("192.0.2.1", patch, List.of()));

        assertEquals(400, failure.getStatusCode().value());
        verify(rsuRepository, never()).save(any());
    }

    @Test
    void modifyRsuRetainsExistingLegacyProtocol() throws Exception {
        var rsu = new Rsu();
        var legacy = new SnmpProtocol();
        legacy.setProtocolCode("41");
        legacy.setNickname("RSU 4.1");
        rsu.setSnmpProtocol(legacy);
        var patch = new RsuPatch();
        patch.setSnmpVersionGroup("RSU 4.1");
        when(rsuRepository.findByIpv4Address(InetAddress.getByName("192.0.2.1"))).thenReturn(rsu);
        when(snmpProtocolRepository.findByNickname("RSU 4.1")).thenReturn(Optional.of(legacy));
        when(rsuRepository.save(rsu)).thenReturn(rsu);

        rsuManagementService.modifyRsu("192.0.2.1", patch, List.of());

        verify(rsuRepository).save(rsu);
        assertEquals(legacy, rsu.getSnmpProtocol());
    }

    @Test
    void testToIpv4Address_NullIpAddress() {
        IllegalArgumentException exception = assertThrows(
                IllegalArgumentException.class,
                () -> RsuManagementService.toIpv4Address(null));

        assertEquals("Invalid IP address, should be like #.#.#.#, but was null", exception.getMessage());
    }

    @Test
    void testToIpv4Address_AddressLengthIsNotFour() throws UnknownHostException {
        String ipAddress = "192.168.1.100.1.2";

        IllegalArgumentException exception = assertThrows(
                IllegalArgumentException.class,
                () -> RsuManagementService.toIpv4Address(ipAddress));
        assertEquals("Invalid IP address, should be like #.#.#.#, but was " + ipAddress,
                exception.getMessage());
    }

    // ==================== GET ALL RSU INFO TESTS ====================

    @Test
    void testGetAllRsuInfo_Success() {
        String search = "Search Term";
        Pageable pageable = PageRequest.of(0, 10);

        Rsu rsu1 = new Rsu();
        Rsu rsu2 = new Rsu();
        List<Rsu> rsuList = Arrays.asList(rsu1, rsu2);
        Page<Rsu> rsuPage = new PageImpl<>(rsuList, pageable, 2);

        RsuInfoDto dto1 = new RsuInfoDto(
                null,
                "192.168.1.100",
                new SimplePosition(39.7392, -105.0844),
                123.4,
                "I-25",
                "RSU1",
                "SCMS1",
                "Model X",
                "ssh1",
                "snmp1",
                "v3",
                Arrays.asList(1),
                Boolean.TRUE,
                Boolean.TRUE,
                null,
                null);
        RsuInfoDto dto2 = new RsuInfoDto(
                null,
                "192.168.1.101",
                new SimplePosition(39.7400, -105.0850),
                124.5,
                "I-70",
                "RSU2",
                "SCMS2",
                "Model Y",
                "ssh2",
                "snmp2",
                "v2c",
                Arrays.asList(1),
                Boolean.TRUE,
                Boolean.TRUE,
                null,
                null);

        when(rsuRepository.findAllByOrganization(testOrg, search, pageable)).thenReturn(rsuPage);
        when(rsuMapper.toDto(rsu1)).thenReturn(dto1);
        when(rsuMapper.toDto(rsu2)).thenReturn(dto2);

        Page<RsuInfoDto> result = rsuManagementService.getAllRsuInfo(testOrg, search, pageable);

        assertNotNull(result);
        assertEquals(2, result.getTotalElements());
        assertEquals(2, result.getContent().size());
        assertEquals("192.168.1.100", result.getContent().get(0).getIpv4Address());
        assertEquals("192.168.1.101", result.getContent().get(1).getIpv4Address());
        verify(rsuRepository).findAllByOrganization(testOrg, search, pageable);
        verify(rsuMapper, times(2)).toDto(any(Rsu.class));
    }

    @Test
    void testGetAllRsuInfo_EmptyResult() {
        String search = "Search Term";
        Pageable pageable = PageRequest.of(0, 10);
        Page<Rsu> emptyPage = new PageImpl<>(List.of(), pageable, 0);

        when(rsuRepository.findAllByOrganization(testOrg, search, pageable)).thenReturn(emptyPage);

        Page<RsuInfoDto> result = rsuManagementService.getAllRsuInfo(testOrg, search, pageable);

        assertNotNull(result);
        assertEquals(0, result.getTotalElements());
        assertTrue(result.getContent().isEmpty());
        verify(rsuRepository).findAllByOrganization(testOrg, search, pageable);
        verify(rsuMapper, never()).toDto(any());
    }

    // ==================== GET ALLOWED SELECTIONS TESTS ====================

    @Test
    void testGetAllowedSelections_Success() {

        List<String> primaryRoutes = Arrays.asList("I-25", "I-70", "US-36");

        List<RsuRepository.RsuModelProjection> rsuModels = Arrays.asList(
                createRsuModelProjection("Commsignia", "ITS-RS4-M"),
                createRsuModelProjection("Yunex", "RSU-2X"));

        List<String> sshCredentials = Arrays.asList("ssh-group-1", "ssh-group-2");
        List<String> snmpCredentials = Arrays.asList("snmp-group-1", "snmp-group-2");
        List<String> snmpVersions = List.of("NTCIP 1218");

        when(rsuRepository.findAllPrimaryRoutes()).thenReturn(primaryRoutes);
        when(rsuRepository.findAllRsuModels()).thenReturn(rsuModels);
        when(rsuCredentialRepository.findAllNicknames()).thenReturn(sshCredentials);
        when(snmpCredentialRepository.findAllNicknames()).thenReturn(snmpCredentials);
        when(snmpProtocolRepository.findNtcip1218Nicknames()).thenReturn(snmpVersions);

        ModifyRsuAllowedSelections result = rsuManagementService.getAllowedSelections(List.of(testOrg, testOrg2));

        assertNotNull(result);

        assertEquals(3, result.getPrimaryRoutes().size());
        assertTrue(result.getPrimaryRoutes().contains("I-25"));

        assertEquals(2, result.getRsuModels().size());
        assertTrue(result.getRsuModels().contains("Commsignia ITS-RS4-M"));
        assertTrue(result.getRsuModels().contains("Yunex RSU-2X"));

        assertEquals(2, result.getSshCredentialGroups().size());
        assertTrue(result.getSshCredentialGroups().contains("ssh-group-1"));

        assertEquals(2, result.getSnmpCredentialGroups().size());
        assertTrue(result.getSnmpCredentialGroups().contains("snmp-group-1"));

        assertEquals(List.of("NTCIP 1218"), result.getSnmpVersionGroups());

        assertEquals(2, result.getOrganizations().size());
        assertTrue(result.getOrganizations().contains(1));
        assertTrue(result.getOrganizations().contains(2));

        verify(rsuRepository).findAllPrimaryRoutes();
        verify(rsuRepository).findAllRsuModels();
        verify(rsuCredentialRepository).findAllNicknames();
        verify(snmpCredentialRepository).findAllNicknames();
        verify(snmpProtocolRepository).findNtcip1218Nicknames();
    }

    @Test
    void testGetAllowedSelections_EmptyResults() {

        when(rsuRepository.findAllPrimaryRoutes()).thenReturn(List.of());
        when(rsuRepository.findAllRsuModels()).thenReturn(List.of());
        when(rsuCredentialRepository.findAllNicknames()).thenReturn(List.of());
        when(snmpCredentialRepository.findAllNicknames()).thenReturn(List.of());
        when(snmpProtocolRepository.findNtcip1218Nicknames()).thenReturn(List.of());

        ModifyRsuAllowedSelections result = rsuManagementService.getAllowedSelections(List.of());

        assertNotNull(result);
        assertTrue(result.getPrimaryRoutes().isEmpty());
        assertTrue(result.getRsuModels().isEmpty());
        assertTrue(result.getSshCredentialGroups().isEmpty());
        assertTrue(result.getSnmpCredentialGroups().isEmpty());
        assertTrue(result.getSnmpVersionGroups().isEmpty());
        assertTrue(result.getOrganizations().isEmpty());
    }

    // ==================== CREATE RSU TESTS ====================

    @Test
    void testCreateRsu_SavesRsuAndRelationships() throws UnknownHostException {
        String ipAddress = "192.168.1.100";
        InetAddress inetAddress = InetAddress.getByName(ipAddress);
        RsuInfoDto rsuInfoDto = new RsuInfoDto(
                1,
                ipAddress,
                new SimplePosition(39.7392, -105.0844),
                123.4,
                "I-25",
                "RSU123",
                "SCMS123",
                "Yunex RSU-2X",
                "ssh-group",
                "snmp-group",
                "v3",
                List.of(1, 2),
                Boolean.TRUE,
                Boolean.FALSE,
                null,
                null);

        Rsu rsu = new Rsu();
        rsu.setIpv4Address(inetAddress);
        RsuModel model = new RsuModel();
        RsuCredential sshCredential = new RsuCredential();
        SnmpCredential snmpCredential = new SnmpCredential();
        SnmpProtocol snmpProtocol = new SnmpProtocol();
        snmpProtocol.setProtocolCode("1218");
        model.setId(1);
        var firmware = installedImage(1, true);
        firmware.setId(1);

        when(rsuMapper.toEntity(rsuInfoDto)).thenReturn(rsu);
        when(firmwareImages.findById(1)).thenReturn(Optional.of(firmware));
        when(rsuModelRepository.findByNameAndManufacturerName("RSU-2X", "Yunex"))
                .thenReturn(Optional.of(model));
        when(rsuCredentialRepository.findByNickname("ssh-group")).thenReturn(Optional.of(sshCredential));
        when(snmpCredentialRepository.findByNickname("snmp-group")).thenReturn(Optional.of(snmpCredential));
        when(snmpProtocolRepository.findByNickname("v3")).thenReturn(Optional.of(snmpProtocol));
        when(rsuRepository.findByIpv4Address(inetAddress)).thenReturn(null);
        when(rsuRepository.save(rsu)).thenReturn(rsu);

        Rsu result = rsuManagementService.createRsu(rsuInfoDto, List.of(testOrg, testOrg2));

        assertEquals(rsu, result);
        assertEquals(model, rsu.getModel());
        assertEquals(sshCredential, rsu.getCredential());
        assertEquals(snmpCredential, rsu.getSnmpCredential());
        assertEquals(snmpProtocol, rsu.getSnmpProtocol());
        verify(rsuRepository).save(rsu);
        verify(rsuOptionRepository).save(any(RsuOption.class));
        verify(rsuOrganizationRepository).saveAll(anyList());
    }

    // ==================== DELETE RSU TESTS ====================

    @Test
    void testDeleteRsuByIpv4Address_RemovesRelatedRecordsAndRsu() throws UnknownHostException {
        String ipAddress = "192.168.1.100";
        InetAddress inetAddress = InetAddress.getByName(ipAddress);
        when(rsuRepository.lockAllForDeletion(ipAddress)).thenReturn(List.of(ipAddress));

        rsuManagementService.deleteRsuByIpv4Address(ipAddress);

        var deletion = inOrder(rsuRepository, pingRepository);
        deletion.verify(rsuRepository).lockAllForDeletion(ipAddress);
        deletion.verify(pingRepository).removePingByIpv4Address(inetAddress);
        verify(rsuOrganizationRepository).removeRsuOrganizationByIpv4Address(inetAddress);
        verify(scmsHealthRepository).removeScmsHealthByIpv4Address(inetAddress);
        verify(rsuHealthRepository).removeRsuHealthByIpv4Address(inetAddress);
        deletion.verify(rsuRepository).removeRsuByIpv4Address(inetAddress);
    }

    @Test
    void testDeleteMultipleRsusByIpv4Address_RemovesRelatedRecordsAndRsus() throws UnknownHostException {
        List<String> ipAddresses = List.of("192.168.1.100", "192.168.1.101");
        List<InetAddress> inetAddresses = List.of(
                InetAddress.getByName(ipAddresses.get(0)),
                InetAddress.getByName(ipAddresses.get(1)));
        String addressesToLock = String.join(",", ipAddresses);
        when(rsuRepository.lockAllForDeletion(addressesToLock)).thenReturn(ipAddresses);

        rsuManagementService.deleteMultipleRsusByIpv4Address(ipAddresses);

        var deletion = inOrder(rsuRepository, pingRepository);
        deletion.verify(rsuRepository).lockAllForDeletion(addressesToLock);
        deletion.verify(pingRepository).removeMultiplePingsByIpv4Address(inetAddresses);
        verify(rsuOrganizationRepository).removeMultipleRsuOrganizationsByIpv4Address(inetAddresses);
        verify(scmsHealthRepository).removeMultipleScmsHealthByIpv4Address(inetAddresses);
        verify(rsuHealthRepository).removeMultipleRsuHealthByIpv4Address(inetAddresses);
        deletion.verify(rsuRepository).removeByIpv4AddressIn(inetAddresses);
    }

    // ==================== MODIFY RSU TESTS ====================

    @Test
    void testModifyRsu_Success() throws UnknownHostException {
        String rsuIp = "192.168.1.100";
        InetAddress inetAddress = RsuManagementService.toIpv4Address(rsuIp);

        RsuPatch patch = new RsuPatch();
        patch.setMilepost(150.0);
        patch.setPrimaryRoute("I-70");

        Rsu existingRsu = new Rsu();
        existingRsu.setIpv4Address(inetAddress);
        existingRsu.setMilepost(123.4);
        existingRsu.setPrimaryRoute("I-25");
        existingRsu.setRsuOrganizations(new HashSet<>());

        RsuInfoDto expectedDto = new RsuInfoDto(
                null,
                rsuIp,
                new SimplePosition(39.7392, -105.0844),
                150.0,
                "I-70",
                "RSU123",
                "SCMS123",
                "Model X",
                "ssh-group",
                "snmp-group",
                "v3",
                Arrays.asList(1),
                Boolean.TRUE,
                Boolean.TRUE,
                null,
                null);

        when(rsuRepository.findByIpv4Address(inetAddress)).thenReturn(existingRsu);
        doNothing().when(rsuPatchMapper).updateRsuFromPatch(patch, existingRsu);
        when(rsuRepository.save(existingRsu)).thenReturn(existingRsu);
        when(rsuMapper.toDto(existingRsu)).thenReturn(expectedDto);

        RsuInfoDto result = rsuManagementService.modifyRsu(rsuIp, patch, List.of(testOrg));

        assertNotNull(result);
        assertEquals(150.0, result.getMilepost());
        assertEquals("I-70", result.getPrimaryRoute());
        verify(rsuRepository).findByIpv4Address(inetAddress);
        verify(rsuPatchMapper).updateRsuFromPatch(patch, existingRsu);
        verify(rsuRepository).save(existingRsu);
        verify(rsuMapper).toDto(existingRsu);
    }

    @Test
    void testModifyRsu_WithModelUpdate() throws UnknownHostException {
        String rsuIp = "192.168.1.100";
        InetAddress inetAddress = RsuManagementService.toIpv4Address(rsuIp);

        RsuPatch patch = new RsuPatch();
        patch.setModel("Yunex RSU-2X");

        Rsu existingRsu = new Rsu();
        existingRsu.setIpv4Address(inetAddress);
        existingRsu.setRsuOrganizations(new HashSet<>());

        RsuModel newModel = new RsuModel();
        newModel.setName("RSU-2X");

        when(rsuRepository.findByIpv4Address(inetAddress)).thenReturn(existingRsu);
        when(rsuModelRepository.findByNameAndManufacturerName("RSU-2X", "Yunex"))
                .thenReturn(Optional.of(newModel));
        when(rsuRepository.save(existingRsu)).thenReturn(existingRsu);
        when(rsuMapper.toDto(existingRsu)).thenReturn(null);

        rsuManagementService.modifyRsu(rsuIp, patch, List.of(testOrg));

        verify(rsuModelRepository).findByNameAndManufacturerName("RSU-2X", "Yunex");
        verify(rsuRepository).save(existingRsu);
    }

    @Test
    void testModifyRsu_WithCredentialUpdates() throws UnknownHostException {
        String rsuIp = "192.168.1.100";
        InetAddress inetAddress = RsuManagementService.toIpv4Address(rsuIp);

        RsuPatch patch = new RsuPatch();
        patch.setSshCredentialGroup("ssh-group-new");
        patch.setSnmpCredentialGroup("snmp-group-new");
        patch.setSnmpVersionGroup("v3");

        Rsu existingRsu = new Rsu();
        existingRsu.setIpv4Address(inetAddress);
        existingRsu.setRsuOrganizations(new HashSet<>());

        RsuCredential sshCred = new RsuCredential();
        SnmpCredential snmpCred = new SnmpCredential();
        SnmpProtocol snmpProtocol = new SnmpProtocol();
        snmpProtocol.setProtocolCode("1218");

        when(rsuRepository.findByIpv4Address(inetAddress)).thenReturn(existingRsu);
        when(rsuCredentialRepository.findByNickname("ssh-group-new")).thenReturn(Optional.of(sshCred));
        when(snmpCredentialRepository.findByNickname("snmp-group-new")).thenReturn(Optional.of(snmpCred));
        when(snmpProtocolRepository.findByNickname("v3")).thenReturn(Optional.of(snmpProtocol));
        when(rsuRepository.save(existingRsu)).thenReturn(existingRsu);
        when(rsuMapper.toDto(existingRsu)).thenReturn(null);

        rsuManagementService.modifyRsu(rsuIp, patch, List.of(testOrg));

        verify(rsuCredentialRepository).findByNickname("ssh-group-new");
        verify(snmpCredentialRepository).findByNickname("snmp-group-new");
        verify(snmpProtocolRepository).findByNickname("v3");
    }

    @Test
    void testModifyRsu_RsuNotFound() throws UnknownHostException {
        String rsuIp = "192.168.1.123";
        InetAddress inetAddress = RsuManagementService.toIpv4Address(rsuIp);
        RsuPatch patch = new RsuPatch();

        when(rsuRepository.findByIpv4Address(inetAddress)).thenReturn(null);

        ResponseStatusException exception = assertThrows(
                ResponseStatusException.class,
                () -> rsuManagementService.modifyRsu(rsuIp, patch, List.of(testOrg)));

        assertTrue(exception.getMessage().contains("RSU not found"));
        verify(rsuRepository, never()).save(any());
    }

    @Test
    void testModifyRsu_InvalidIpAddress() {
        String invalidIp = "invalid-ip";
        RsuPatch patch = new RsuPatch();

        IllegalArgumentException exception = assertThrows(
                IllegalArgumentException.class,
                () -> rsuManagementService.modifyRsu(invalidIp, patch, List.of(testOrg)));

        assertTrue(exception.getMessage().equals("Invalid IP address, should be like #.#.#.#, but was " + invalidIp));
        verify(rsuRepository, never()).save(any());
    }

    @Test
    void testModifyRsu_ModelNotFound() throws UnknownHostException {
        String rsuIp = "192.168.1.100";
        InetAddress inetAddress = RsuManagementService.toIpv4Address(rsuIp);

        RsuPatch patch = new RsuPatch();
        patch.setModel("Unknown Model");

        Rsu existingRsu = new Rsu();
        existingRsu.setRsuOrganizations(new HashSet<>());

        when(rsuRepository.findByIpv4Address(inetAddress)).thenReturn(existingRsu);
        when(rsuModelRepository.findByNameAndManufacturerName(anyString(), anyString()))
                .thenReturn(Optional.empty());

        ResponseStatusException exception = assertThrows(
                ResponseStatusException.class,
                () -> rsuManagementService.modifyRsu(rsuIp, patch, List.of(testOrg)));

        assertTrue(exception.getMessage().contains("Model not found"));
    }

    @Test
    void testModifyRsu_InvalidModelFormat() throws UnknownHostException {
        String rsuIp = "192.168.1.100";
        InetAddress inetAddress = RsuManagementService.toIpv4Address(rsuIp);

        RsuPatch patch = new RsuPatch();
        patch.setModel("InvalidFormat");

        Rsu existingRsu = new Rsu();
        existingRsu.setRsuOrganizations(new HashSet<>());

        when(rsuRepository.findByIpv4Address(inetAddress)).thenReturn(existingRsu);

        ResponseStatusException exception = assertThrows(
                ResponseStatusException.class,
                () -> rsuManagementService.modifyRsu(rsuIp, patch, List.of(testOrg)));

        assertTrue(exception.getMessage().contains("Invalid model format"));
    }

    @Test
    void testModifyRsu_IpChangedWithConflict() {
        String rsuIp = "192.168.1.100";

        RsuPatch patch = new RsuPatch();
        patch.setIpv4Address("192.168.1.101");

        Rsu existingRsu = new Rsu();
        existingRsu.setRsuOrganizations(new HashSet<>());
        existingRsu.setIpv4Address(RsuManagementService.toIpv4Address("192.168.1.100"));

        Rsu conflictingRsu = new Rsu();
        conflictingRsu.setRsuOrganizations(new HashSet<>());
        conflictingRsu.setIpv4Address(RsuManagementService.toIpv4Address("192.168.1.101"));

        when(rsuRepository.findByIpv4Address(any())).thenReturn(existingRsu, conflictingRsu);

        ResponseStatusException exception = assertThrows(
                ResponseStatusException.class,
                () -> rsuManagementService.modifyRsu(rsuIp, patch, List.of(testOrg)));

        assertTrue(exception.getMessage().contains("RSU with IP 192.168.1.101 already exists"));
    }

    // ==================== HANDLE ORGANIZATION CHANGES TESTS ====================

    @Test
    void testHandleOrganizationChanges_AddOrganizations_Success() throws UnknownHostException {
        String rsuIp = "192.168.1.100";
        InetAddress inetAddress = RsuManagementService.toIpv4Address(rsuIp);

        RsuPatch patch = new RsuPatch();
        patch.setOrganizationsToAdd(Arrays.asList(1, 2));

        Rsu existingRsu = new Rsu();
        existingRsu.setIpv4Address(inetAddress);
        existingRsu.setRsuOrganizations(new HashSet<>());

        List<Organization> authorizedOrgs = Arrays.asList(testOrg, testOrg2, testOrg3);

        when(rsuRepository.findByIpv4Address(inetAddress)).thenReturn(existingRsu);
        when(rsuRepository.save(existingRsu)).thenReturn(existingRsu);
        when(rsuMapper.toDto(existingRsu)).thenReturn(null);

        rsuManagementService.modifyRsu(rsuIp, patch, authorizedOrgs);

        verify(rsuOrganizationRepository, times(2)).save(any(RsuOrganization.class));
    }

    @Test
    void testHandleOrganizationChanges_AddOrganizations_AlreadyExists() throws UnknownHostException {
        String rsuIp = "192.168.1.100";
        InetAddress inetAddress = RsuManagementService.toIpv4Address(rsuIp);

        RsuPatch patch = new RsuPatch();
        patch.setOrganizationsToAdd(Arrays.asList(1));

        Rsu existingRsu = new Rsu();
        existingRsu.setIpv4Address(inetAddress);
        existingRsu.setRsuOrganizations(Set.of(new RsuOrganization() {
            {
                setRsu(existingRsu);
                setOrganization(testOrg);
            }
        }));

        List<Organization> authorizedOrgs = Arrays.asList(testOrg);

        when(rsuRepository.findByIpv4Address(inetAddress)).thenReturn(existingRsu);

        rsuManagementService.modifyRsu(rsuIp, patch, authorizedOrgs);
        verify(rsuOrganizationRepository, times(1)).save(any());
        verify(rsuOrganizationRepository, never()).delete(any());
    }

    @Test
    void testHandleOrganizationChanges_AddOrganizations_Unauthorized() throws UnknownHostException {
        String rsuIp = "192.168.1.100";
        InetAddress inetAddress = RsuManagementService.toIpv4Address(rsuIp);

        RsuPatch patch = new RsuPatch();
        patch.setOrganizationsToAdd(Arrays.asList(9));

        Rsu existingRsu = new Rsu();
        existingRsu.setIpv4Address(inetAddress);
        existingRsu.setRsuOrganizations(new HashSet<>());

        List<Organization> authorizedOrgs = Arrays.asList(testOrg, testOrg2);

        when(rsuRepository.findByIpv4Address(inetAddress)).thenReturn(existingRsu);

        AccessDeniedException exception = assertThrows(
                        AccessDeniedException.class,
                () -> rsuManagementService.modifyRsu(rsuIp, patch, authorizedOrgs));

        assertTrue(
                exception.getMessage().contains("User does not have permission to add RSU to organization(s): 9"));
        verify(rsuOrganizationRepository, never()).save(any(RsuOrganization.class));
    }

    @Test
    void testHandleOrganizationChanges_RemoveOrganizations_Success() throws UnknownHostException {
        String rsuIp = "192.168.1.100";
        InetAddress inetAddress = RsuManagementService.toIpv4Address(rsuIp);

        RsuPatch patch = new RsuPatch();
        patch.setOrganizationsToRemove(List.of(1, 2));

        Rsu existingRsu = new Rsu();
        existingRsu.setIpv4Address(inetAddress);
        existingRsu.setRsuOrganizations(new HashSet<>());

        RsuOrganization rsuOrg1 = new RsuOrganization();
        rsuOrg1.setRsu(existingRsu);
        rsuOrg1.setOrganization(testOrg);

        RsuOrganization rsuOrg2 = new RsuOrganization();
        rsuOrg2.setRsu(existingRsu);
        rsuOrg2.setOrganization(testOrg2);

        List<Organization> authorizedOrgs = Arrays.asList(testOrg, testOrg2, testOrg3);

        when(rsuRepository.findByIpv4Address(inetAddress)).thenReturn(existingRsu);
        when(rsuOrganizationRepository.findByRsuIpv4AddressAndOrganization(inetAddress, testOrg))
                .thenReturn(Optional.of(rsuOrg1));
        when(rsuOrganizationRepository.findByRsuIpv4AddressAndOrganization(inetAddress, testOrg2))
                .thenReturn(Optional.of(rsuOrg2));
        when(rsuRepository.save(existingRsu)).thenReturn(existingRsu);
        when(rsuMapper.toDto(existingRsu)).thenReturn(null);

        rsuManagementService.modifyRsu(rsuIp, patch, authorizedOrgs);

        verify(rsuOrganizationRepository).delete(rsuOrg1);
        verify(rsuOrganizationRepository).delete(rsuOrg2);
    }

    @Test
    void testHandleOrganizationChanges_RemoveOrganizations_NotFound() throws UnknownHostException {
        String rsuIp = "192.168.1.100";
        InetAddress inetAddress = RsuManagementService.toIpv4Address(rsuIp);

        RsuPatch patch = new RsuPatch();
        patch.setOrganizationsToRemove(List.of(1));

        Rsu existingRsu = new Rsu();
        existingRsu.setIpv4Address(inetAddress);
        existingRsu.setRsuOrganizations(new HashSet<>());

        List<Organization> authorizedOrgs = Arrays.asList(testOrg);

        when(rsuRepository.findByIpv4Address(inetAddress)).thenReturn(existingRsu);
        when(rsuOrganizationRepository.findByRsuIpv4AddressAndOrganization(inetAddress, testOrg))
                .thenReturn(Optional.empty());
        when(rsuRepository.save(existingRsu)).thenReturn(existingRsu);
        when(rsuMapper.toDto(existingRsu)).thenReturn(null);

        rsuManagementService.modifyRsu(rsuIp, patch, authorizedOrgs);

        verify(rsuOrganizationRepository, never()).delete(any(RsuOrganization.class));
    }

    @Test
    void testHandleOrganizationChanges_RemoveOrganizations_Unauthorized() throws UnknownHostException {
        String rsuIp = "192.168.1.100";
        InetAddress inetAddress = RsuManagementService.toIpv4Address(rsuIp);

        RsuPatch patch = new RsuPatch();
        patch.setOrganizationsToRemove(Arrays.asList(3));

        Rsu existingRsu = new Rsu();
        existingRsu.setIpv4Address(inetAddress);
        existingRsu.setRsuOrganizations(new HashSet<>());

        List<Organization> authorizedOrgs = Arrays.asList(testOrg, testOrg2);

        when(rsuRepository.findByIpv4Address(inetAddress)).thenReturn(existingRsu);

        AccessDeniedException exception = assertThrows(
                AccessDeniedException.class,
                () -> rsuManagementService.modifyRsu(rsuIp, patch, authorizedOrgs));

        assertTrue(
                exception.getMessage()
                        .contains("User does not have permission to remove RSU from organization(s): 3"));
        verify(rsuOrganizationRepository, never()).delete(any(RsuOrganization.class));
    }

    @Test
    void testHandleOrganizationChanges_AddAndRemoveOrganizations() throws UnknownHostException {
        String rsuIp = "192.168.1.100";
        InetAddress inetAddress = RsuManagementService.toIpv4Address(rsuIp);

        RsuPatch patch = new RsuPatch();
        patch.setOrganizationsToAdd(Arrays.asList(1));
        patch.setOrganizationsToRemove(Arrays.asList(2));

        Rsu existingRsu = new Rsu();
        existingRsu.setIpv4Address(inetAddress);

        RsuOrganization rsuOrgToRemove = new RsuOrganization();
        rsuOrgToRemove.setRsu(existingRsu);
        rsuOrgToRemove.setOrganization(testOrg2);

        existingRsu.setRsuOrganizations(Set.of(rsuOrgToRemove));

        List<Organization> authorizedOrgs = Arrays.asList(testOrg, testOrg2);

        when(rsuRepository.findByIpv4Address(inetAddress)).thenReturn(existingRsu);
        when(rsuRepository.save(existingRsu)).thenReturn(existingRsu);
        when(rsuMapper.toDto(existingRsu)).thenReturn(null);
        when(rsuOrganizationRepository.findByRsuIpv4AddressAndOrganization(inetAddress, testOrg2))
                .thenReturn(Optional.of(rsuOrgToRemove));

        rsuManagementService.modifyRsu(rsuIp, patch, authorizedOrgs);

        verify(rsuOrganizationRepository).save(any(RsuOrganization.class));
        verify(rsuOrganizationRepository).delete(rsuOrgToRemove);
    }

    @Test
    void testHandleOrganizationChanges_AddMultipleOrganizations_PartiallyUnauthorized() throws UnknownHostException {
        String rsuIp = "192.168.1.100";
        InetAddress inetAddress = RsuManagementService.toIpv4Address(rsuIp);

        RsuPatch patch = new RsuPatch();
        patch.setOrganizationsToAdd(Arrays.asList(1, 8, 9));

        Rsu existingRsu = new Rsu();
        existingRsu.setIpv4Address(inetAddress);
        existingRsu.setRsuOrganizations(new HashSet<>());

        List<Organization> authorizedOrgs = Arrays.asList(testOrg);

        when(rsuRepository.findByIpv4Address(inetAddress)).thenReturn(existingRsu);

        AccessDeniedException ex = assertThrows(AccessDeniedException.class,
                () -> rsuManagementService.modifyRsu(rsuIp, patch, authorizedOrgs));
        assertTrue(ex.getMessage().contains("8"));

        verify(rsuOrganizationRepository, never()).saveAll(anyList());
        verify(rsuOrganizationRepository, never()).deleteAll(anyList());
    }

    @Test
    void testHandleOrganizationChanges_RemoveMultipleOrganizations_PartiallyUnauthorized() throws UnknownHostException {
        String rsuIp = "192.168.1.100";
        InetAddress inetAddress = RsuManagementService.toIpv4Address(rsuIp);

        RsuPatch patch = new RsuPatch();
        patch.setOrganizationsToRemove(Arrays.asList(1, 2));

        Rsu existingRsu = new Rsu();
        existingRsu.setIpv4Address(inetAddress);
        existingRsu.setRsuOrganizations(new HashSet<>());

        List<Organization> authorizedOrgs = Arrays.asList(testOrg);

        when(rsuRepository.findByIpv4Address(inetAddress)).thenReturn(existingRsu);

        AccessDeniedException exception = assertThrows(
                AccessDeniedException.class,
                () -> rsuManagementService.modifyRsu(rsuIp, patch, authorizedOrgs));

        assertTrue(exception.getMessage().contains("2"));
        verify(rsuOrganizationRepository, never()).delete(any(RsuOrganization.class));
    }

    @Test
    void testHandleOrganizationChanges_NoOrganizationChanges() throws UnknownHostException {
        String rsuIp = "192.168.1.100";
        InetAddress inetAddress = RsuManagementService.toIpv4Address(rsuIp);

        RsuPatch patch = new RsuPatch();
        // No organization changes

        Rsu existingRsu = new Rsu();
        existingRsu.setIpv4Address(inetAddress);
        existingRsu.setRsuOrganizations(new HashSet<>());

        when(rsuRepository.findByIpv4Address(inetAddress)).thenReturn(existingRsu);
        when(rsuRepository.save(existingRsu)).thenReturn(existingRsu);
        when(rsuMapper.toDto(existingRsu)).thenReturn(null);

        rsuManagementService.modifyRsu(rsuIp, patch, List.of());

        verify(rsuOrganizationRepository, never()).save(any(RsuOrganization.class));
        verify(rsuOrganizationRepository, never()).delete(any(RsuOrganization.class));
    }

    @Test
    void testHandleOrganizationChanges_EmptyAddList() throws UnknownHostException {
        String rsuIp = "192.168.1.100";
        InetAddress inetAddress = RsuManagementService.toIpv4Address(rsuIp);

        RsuPatch patch = new RsuPatch();
        patch.setOrganizationsToAdd(List.of());

        Rsu existingRsu = new Rsu();
        existingRsu.setIpv4Address(inetAddress);
        existingRsu.setRsuOrganizations(new HashSet<>());

        when(rsuRepository.findByIpv4Address(inetAddress)).thenReturn(existingRsu);
        when(rsuRepository.save(existingRsu)).thenReturn(existingRsu);
        when(rsuMapper.toDto(existingRsu)).thenReturn(null);

        rsuManagementService.modifyRsu(rsuIp, patch, List.of());

        verify(rsuOrganizationRepository, never()).save(any(RsuOrganization.class));
    }

    @Test
    void testHandleOrganizationChanges_EmptyRemoveList() throws UnknownHostException {
        String rsuIp = "192.168.1.100";
        InetAddress inetAddress = RsuManagementService.toIpv4Address(rsuIp);

        RsuPatch patch = new RsuPatch();
        patch.setOrganizationsToRemove(List.of());

        Rsu existingRsu = new Rsu();
        existingRsu.setIpv4Address(inetAddress);
        existingRsu.setRsuOrganizations(new HashSet<>());

        when(rsuRepository.findByIpv4Address(inetAddress)).thenReturn(existingRsu);
        when(rsuRepository.save(existingRsu)).thenReturn(existingRsu);
        when(rsuMapper.toDto(existingRsu)).thenReturn(null);

        rsuManagementService.modifyRsu(rsuIp, patch, List.of());

        verify(rsuOrganizationRepository, never()).delete(any(RsuOrganization.class));
    }

    // ==================== HELPER METHODS ====================

    @Test
    void testToIpv4Address_ValidAddresses() {
        assertEquals("192.168.1.100", RsuManagementService.toIpv4Address("192.168.1.100").getHostAddress());
        assertEquals("255.255.255.255", RsuManagementService.toIpv4Address("255.255.255.255").getHostAddress());
    }

    @Test
    void testToIpv4Address_InvalidFormat() {
        for (String invalidIp : List.of("invalid-ip", "192.168.1", "192.168.1.100 ", "2001:db8::1")) {
            IllegalArgumentException exception = assertThrows(
                    IllegalArgumentException.class,
                    () -> RsuManagementService.toIpv4Address(invalidIp));

            assertEquals("Invalid IP address, should be like #.#.#.#, but was " + invalidIp, exception.getMessage());
            assertNull(exception.getCause());
        }
    }

    @Test
    void testToIpv4Address_InvalidIpv4Octet() {
        IllegalArgumentException exception = assertThrows(
                IllegalArgumentException.class,
                () -> RsuManagementService.toIpv4Address("999.1.1.1"));

        assertEquals("Invalid IP address, should be like #.#.#.#, but was 999.1.1.1", exception.getMessage());
    }

    private RsuRepository.RsuModelProjection createRsuModelProjection(String manufacturer, String model) {
        return new RsuRepository.RsuModelProjection() {
            @Override
            public String getManufacturer() {
                return manufacturer;
            }

            @Override
            public String getModel() {
                return model;
            }
        };
    }
}

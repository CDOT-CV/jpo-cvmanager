package us.dot.its.jpo.ode.api.repositories;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.locationtech.jts.geom.Coordinate;
import org.locationtech.jts.geom.GeometryFactory;
import org.locationtech.jts.geom.Point;
import org.locationtech.jts.geom.PrecisionModel;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.JpaSort;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

import us.dot.its.jpo.ode.api.TestcontainersConfiguration;
import us.dot.its.jpo.ode.api.models.postgres.tables.Intersection;
import us.dot.its.jpo.ode.api.models.postgres.tables.IntersectionOrganization;
import us.dot.its.jpo.ode.api.models.postgres.tables.Organization;

@SpringBootTest
@ActiveProfiles("integration-test")
@Import(TestcontainersConfiguration.class)
@Transactional
class IntersectionRepositoryPagingTest {

    private static final String NUMERIC_INTERSECTION_NUMBER_SORT = "CAST(i.intersectionNumber AS integer)";

    @Autowired
    private IntersectionRepository intersectionRepository;

    @Autowired
    private IntersectionOrganizationRepository intersectionOrganizationRepository;

    @Autowired
    private OrganizationRepository organizationRepository;

    @Test
    void intersectionNumberSortUsesNumericOrderAcrossPageBoundaries() {
        Organization organization = new Organization();
        organization.setName("Intersection sort test " + UUID.randomUUID());
        organization = organizationRepository.saveAndFlush(organization);

        Map<Integer, String> intersectionNumbersById = new HashMap<>();
        for (String intersectionNumber : List.of("10", "100", "2")) {
            Intersection intersection = new Intersection();
            intersection.setIntersectionNumber(intersectionNumber);
            intersection.setIntersectionName("Shared");
            intersection.setRefPt(point());
            intersection = intersectionRepository.saveAndFlush(intersection);
            intersectionNumbersById.put(intersection.getId(), intersectionNumber);

            IntersectionOrganization association = new IntersectionOrganization();
            association.setIntersection(intersection);
            association.setOrganization(organization);
            intersectionOrganizationRepository.saveAndFlush(association);
        }

        Sort numericSort = JpaSort.unsafe(Sort.Direction.ASC, NUMERIC_INTERSECTION_NUMBER_SORT);
        Page<Integer> firstPage = intersectionRepository.findPageIdsByOrganizationAndSearch(
                organization, "", PageRequest.of(0, 2, numericSort));
        Page<Integer> secondPage = intersectionRepository.findPageIdsByOrganizationAndSearch(
                organization, "", PageRequest.of(1, 2, numericSort));

        assertEquals(List.of("2", "10"), intersectionNumbers(firstPage.getContent(), intersectionNumbersById));
        assertEquals(List.of("100"), intersectionNumbers(secondPage.getContent(), intersectionNumbersById));

        Sort tiedNames = Sort.by("intersectionName", "id");
        List<Integer> ids = intersectionNumbersById.keySet().stream().sorted().toList();
        assertEquals(ids.subList(0, 2), intersectionRepository.findPageIdsByOrganizationAndSearch(
                organization, "", PageRequest.of(0, 2, tiedNames)).getContent());
        assertEquals(ids.subList(2, 3), intersectionRepository.findPageIdsByOrganizationAndSearch(
                organization, "", PageRequest.of(1, 2, tiedNames)).getContent());
    }

    private static Point point() {
        return new GeometryFactory(new PrecisionModel(), 4326).createPoint(new Coordinate(0, 0));
    }

    private static List<String> intersectionNumbers(List<Integer> ids, Map<Integer, String> numbersById) {
        return ids.stream().map(numbersById::get).toList();
    }
}

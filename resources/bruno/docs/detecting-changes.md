# Identify contract changes

For Intersection API use the same export as CI. With Docker running and the API's
Maven dependencies installed, run these commands from the repository root.

```sh
mvn -f services/intersection-api/api/pom.xml -Dtest=BrunoSpecTest test
python resources/bruno/scripts/check-diff.py resources/bruno/snapshots/intersection-api.json services/intersection-api/api/target/intersection-api.json
```

Exit 0 means matching operations, 1 indicates differences and 2 indicates invalid input.
Changes to Compose's `INTERSECTION_API_ROUTE_PREFIX` are deployment configuration
and do not count as contract changes. The checker ignores the OpenAPI `servers` URL,
where Spring records the prefix, and still reports changes to the operation paths in
`paths`. After changing the prefix, update `intersectionApiUrl` in the Bruno environment
and run the smoke checks against the new URL.
Investigate large removals for disabled features first.
Review controller, model, permission and test changes since the last snapshot commit.
Spec comparisons cannot detect all behavior changes. Check public endpoints and
non-HTTP handlers separately. The export skips Spring Data REST schema processing
and test-only advice controllers. Check the optional ASN.1 decoder manually.
GET /devices/rsus has two handlers distinguished by the rsu_ip query parameter.
OpenAPI combines them into one operation. STOMP broadcasts are outside HTTP coverage.

Mark affected rows pending in the service coverage page, including both sides of a rename.
[Update the requests](maintaining-requests.md) before replacing the snapshot.
Use the same two-file command for each additional service. For a running addon,
save its OpenAPI response outside snapshots and use that file as the candidate.

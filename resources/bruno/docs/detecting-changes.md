# Identify contract changes

Run the service from the branch under review with the same optional features as
the baseline. For Intersection API enable API, email, reports, WZDx and HAAS.
From resources/bruno, save a candidate outside the snapshot folder.

```sh
curl -fsS http://localhost:8089/v3/api-docs -o candidate.json
python scripts/check-diff.py snapshots/intersection-api.json candidate.json
```

Exit 0 means matching operations, 1 indicates differences and 2 indicates invalid input.
Investigate large removals for disabled features or a wrong base URL first.
Review controller, model, permission and test changes since the last snapshot commit.
Spec comparisons cannot detect all behavior changes. Check public endpoints and
non-HTTP handlers separately.

Mark affected rows pending in the service coverage page, including both sides of a rename.
[Update the requests](maintaining-requests.md) before replacing the snapshot.
Use the same two-file command for each additional service.

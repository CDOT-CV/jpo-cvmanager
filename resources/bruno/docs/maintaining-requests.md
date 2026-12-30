# Add or revise a request

1. Find the method and route in the controller. Read its validation annotations,
   DTOs and integration tests. Check permissions and any external side effects.
2. Copy a nearby request into the matching service and resource folder.
   Give it a unique descriptive name. Set the verb and base URL, fill in path
   values and required inputs, and disable optional parameters with a leading
   tilde. Use inline local examples and the correct content type.
3. Inherit collection auth unless the route is public. Tag only independent,
   read-only checks as smoke. Identify admin, device and destructive operations.
4. Assert the intended success status and response shape. For negative cases
   use a separate request with the exact expected error. Never broaden success
   assertions to accept authorization failures.
5. Run the individual file against local fixtures. Record the result or the
   missing prerequisite in the coverage table and link the file. Remove retired
   requests and update links for renamed routes.
6. Once reconciled, replace the service snapshot with the reviewed candidate,
   rerun the comparison and inspect the Git diff. Commit requests, coverage
   and snapshot together. Keep unrelated services unchanged.

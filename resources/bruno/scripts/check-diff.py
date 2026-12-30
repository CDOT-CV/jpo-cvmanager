"""Compare OpenAPI operations and referenced components, ignoring deployment base URLs."""
import argparse
import json
from pathlib import Path


def operations(path):
    spec = json.loads(path.read_text(encoding="utf-8-sig"))
    schemes = spec.get("components", {}).get("securitySchemes", {})
    result = {}
    # OpenAPI paths are relative to the server URL. A deployment prefix in
    # `servers` (such as INTERSECTION_API_ROUTE_PREFIX) leaves these paths intact.
    for route, item in spec["paths"].items():
        for verb, operation in item.items():
            if verb not in "get put post delete patch options head trace".split():
                continue
            refs = {}

            def visit(value):
                if isinstance(value, list):
                    for child in value:
                        visit(child)
                elif isinstance(value, dict):
                    ref = value.get("$ref", "")
                    if ref.startswith("#/") and ref not in refs:
                        target = spec
                        for key in ref[2:].split("/"):
                            target = target[key.replace("~1", "/").replace("~0", "~")]
                        refs[ref] = target
                        visit(target)
                    for child in value.values():
                        visit(child)

            security = operation.get("security", spec.get("security", []))
            # Security requirements name schemes directly, without a $ref.
            used_schemes = {
                name: schemes[name]
                for requirement in security
                for name in requirement
                if name in schemes
            }
            contract = [operation, item.get("parameters", []), security, used_schemes]
            visit(contract)
            result[f"{verb.upper()} {route}"] = (contract, refs)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("baseline", type=Path)
    parser.add_argument("candidate", type=Path)
    args = parser.parse_args()
    try:
        old, new = operations(args.baseline), operations(args.candidate)
    except (OSError, ValueError, KeyError, AttributeError, TypeError) as error:
        parser.error(str(error))
    for key in sorted(old.keys() | new.keys()):
        if old.get(key) != new.get(key):
            label = "Added" if key not in old else "Removed" if key not in new else "Modified"
            print(label, key)
    raise SystemExit(int(old != new))

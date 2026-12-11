"""Adds OBU firmware files in this server's local firmware folder to the CV Manager
catalog, so they can be published in CV Manager.

Run it inside the OBU OTA server container: python register_local_firmware.py
"""

import os
import sys
from common import pgquery
import commsignia_manifest
import firmware_catalog


def register(manufacturer_name: str) -> int:
    """Registers unpublished catalog entries and returns how many were added."""
    rows = pgquery.query_db(
        "SELECT manufacturer_id, name FROM public.manufacturers WHERE lower(name) = :name "
        "ORDER BY manufacturer_id LIMIT 1",
        {"name": manufacturer_name.lower()},
    )
    if not rows:
        raise LookupError(f"Manufacturer '{manufacturer_name}' does not exist in CV Manager")
    manufacturer_id, name = rows[0]
    registered = {
        row[0]
        for row in pgquery.query_db(
            "SELECT file_name FROM public.obu_firmware_images WHERE manufacturer = :manufacturer",
            {"manufacturer": manufacturer_id},
        )
    }

    added = 0
    for file_name in sorted(os.listdir(firmware_catalog.FIRMWARE_DIR)):
        path = os.path.join(firmware_catalog.FIRMWARE_DIR, file_name)
        info = commsignia_manifest.parse_firmware_name(file_name)
        if not os.path.isfile(path) or info is None or info.device_type != "OBU":
            print(f"Skipped {file_name}: not an OBU firmware file")
        elif os.path.getsize(path) == 0:
            print(f"Skipped {file_name}: the file is empty")
        elif file_name in registered:
            print(f"Skipped {file_name}: already in the catalog")
        else:
            _insert(manufacturer_id, name, file_name, info, os.path.getsize(path))
            print(f"Registered {file_name}")
            added += 1
    return added


def _insert(manufacturer_id, manufacturer_name, file_name, info, size):
    pgquery.write_db(
        "INSERT INTO public.obu_firmware_images (manufacturer, file_name, device_type, variant, release_version, "
        "writable_system_partition, secure_boot, storage_provider, storage_container, object_name, content_length) "
        "VALUES (:manufacturer, :file_name, :device_type, :variant, :release_version, :writable, :secure, "
        "'local', 'local', :object_name, :content_length) ON CONFLICT DO NOTHING",
        {
            "manufacturer": manufacturer_id,
            "file_name": file_name,
            "device_type": info.device_type,
            "variant": info.variant,
            "release_version": info.release,
            "writable": info.writable,
            "secure": info.secure,
            "object_name": f"ota/{manufacturer_name}/{file_name}",
            "content_length": size,
        },
    )


def main():
    try:
        added = register("Commsignia")
    except LookupError as e:
        sys.exit(str(e))
    print(f"{added} file(s) registered. Publish them in CV Manager to offer them to OBUs.")


if __name__ == "__main__":
    main()

"""The OBU firmware CV Manager published, and where its files are on this server.

Admins upload and publish OBU firmware in CV Manager, which records it in the
obu_firmware_images table. Only published OBU firmware is offered to OBUs.
"""

from dataclasses import dataclass
from datetime import datetime
import logging
import os
import re
import shutil
import threading
from common import gcs_utils, pgquery
import commsignia_manifest
import obu_ota_server_environment

# Holds the files of catalog entries with the "local" storage provider
FIRMWARE_DIR = "/firmwares"

LOCAL_PROVIDER = "local"
GCP_PROVIDER = "gcp"

# Cached cloud files are kept in folders named <obu_firmware_id>-<object version>
CACHE_FOLDER_NAME = re.compile(r"\d+-\d+")

# Serializes cache changes, so concurrent requests for a file download it once
cache_lock = threading.Lock()

PUBLISHED_FIRMWARE_QUERY = (
    "SELECT image.obu_firmware_id, image.file_name, image.storage_provider, image.storage_container, "
    "image.object_name, image.provider_object_version, image.content_length, image.registered_at "
    "FROM public.obu_firmware_images AS image "
    "JOIN public.manufacturers AS manufacturer ON manufacturer.manufacturer_id = image.manufacturer "
    "WHERE image.published AND image.device_type = 'OBU' AND lower(manufacturer.name) = :manufacturer "
)


@dataclass(frozen=True)
class CatalogEntry:
    obu_firmware_id: int
    file_name: str
    storage_provider: str
    storage_container: str
    object_name: str
    provider_object_version: str | None
    content_length: int | None
    registered_at: datetime

    @property
    def cache_folder(self) -> str:
        return f"{self.obu_firmware_id}-{self.provider_object_version}"


@dataclass(frozen=True)
class AvailableFirmware:
    file_name: str
    size: int
    uploaded_at: datetime


def get_published(manufacturer: str) -> list[CatalogEntry]:
    rows = pgquery.query_db(
        PUBLISHED_FIRMWARE_QUERY + "ORDER BY image.file_name",
        {"manufacturer": manufacturer.lower()},
    )
    return [CatalogEntry(*row) for row in rows]


def find_published(manufacturer: str, file_name: str) -> CatalogEntry | None:
    rows = pgquery.query_db(
        PUBLISHED_FIRMWARE_QUERY + "AND image.file_name = :file_name",
        {"manufacturer": manufacturer.lower(), "file_name": file_name},
    )
    return CatalogEntry(*rows[0]) if rows else None


def locate_file(entry: CatalogEntry) -> str | None:
    """Returns the path of a catalog entry's file, downloading a cloud file that is
    not cached yet, or None when the file does not exist."""
    # The name becomes part of a path. A valid name is a single path component.
    if not commsignia_manifest.is_valid_firmware_name(entry.file_name):
        logging.error(f"locate_file: '{entry.file_name}' is not a valid firmware name")
        return None
    if entry.storage_provider == LOCAL_PROVIDER:
        path = os.path.join(FIRMWARE_DIR, entry.file_name)
        return path if os.path.isfile(path) else None
    if entry.storage_provider == GCP_PROVIDER:
        return _locate_cloud_file(entry)
    logging.error(
        f"locate_file: Storage provider '{entry.storage_provider}' of '{entry.file_name}' is not supported"
    )
    return None


def _locate_cloud_file(entry: CatalogEntry) -> str | None:
    if not CACHE_FOLDER_NAME.fullmatch(entry.cache_folder):
        logging.error(f"locate_file: '{entry.file_name}' has no valid object version")
        return None
    folder = os.path.join(obu_ota_server_environment.FIRMWARE_CACHE_DIR, entry.cache_folder)
    path = os.path.join(folder, entry.file_name)
    if _is_cached(entry, path):
        return path

    with cache_lock:
        # Another request may have downloaded it while this one waited
        if _is_cached(entry, path):
            return path
        os.makedirs(folder, exist_ok=True)
        # The file gets its final name only once it is complete, so a partial
        # download is never served
        partial_path = path + ".part"
        try:
            # The recorded version is the one CV Manager verified, even if the object
            # was replaced since
            if not gcs_utils.download_gcp_object(
                entry.storage_container, entry.object_name, int(entry.provider_object_version), partial_path
            ):
                return None
            size = os.path.getsize(partial_path)
            if size != entry.content_length:
                raise OSError(
                    f"Downloaded {size} bytes of '{entry.file_name}' instead of {entry.content_length}"
                )
            os.replace(partial_path, path)
            return path
        finally:
            # A failed download does not keep its space, such as when the volume is full
            if os.path.exists(partial_path):
                os.remove(partial_path)


def _is_cached(entry: CatalogEntry, path: str) -> bool:
    return os.path.isfile(path) and os.path.getsize(path) == entry.content_length


def get_available(manufacturer: str) -> list[AvailableFirmware]:
    """Returns the published firmware whose file this server can serve.

    Cloud files are cached first, so an OBU never waits for a download from storage.
    Firmware whose file cannot be read is left out rather than failing the others.
    """
    entries = get_published(manufacturer)
    # Withdrawn releases free their cache space before their replacements are
    # downloaded, so the volume needs room for only the published files
    try:
        remove_stale_cache(manufacturer, entries)
    except Exception:
        logging.exception("get_available: Error removing cached firmware")

    available = []
    for entry in entries:
        try:
            path = locate_file(entry)
            if path is None:
                logging.error(
                    f"get_available: Published firmware '{entry.file_name}' has no available file"
                )
                continue
            # A local file has no verified upload, so its details are read from the file
            local = entry.storage_provider == LOCAL_PROVIDER
            available.append(
                (
                    entry,
                    AvailableFirmware(
                        entry.file_name,
                        os.path.getsize(path),
                        datetime.fromtimestamp(os.path.getmtime(path)).astimezone()
                        if local
                        else entry.registered_at,
                    ),
                )
            )
        except Exception:
            logging.exception(
                f"get_available: Error reading published firmware '{entry.file_name}'"
            )
    if not available:
        return []

    # Downloads can take minutes. Firmware withdrawn or replaced meanwhile is left
    # out, so the manifest does not link to a file that is no longer served.
    still_published = set(get_published(manufacturer))
    return [firmware for entry, firmware in available if entry in still_published]


def remove_stale_cache(manufacturer: str, entries: list[CatalogEntry]):
    """Removes cached files of firmware that is no longer published.

    A download that already opened a removed file finishes reading it, since the
    space is freed once the file is closed. A download that located the file but
    had not opened it yet gets a 404, like any firmware that is not published.
    """
    if not _stale_folders(entries):
        return
    with cache_lock:
        # Firmware may have been published since the entries were read
        for folder in _stale_folders(get_published(manufacturer)):
            logging.info(f"remove_stale_cache: Removing {folder}")
            shutil.rmtree(folder)


def _stale_folders(entries: list[CatalogEntry]) -> list[str]:
    cache_dir = obu_ota_server_environment.FIRMWARE_CACHE_DIR
    if not os.path.isdir(cache_dir):
        return []
    current = {entry.cache_folder for entry in entries}
    return [
        folder.path
        for folder in os.scandir(cache_dir)
        if folder.is_dir(follow_symlinks=False)
        and CACHE_FOLDER_NAME.fullmatch(folder.name)
        and folder.name not in current
    ]

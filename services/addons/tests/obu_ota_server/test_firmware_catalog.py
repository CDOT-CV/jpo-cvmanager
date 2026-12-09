from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from datetime import datetime, timezone
import os
import time
from unittest.mock import patch
import pytest
import firmware_catalog
from firmware_catalog import CatalogEntry

FIRMWARE_NAME = "ob4-generic-ro-secureboot-y20.48.2-b228647.tar.sig"
LOCAL_NAME = "ob4-generic-rw-y20.49.0-b230000.tar.sig"
CONTENT = b"firmware"
REGISTERED_AT = datetime(2026, 10, 15, 12, tzinfo=timezone.utc)

CLOUD = CatalogEntry(
    7, FIRMWARE_NAME, "gcp", "uploads", f"ota/Commsignia/{FIRMWARE_NAME}", "123", len(CONTENT), REGISTERED_AT
)
LOCAL = CatalogEntry(
    8, LOCAL_NAME, "local", "local", f"ota/Commsignia/{LOCAL_NAME}", None, None, REGISTERED_AT
)


def write(path, content=CONTENT):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(content)


@pytest.fixture
def dirs(tmp_path):
    local, cache = tmp_path / "firmwares", tmp_path / "firmwares" / ".cache"
    local.mkdir()
    with patch("firmware_catalog.FIRMWARE_DIR", str(local)), patch(
        "obu_ota_server_environment.FIRMWARE_CACHE_DIR", str(cache)
    ):
        yield local, cache


@pytest.fixture
def download():
    def save(bucket, object_name, generation, path):
        with open(path, "wb") as file:
            file.write(CONTENT)
        return True

    with patch("common.gcs_utils.download_gcp_object", side_effect=save) as mock:
        yield mock


@patch("firmware_catalog.pgquery.query_db")
def test_get_published(mock_query_db):
    row = (7, FIRMWARE_NAME, "gcp", "uploads", CLOUD.object_name, "123", len(CONTENT), REGISTERED_AT)
    mock_query_db.return_value = [row]

    assert firmware_catalog.get_published("Commsignia") == [CLOUD]

    query, params = mock_query_db.call_args[0]
    assert "image.published" in query
    assert "image.device_type = 'OBU'" in query
    assert params == {"manufacturer": "commsignia"}


@patch("firmware_catalog.pgquery.query_db", return_value=[])
def test_find_published_uses_bound_parameters(mock_query_db):
    assert firmware_catalog.find_published("Commsignia", "x' OR '1'='1") is None

    query, params = mock_query_db.call_args[0]
    assert "OR" not in query
    assert params == {"manufacturer": "commsignia", "file_name": "x' OR '1'='1"}


def test_locate_local_file(dirs, download):
    assert firmware_catalog.locate_file(LOCAL) is None
    write(dirs[0] / LOCAL_NAME)
    assert firmware_catalog.locate_file(LOCAL) == str(dirs[0] / LOCAL_NAME)
    download.assert_not_called()


def test_locate_cloud_file_downloads_the_verified_version_once(dirs, download):
    path = dirs[1] / "7-123" / FIRMWARE_NAME

    assert firmware_catalog.locate_file(CLOUD) == str(path)
    assert firmware_catalog.locate_file(CLOUD) == str(path)

    # From the bucket the catalog recorded
    download.assert_called_once_with("uploads", CLOUD.object_name, 123, str(path) + ".part")
    assert path.read_bytes() == CONTENT
    assert os.listdir(path.parent) == [FIRMWARE_NAME]


def test_locate_cloud_file_replaces_a_damaged_cached_file(dirs, download):
    path = dirs[1] / "7-123" / FIRMWARE_NAME
    write(path, b"part")

    assert firmware_catalog.locate_file(CLOUD) == str(path)
    assert path.read_bytes() == CONTENT


def test_locate_cloud_file_concurrently(dirs, download):
    save = download.side_effect

    def slow_save(*args):
        time.sleep(0.2)
        return save(*args)

    download.side_effect = slow_save
    with ThreadPoolExecutor() as pool:
        paths = list(pool.map(firmware_catalog.locate_file, [CLOUD] * 3))

    assert len(set(paths)) == 1
    download.assert_called_once()


def test_locate_cloud_file_missing_from_storage(dirs, download):
    download.side_effect = None
    download.return_value = False
    assert firmware_catalog.locate_file(CLOUD) is None


def test_locate_cloud_file_rejects_an_incomplete_download(dirs, download):
    with pytest.raises(OSError):
        firmware_catalog.locate_file(replace(CLOUD, content_length=999))
    assert os.listdir(dirs[1] / "7-123") == []


def test_locate_cloud_file_removes_a_failed_download(dirs, download):
    def fail(bucket, object_name, generation, path):
        with open(path, "wb") as file:
            file.write(b"firm")
        raise OSError("No space left on device")

    download.side_effect = fail
    with pytest.raises(OSError, match="No space"):
        firmware_catalog.locate_file(CLOUD)
    assert os.listdir(dirs[1] / "7-123") == []


@pytest.mark.parametrize(
    "changes",
    [
        {"storage_provider": "aws"},
        {"provider_object_version": "../1"},
        {"provider_object_version": None},
        {"file_name": "../" + FIRMWARE_NAME},
    ],
)
def test_locate_file_rejects_unusable_entries(dirs, download, changes):
    assert firmware_catalog.locate_file(replace(CLOUD, **changes)) is None
    download.assert_not_called()


def test_get_available(dirs, download):
    write(dirs[0] / LOCAL_NAME, b"local")
    os.utime(dirs[0] / LOCAL_NAME, (1633022452, 1633022452))
    # On disk but not published
    write(dirs[0] / "ob4-generic-rw-y1.tar.sig")

    with patch("firmware_catalog.get_published", return_value=[CLOUD, LOCAL]):
        cloud, local = firmware_catalog.get_available("Commsignia")

    assert (cloud.file_name, cloud.size, cloud.uploaded_at) == (FIRMWARE_NAME, len(CONTENT), REGISTERED_AT)
    assert (local.file_name, local.size) == (LOCAL_NAME, 5)
    assert local.uploaded_at.timestamp() == 1633022452


def test_get_available_leaves_out_unavailable_firmware(dirs, download):
    write(dirs[0] / LOCAL_NAME)
    missing = replace(LOCAL, file_name="ob4-generic-rw-y0.tar.sig")
    download.side_effect = Exception("storage down")

    with patch("firmware_catalog.get_published", return_value=[missing, CLOUD, LOCAL]):
        available = firmware_catalog.get_available("Commsignia")

    assert [firmware.file_name for firmware in available] == [LOCAL_NAME]


def test_get_available_fails_without_the_catalog():
    with patch("firmware_catalog.get_published", side_effect=Exception("db down")):
        with pytest.raises(Exception, match="db down"):
            firmware_catalog.get_available("Commsignia")


def published_until_downloaded(download, withdrawn, published):
    """Serves the catalog, and withdraws a release while a file is downloaded."""
    save = download.side_effect

    def save_and_withdraw(*args):
        published.remove(withdrawn)
        return save(*args)

    download.side_effect = save_and_withdraw
    return patch("firmware_catalog.get_published", side_effect=lambda _: list(published))


def test_get_available_leaves_out_firmware_withdrawn_during_a_download(dirs, download):
    write(dirs[0] / LOCAL_NAME)
    published = [CLOUD, LOCAL]

    with published_until_downloaded(download, CLOUD, published):
        available = firmware_catalog.get_available("Commsignia")

    assert [firmware.file_name for firmware in available] == [LOCAL_NAME]


def test_get_available_leaves_out_firmware_replaced_during_a_download(dirs, download):
    write(dirs[0] / LOCAL_NAME)
    # The same release, uploaded again: another catalog entry and object version
    replacement = replace(CLOUD, obu_firmware_id=9, provider_object_version="124")
    published = [CLOUD, LOCAL]
    save = download.side_effect

    def save_and_replace(*args):
        published.append(replacement)
        return save(*args)

    download.side_effect = save_and_replace
    with published_until_downloaded(download, CLOUD, published):
        available = firmware_catalog.get_available("Commsignia")

    # The replacement is offered once it is downloaded, by a later request
    assert [firmware.file_name for firmware in available] == [LOCAL_NAME]
    download.assert_called_once()


def test_get_available_skips_the_recheck_without_available_firmware(dirs):
    with patch("firmware_catalog.get_published", return_value=[LOCAL]) as get_published:
        assert firmware_catalog.get_available("Commsignia") == []
    get_published.assert_called_once()


def test_get_available_frees_withdrawn_files_before_downloading(dirs, download):
    withdrawn = dirs[1] / "7-122" / FIRMWARE_NAME
    write(withdrawn)
    save = download.side_effect

    def save_after_cleanup(*args):
        # The volume may have room for only one of the releases
        assert not withdrawn.exists()
        return save(*args)

    download.side_effect = save_after_cleanup
    with patch("firmware_catalog.get_published", return_value=[CLOUD]):
        assert len(firmware_catalog.get_available("Commsignia")) == 1
    download.assert_called_once()


def test_get_available_removes_only_unpublished_cached_files(dirs, download):
    local, cache = dirs
    write(cache / "7-122" / FIRMWARE_NAME)
    write(cache / "other" / "file")
    write(local / LOCAL_NAME)

    with patch("firmware_catalog.get_published", return_value=[CLOUD]):
        firmware_catalog.get_available("Commsignia")

    assert sorted(os.listdir(cache)) == ["7-123", "other"]
    assert (local / LOCAL_NAME).exists()


def test_remove_stale_cache_keeps_firmware_published_meanwhile(dirs):
    write(dirs[1] / "7-123" / FIRMWARE_NAME)

    with patch("firmware_catalog.get_published", return_value=[CLOUD]):
        firmware_catalog.remove_stale_cache("Commsignia", [])

    assert (dirs[1] / "7-123" / FIRMWARE_NAME).exists()


def test_get_available_survives_cache_cleanup_errors(dirs, download):
    with patch("firmware_catalog.get_published", return_value=[CLOUD]), patch(
        "firmware_catalog.remove_stale_cache", side_effect=OSError("busy")
    ):
        assert len(firmware_catalog.get_available("Commsignia")) == 1

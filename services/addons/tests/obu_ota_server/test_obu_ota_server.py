import pytest
import tempfile
import os
from httpx import ASGITransport, AsyncClient, BasicAuth
from fastapi import HTTPException, Request
from unittest.mock import patch, MagicMock, AsyncMock
from datetime import datetime, timezone

import firmware_catalog
from addons.images.obu_ota_server import obu_ota_server
from addons.images.obu_ota_server.obu_ota_server import (
    get_firmware_list,
    get_firmware,
    get_manufacturer_id,
    parse_range_header,
    read_file,
    log_request,
    write_request_log,
    removed_old_logs,
    app,
)

FIRMWARE_NAME = "ob4-generic-ro-secureboot-y20.48.2-b228647.tar.sig"
FIRMWARE_CONTENT = bytes(range(256)) * 4  # 1024 bytes


@pytest.fixture(autouse=True)
def clear_manufacturer_cache():
    obu_ota_server.manufacturer_ids.clear()
    yield
    obu_ota_server.manufacturer_ids.clear()


def local_entry(file_name):
    return firmware_catalog.CatalogEntry(
        1, file_name, "local", "local", f"ota/Commsignia/{file_name}", None, None, datetime.now()
    )


@pytest.fixture
def firmware_dir():
    with tempfile.TemporaryDirectory() as directory:
        with open(os.path.join(directory, FIRMWARE_NAME), "wb") as firmware:
            firmware.write(FIRMWARE_CONTENT)

        def find_published(manufacturer, file_name):
            return local_entry(file_name) if file_name == FIRMWARE_NAME else None

        with patch("firmware_catalog.FIRMWARE_DIR", directory), patch(
            "firmware_catalog.find_published", side_effect=find_published
        ):
            yield directory


@pytest.mark.parametrize("device_type", [None, "", "OBU", "obu"])
@patch("firmware_catalog.get_available", return_value=["firmware"])
def test_get_firmware_list_offers_the_catalog(mock_get_available, device_type):
    assert get_firmware_list(device_type) == ["firmware"]
    mock_get_available.assert_called_once_with("Commsignia")


@patch("firmware_catalog.get_available")
def test_get_firmware_list_offers_nothing_to_other_devices(mock_get_available):
    assert get_firmware_list("RSU") == []
    mock_get_available.assert_not_called()


@patch("firmware_catalog.find_published", return_value=None)
@patch("firmware_catalog.locate_file")
def test_get_firmware_not_published(mock_locate_file, mock_find_published):
    assert get_firmware(FIRMWARE_NAME) is None
    mock_find_published.assert_called_once_with("Commsignia", FIRMWARE_NAME)
    mock_locate_file.assert_not_called()


@patch("firmware_catalog.find_published", return_value="entry")
@patch("firmware_catalog.locate_file", return_value="/path")
def test_get_firmware_published(mock_locate_file, mock_find_published):
    assert get_firmware(FIRMWARE_NAME) == "/path"
    mock_locate_file.assert_called_once_with("entry")


@patch("firmware_catalog.find_published", side_effect=Exception("db down"))
def test_get_firmware_error(mock_find_published):
    with pytest.raises(HTTPException) as excinfo:
        get_firmware(FIRMWARE_NAME)
    assert str(excinfo.value) == "500: Error getting firmware"


def test_parse_range_header_valid():
    assert parse_range_header(None) == (0, None)
    assert parse_range_header("bytes=0-499") == (0, 499)
    assert parse_range_header("bytes=500-") == (500, None)


def test_parse_range_header_invalid():
    with pytest.raises(HTTPException) as excinfo:
        parse_range_header("invalid range header")
    assert str(excinfo.value) == "400: Invalid Range header"

    with pytest.raises(HTTPException) as excinfo:
        parse_range_header("bytes=0-abc")
    assert str(excinfo.value) == "400: Invalid Range header"

    with pytest.raises(HTTPException) as excinfo:
        parse_range_header("bytes=-500")
    assert str(excinfo.value) == "400: Invalid Range header"

    with pytest.raises(HTTPException) as excinfo:
        parse_range_header("bytes=500-499")
    assert (
        str(excinfo.value)
        == "400: Invalid Range header: start cannot be greater than end"
    )


@pytest.mark.asyncio
async def test_read_file():
    with tempfile.NamedTemporaryFile(delete=False) as temp:
        temp.write(b"Test data")
        temp_path = temp.name

    assert await read_file(temp_path, 0, 9) == b"Test data"
    assert await read_file(temp_path, 5, 4) == b"data"

    # Clean up the temporary file
    os.remove(temp_path)


@pytest.mark.asyncio
async def test_read_file_failure():
    with patch(
        "addons.images.obu_ota_server.obu_ota_server.aiofiles.open",
        side_effect=OSError("I/O error"),
    ):
        with pytest.raises(HTTPException) as excinfo:
            await read_file("firmware_path", 0, 9)
    assert str(excinfo.value) == "500: Error reading file"


@pytest.mark.asyncio
async def test_read_file_removed_file():
    # Removed from the cache because its firmware was unpublished
    with pytest.raises(HTTPException) as excinfo:
        await read_file("fake_path", 0, 9)
    assert str(excinfo.value) == "404: Firmware not found"


@pytest.mark.anyio
async def test_read_root():
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as ac:
        response = await ac.get("/")
    assert response.status_code == 200
    assert response.json() == {"message": "obu ota server healthcheck", "root_path": ""}


@patch("obu_ota_server_environment.OTA_USERNAME", "username")
@patch("obu_ota_server_environment.OTA_PASSWORD", "password")
@patch("addons.images.obu_ota_server.obu_ota_server.get_firmware_list")
@patch("addons.images.obu_ota_server.obu_ota_server.commsignia_manifest.add_contents")
@pytest.mark.anyio
async def test_get_manifest(mock_commsignia_manifest, mock_get_firmware_list):
    mock_get_firmware_list.return_value = [
        "/firmwares/test1.tar.sig",
        "/firmwares/test2.tar.sig",
    ]
    mock_commsignia_manifest.return_value = {"json": "data"}
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as ac:
        response = await ac.get(
            "/firmwares/commsignia", auth=BasicAuth("username", "password")
        )
    assert response.status_code == 200
    assert response.json() == {"json": "data"}


@patch("obu_ota_server_environment.OTA_USERNAME", "username")
@patch("obu_ota_server_environment.OTA_PASSWORD", "password")
@patch("firmware_catalog.get_available")
@pytest.mark.anyio
async def test_get_manifest_for_an_obu_request(mock_get_available):
    mock_get_available.return_value = [
        firmware_catalog.AvailableFirmware(
            FIRMWARE_NAME, 1024, datetime(2026, 10, 15, 12, tzinfo=timezone.utc)
        )
    ]
    path = "/firmwares/commsignia?serialnum=1&version=y20.47.0&page=0&size=32&type="

    response = await download(path + "OBU")
    assert response.status_code == 200
    assert [entry["name"] for entry in response.json()["content"]] == [FIRMWARE_NAME]

    response = await download(path + "RSU")
    assert response.status_code == 200
    assert response.json()["content"] == []
    assert response.json()["empty"] is True


@patch("obu_ota_server_environment.OTA_USERNAME", "username")
@patch("obu_ota_server_environment.OTA_PASSWORD", "password")
@patch("firmware_catalog.get_available", side_effect=Exception("password=secret"))
@pytest.mark.anyio
async def test_get_manifest_error_hides_details(mock_get_available):
    response = await download("/firmwares/commsignia")
    assert response.status_code == 500
    assert response.json() == {"detail": "Error creating manifest"}


@patch("obu_ota_server_environment.OTA_USERNAME", "username")
@patch("obu_ota_server_environment.OTA_PASSWORD", "password")
@pytest.mark.parametrize(
    "path", ["/firmwares/commsignia", f"/firmwares/commsignia/{FIRMWARE_NAME}"]
)
@pytest.mark.parametrize(
    "auth", [None, BasicAuth("username", "wrong")], ids=["missing", "incorrect"]
)
@pytest.mark.anyio
async def test_firmware_routes_require_auth(path, auth):
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as ac:
        response = await ac.get(path, auth=auth)
    assert response.status_code == 401
    assert response.headers["WWW-Authenticate"] == "Basic"


async def download(path: str, headers: dict | None = None):
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as ac:
        return await ac.get(
            path, headers=headers or {}, auth=BasicAuth("username", "password")
        )


@patch("obu_ota_server_environment.OTA_USERNAME", "username")
@patch("obu_ota_server_environment.OTA_PASSWORD", "password")
@patch("addons.images.obu_ota_server.obu_ota_server.log_request", new_callable=AsyncMock)
@pytest.mark.anyio
async def test_get_fw_full_file(mock_log_request, firmware_dir):
    response = await download(f"/firmwares/commsignia/{FIRMWARE_NAME}")

    assert response.status_code == 200
    assert response.content == FIRMWARE_CONTENT
    assert response.headers["Content-Length"] == "1024"
    assert response.headers["Accept-Ranges"] == "bytes"
    assert "Content-Range" not in response.headers
    mock_log_request.assert_called_once()
    assert mock_log_request.call_args[0][3] is False


@patch("obu_ota_server_environment.OTA_USERNAME", "username")
@patch("obu_ota_server_environment.OTA_PASSWORD", "password")
@patch("addons.images.obu_ota_server.obu_ota_server.log_request", new_callable=AsyncMock)
@pytest.mark.anyio
async def test_get_fw_partial_range_is_inclusive(mock_log_request, firmware_dir):
    response = await download(
        f"/firmwares/commsignia/{FIRMWARE_NAME}", {"Range": "bytes=0-99"}
    )

    assert response.status_code == 206
    assert response.content == FIRMWARE_CONTENT[0:100]
    assert response.headers["Content-Length"] == "100"
    assert response.headers["Content-Range"] == "bytes 0-99/1024"


@patch("obu_ota_server_environment.OTA_USERNAME", "username")
@patch("obu_ota_server_environment.OTA_PASSWORD", "password")
@patch("addons.images.obu_ota_server.obu_ota_server.log_request", new_callable=AsyncMock)
@pytest.mark.anyio
async def test_get_fw_open_ended_and_clamped_ranges(mock_log_request, firmware_dir):
    response = await download(
        f"/firmwares/commsignia/{FIRMWARE_NAME}", {"Range": "bytes=1000-"}
    )
    assert response.status_code == 206
    assert response.content == FIRMWARE_CONTENT[1000:]
    assert response.headers["Content-Range"] == "bytes 1000-1023/1024"

    response = await download(
        f"/firmwares/commsignia/{FIRMWARE_NAME}", {"Range": "bytes=1020-5000"}
    )
    assert response.status_code == 206
    assert response.content == FIRMWARE_CONTENT[1020:]
    assert response.headers["Content-Range"] == "bytes 1020-1023/1024"


@patch("obu_ota_server_environment.OTA_USERNAME", "username")
@patch("obu_ota_server_environment.OTA_PASSWORD", "password")
@patch("addons.images.obu_ota_server.obu_ota_server.log_request", new_callable=AsyncMock)
@pytest.mark.anyio
async def test_get_fw_unsatisfiable_range(mock_log_request, firmware_dir):
    response = await download(
        f"/firmwares/commsignia/{FIRMWARE_NAME}", {"Range": "bytes=1024-"}
    )

    assert response.status_code == 416
    assert response.headers["Content-Range"] == "bytes */1024"
    mock_log_request.assert_called_once()
    assert mock_log_request.call_args[0][3] is True


@patch("obu_ota_server_environment.OTA_USERNAME", "username")
@patch("obu_ota_server_environment.OTA_PASSWORD", "password")
@patch("addons.images.obu_ota_server.obu_ota_server.log_request", new_callable=AsyncMock)
@pytest.mark.anyio
async def test_get_fw_missing_file(mock_log_request, firmware_dir):
    response = await download(
        "/firmwares/commsignia/ob4-generic-ro-secureboot-y99.99.9-b000000.tar.sig"
    )

    assert response.status_code == 404
    assert mock_log_request.call_args[0][3] is True


@patch("obu_ota_server_environment.OTA_USERNAME", "username")
@patch("obu_ota_server_environment.OTA_PASSWORD", "password")
@patch("addons.images.obu_ota_server.obu_ota_server.log_request", new_callable=AsyncMock)
@pytest.mark.anyio
async def test_get_fw_unpublished_file_on_disk(mock_log_request, firmware_dir):
    unpublished = "ob4-generic-rw-y20.49.0-b230000.tar.sig"
    with open(os.path.join(firmware_dir, unpublished), "wb") as firmware:
        firmware.write(FIRMWARE_CONTENT)

    response = await download(f"/firmwares/commsignia/{unpublished}")

    assert response.status_code == 404
    assert response.json() == {"detail": "Firmware not found"}


@patch("obu_ota_server_environment.OTA_USERNAME", "username")
@patch("obu_ota_server_environment.OTA_PASSWORD", "password")
@patch("addons.images.obu_ota_server.obu_ota_server.log_request", new_callable=AsyncMock)
@pytest.mark.parametrize("removed_before", ["its size is read", "it is opened"])
@pytest.mark.anyio
async def test_get_fw_file_removed_from_the_cache(mock_log_request, firmware_dir, removed_before):
    # The firmware was unpublished, and its cached file removed, after it was located
    path = os.path.join(firmware_dir, FIRMWARE_NAME)
    getsize = os.path.getsize

    def size_then_remove(file_path):
        size = getsize(file_path)
        os.remove(file_path)
        return size

    if removed_before == "its size is read":
        os.remove(path)
        response = await download(f"/firmwares/commsignia/{FIRMWARE_NAME}")
    else:
        with patch(
            "addons.images.obu_ota_server.obu_ota_server.os.path.getsize",
            side_effect=size_then_remove,
        ):
            response = await download(f"/firmwares/commsignia/{FIRMWARE_NAME}")

    assert response.status_code == 404
    assert response.json() == {"detail": "Firmware not found"}
    assert mock_log_request.call_args[0][3] is True


@pytest.mark.parametrize(
    "firmware_id",
    [
        "..%2F..%2Fetc%2Fpasswd",
        "..%2Fob4-generic-ro-secureboot-y20.48.2-b228647.tar.sig",
        "not-a-firmware.bin",
    ],
)
@patch("obu_ota_server_environment.OTA_USERNAME", "username")
@patch("obu_ota_server_environment.OTA_PASSWORD", "password")
@patch("addons.images.obu_ota_server.obu_ota_server.log_request", new_callable=AsyncMock)
@patch("addons.images.obu_ota_server.obu_ota_server.get_firmware")
@patch("addons.images.obu_ota_server.obu_ota_server.read_file")
@pytest.mark.anyio
async def test_get_fw_rejects_invalid_names_without_file_access(
    mock_read_file, mock_get_firmware, mock_log_request, firmware_id
):
    response = await download(f"/firmwares/commsignia/{firmware_id}")

    assert response.status_code == 404
    mock_get_firmware.assert_not_called()
    mock_read_file.assert_not_called()


@patch("addons.images.obu_ota_server.obu_ota_server.pgquery")
def test_get_manufacturer_id_is_parameterized_and_cached(mock_pgquery):
    mock_pgquery.query_db.return_value = [(7,)]

    assert get_manufacturer_id("Commsignia") == 7
    assert get_manufacturer_id("COMMSIGNIA") == 7

    mock_pgquery.query_db.assert_called_once()
    query, params = mock_pgquery.query_db.call_args[0]
    assert ":name" in query
    assert params == {"name": "commsignia"}


@patch("addons.images.obu_ota_server.obu_ota_server.pgquery")
def test_get_manufacturer_id_missing_is_not_cached(mock_pgquery):
    mock_pgquery.query_db.return_value = []

    assert get_manufacturer_id("Commsignia") is None
    assert get_manufacturer_id("Commsignia") is None
    assert mock_pgquery.query_db.call_count == 2


@patch("addons.images.obu_ota_server.obu_ota_server.pgquery")
@patch("addons.images.obu_ota_server.obu_ota_server.datetime")
@patch("addons.images.obu_ota_server.obu_ota_server.removed_old_logs")
def test_write_request_log_uses_bound_parameters(
    mock_removed_old_logs, mock_datetime, mock_pgquery
):
    fixed_datetime = datetime(2024, 7, 30, 0, 0, 0)
    mock_datetime.now.return_value = fixed_datetime
    mock_pgquery.query_db.return_value = [(3,)]
    malicious_serial = "x'); DROP TABLE obu_ota_requests;--"

    write_request_log(
        "Commsignia",
        malicious_serial,
        "y11.11.1-b11111",
        "127.0.0.1",
        FIRMWARE_NAME,
        True,
        "e" * 300,
    )

    query, params = mock_pgquery.write_db.call_args[0]
    # User-provided values are never part of the SQL text
    assert malicious_serial not in query
    assert "y11.11.1-b11111" not in query
    assert "CAST(:origin_ip AS inet)" in query
    assert ":error_status," in query
    assert "bit" not in query
    assert params == {
        "obu_sn": malicious_serial,
        "manufacturer": 3,
        "request_datetime": fixed_datetime,
        "origin_ip": "127.0.0.1",
        "obu_firmware_version": "y11.11.1-b11111",
        "requested_firmware_version": FIRMWARE_NAME,
        "error_status": True,
        "error_message": "e" * 128,
    }
    mock_removed_old_logs.assert_called_once_with(malicious_serial)


@patch("addons.images.obu_ota_server.obu_ota_server.pgquery")
@patch("addons.images.obu_ota_server.obu_ota_server.removed_old_logs")
def test_write_request_log_skips_unknown_manufacturer(
    mock_removed_old_logs, mock_pgquery
):
    mock_pgquery.query_db.return_value = []

    write_request_log("Unknown", "sn", "v", "127.0.0.1", FIRMWARE_NAME, False, "")

    mock_pgquery.write_db.assert_not_called()
    mock_removed_old_logs.assert_not_called()


@patch("addons.images.obu_ota_server.obu_ota_server.write_request_log")
@pytest.mark.asyncio
async def test_log_request_normalizes_request_values(mock_write_request_log):
    mock_request = MagicMock(spec=Request)
    mock_request.query_params = {"version": "v" * 200}
    mock_request.client.host = "not-an-ip"

    await log_request("Commsignia", mock_request, FIRMWARE_NAME, False, "")

    mock_write_request_log.assert_called_once_with(
        "Commsignia", "", "v" * 128, "0.0.0.0", FIRMWARE_NAME, False, ""
    )


@patch("addons.images.obu_ota_server.obu_ota_server.write_request_log")
@pytest.mark.asyncio
async def test_log_request_swallows_errors(mock_write_request_log):
    mock_write_request_log.side_effect = Exception("db down")
    mock_request = MagicMock(spec=Request)
    mock_request.query_params = {"serialnum": "sn", "version": "v"}
    mock_request.client.host = "10.0.0.1"

    # Logging failures must never fail the firmware download
    await log_request("Commsignia", mock_request, FIRMWARE_NAME, False, "")


@patch("obu_ota_server_environment.MAX_COUNT", 10)
@patch("addons.images.obu_ota_server.obu_ota_server.pgquery")
def test_removed_old_logs_is_single_parameterized_delete(mock_pgquery):
    serialnum = "x' OR '1'='1"
    removed_old_logs(serialnum)

    mock_pgquery.query_db.assert_not_called()
    query, params = mock_pgquery.write_db.call_args[0]
    assert serialnum not in query
    assert "OFFSET :max_count" in query
    assert "error_status = FALSE" in query
    assert params == {"obu_sn": serialnum, "max_count": 10}


@patch("addons.images.obu_ota_server.obu_ota_server.pgquery")
def test_removed_old_logs_swallows_errors(mock_pgquery):
    mock_pgquery.write_db.side_effect = Exception("db down")
    removed_old_logs("sn")


@patch("obu_ota_server_environment.OTA_USERNAME", "username")
@patch("obu_ota_server_environment.OTA_PASSWORD", "password")
@patch("obu_ota_server_environment.NGINX_ENCRYPTION", "plain")
@patch("addons.images.obu_ota_server.obu_ota_server.get_firmware_list")
@patch("addons.images.obu_ota_server.obu_ota_server.commsignia_manifest.add_contents")
@pytest.mark.anyio
async def test_fqdn_response_plain(mock_commsignia_manifest, mock_get_firmware_list):
    mock_get_firmware_list.return_value = []
    expected_hostname = "http://localhost"
    mock_commsignia_manifest.return_value = {"json": "data"}

    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as ac:
        response = await ac.get(
            "/firmwares/commsignia", auth=BasicAuth("username", "password")
        )

    assert response.status_code == 200
    mock_commsignia_manifest.assert_called_once_with(expected_hostname, [])


@patch("obu_ota_server_environment.OTA_USERNAME", "username")
@patch("obu_ota_server_environment.OTA_PASSWORD", "password")
@patch("obu_ota_server_environment.NGINX_ENCRYPTION", "ssl")
@patch("addons.images.obu_ota_server.obu_ota_server.get_firmware_list")
@patch("addons.images.obu_ota_server.obu_ota_server.commsignia_manifest.add_contents")
@pytest.mark.anyio
async def test_fqdn_response_ssl(mock_commsignia_manifest, mock_get_firmware_list):
    mock_get_firmware_list.return_value = []
    expected_hostname = "https://localhost"
    mock_commsignia_manifest.return_value = {"json": "data"}

    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as ac:
        response = await ac.get(
            "/firmwares/commsignia", auth=BasicAuth("username", "password")
        )

    assert response.status_code == 200
    mock_commsignia_manifest.assert_called_once_with(expected_hostname, [])


if __name__ == "__main__":
    pytest.main()

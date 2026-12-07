from unittest.mock import patch
import pytest
import register_local_firmware

NEW = "ob4-generic-ro-secureboot-y20.48.2-b228647.tar.sig"
KNOWN = "ob4-generic-rw-y20.49.0-b230000.tar.sig"


@pytest.fixture
def pgquery():
    with patch("register_local_firmware.pgquery") as mock:
        mock.query_db.side_effect = [[(3, "Commsignia")], [(KNOWN,)]]
        yield mock


def test_register(tmp_path, pgquery, capsys):
    for name in [NEW, KNOWN, "rs4-generic-ro-y20.48.2.tar.sig", "notes.txt"]:
        (tmp_path / name).write_bytes(b"firmware")
    (tmp_path / "ob4-generic-rw-y1.tar.sig").touch()
    (tmp_path / ".cache").mkdir()

    with patch("firmware_catalog.FIRMWARE_DIR", str(tmp_path)):
        register_local_firmware.main()

    pgquery.write_db.assert_called_once()
    query, params = pgquery.write_db.call_args[0]
    # Entries are unpublished, the column's default
    assert "published" not in query
    assert params == {
        "manufacturer": 3,
        "file_name": NEW,
        "device_type": "OBU",
        "variant": "ob4-generic",
        "release_version": "y20.48.2-b228647",
        "writable": False,
        "secure": True,
        "object_name": f"ota/Commsignia/{NEW}",
        "content_length": 8,
    }
    output = capsys.readouterr().out
    assert f"Registered {NEW}" in output
    assert f"Skipped {KNOWN}: already in the catalog" in output
    assert "Skipped rs4-generic-ro-y20.48.2.tar.sig: not an OBU firmware file" in output
    assert "Skipped ob4-generic-rw-y1.tar.sig: the file is empty" in output
    assert "1 file(s) registered" in output


def test_register_unknown_manufacturer(pgquery):
    pgquery.query_db.side_effect = [[]]
    with pytest.raises(SystemExit, match="does not exist"):
        register_local_firmware.main()
    pgquery.write_db.assert_not_called()

from unittest.mock import patch
from google.api_core.exceptions import NotFound
from common import gcs_utils


@patch("common.common_environment.GCP_PROJECT", "test-project")
@patch("common.common_environment.BLOB_STORAGE_BUCKET", "test-bucket")
@patch("common.gcs_utils.logging")
@patch("common.gcs_utils.storage.Client")
def test_download_gcp_blob(mock_storage_client, mock_logging):
    # mock
    mock_client = mock_storage_client.return_value
    mock_bucket = mock_client.get_bucket.return_value
    mock_blob = mock_bucket.blob.return_value

    # run
    gcs_utils.download_gcp_blob(
        blob_name="test.tar", destination_file_name="/home/test/"
    )

    # validate
    mock_storage_client.assert_called_with("test-project")
    mock_client.get_bucket.assert_called_with("test-bucket")
    mock_bucket.blob.assert_called_with("test.tar")
    mock_blob.download_to_filename.assert_called_with("/home/test/")
    mock_logging.info.assert_called_with(
        "Downloaded storage object test.tar from bucket test-bucket to local file /home/test/."
    )


@patch("common.common_environment.GCP_PROJECT", "test-project")
@patch("common.gcs_utils.storage.Client")
def test_download_gcp_object(mock_storage_client):
    mock_bucket = mock_storage_client.return_value.bucket

    assert gcs_utils.download_gcp_object("uploads", "ota/test.tar.sig", 123, "/tmp/test") is True

    mock_storage_client.assert_called_with("test-project")
    mock_bucket.assert_called_with("uploads")
    mock_bucket.return_value.blob.assert_called_with("ota/test.tar.sig", generation=123)
    mock_bucket.return_value.blob.return_value.download_to_filename.assert_called_with("/tmp/test")


@patch("common.gcs_utils.storage.Client")
def test_download_gcp_object_missing(mock_storage_client):
    blob = mock_storage_client.return_value.bucket.return_value.blob.return_value
    blob.download_to_filename.side_effect = NotFound("missing")

    assert gcs_utils.download_gcp_object("uploads", "ota/test.tar.sig", 123, "/tmp/test") is False

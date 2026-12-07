from google.api_core.exceptions import NotFound
from google.cloud import storage
from common.util import validate_file_type
import logging
from common import common_environment

def download_gcp_blob(blob_name, destination_file_name, file_extension=None):
    """Download a file from a GCP Bucket Storage bucket to a local file.

    Args:
        blob_name (str): The name of the file in the bucket.
        destination_file_name (str): The name of the local file to download the bucket file to.
    """
    if file_extension is None:
        if not validate_file_type(blob_name):
            return False
    else:
        if not validate_file_type(blob_name, file_extension):
            return False

    gcp_project = common_environment.GCP_PROJECT
    bucket_name = common_environment.BLOB_STORAGE_BUCKET
    storage_client = storage.Client(gcp_project)
    bucket = storage_client.get_bucket(bucket_name)
    blob = bucket.blob(blob_name)

    if blob.exists():
        blob.download_to_filename(destination_file_name)
        logging.info(
            f"Downloaded storage object {blob_name} from bucket {bucket_name} to local file {destination_file_name}."
        )
        return True
    return False


def download_gcp_object(bucket_name, object_name, generation, destination_file_name):
    """Download a specific version of an object to a local file.

    Args:
        bucket_name (str): The bucket that holds the object.
        object_name (str): The full name of the object in the bucket.
        generation (int): The object version to download.
        destination_file_name (str): The name of the local file to download to.

    Returns:
        bool: False if that version of the object does not exist.
    """
    storage_client = storage.Client(common_environment.GCP_PROJECT)
    blob = storage_client.bucket(bucket_name).blob(object_name, generation=generation)
    try:
        blob.download_to_filename(destination_file_name)
    except NotFound:
        logging.error(
            f"Storage object {object_name} version {generation} does not exist in bucket {bucket_name}."
        )
        return False
    logging.info(
        f"Downloaded storage object {object_name} from bucket {bucket_name} to local file {destination_file_name}."
    )
    return True

from common.common_environment import get_env_var

OTA_USERNAME=get_env_var("OTA_USERNAME", "admin")
OTA_PASSWORD=get_env_var("OTA_PASSWORD", error=True)
FIRMWARE_CACHE_DIR=get_env_var("FIRMWARE_CACHE_DIR", "/firmwares/.cache", warn=False)
SERVER_HOST=get_env_var("SERVER_HOST", "localhost")
NGINX_ENCRYPTION=get_env_var("NGINX_ENCRYPTION", "plain", warn=False)
MAX_COUNT=int(get_env_var("MAX_COUNT", "10", warn=False))

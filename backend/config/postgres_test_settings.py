"""Explicitly isolated PostgreSQL test cluster; never uses application DB credentials."""
import os

from .test_settings import *  # noqa: F403,F401

DATABASES = {
    'default': {
        'ENGINE': 'django.db.backends.postgresql',
        'NAME': 'ata_infra_test',
        'USER': 'ata_test_runner',
        'HOST': '127.0.0.1',
        'PORT': os.environ['ATA_TEST_PG_PORT'],
        'TEST': {'NAME': 'test_ata_infra_isolated'},
    }
}

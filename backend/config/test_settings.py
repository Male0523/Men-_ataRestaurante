"""Isolated test settings. Never loads local environment files or connects to operational databases."""
import os
import tempfile
from pathlib import Path

os.environ['PYTHON_DOTENV_DISABLED'] = '1'
os.environ['DJANGO_ENV'] = 'test'
os.environ['SECRET_KEY'] = 'isolated-test-key-only-' + 'abcdef0123456789' * 4
os.environ['DEBUG'] = 'False'

from .settings import *  # noqa: F403,E402

DATABASES = {'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}}
STATIC_ROOT = Path(os.environ.get('TEST_STATIC_ROOT', Path(tempfile.gettempdir()) / 'ata-test-static'))

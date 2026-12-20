from django.contrib.admin.forms import AdminAuthenticationForm
from django.core.exceptions import ValidationError

from .login_guard import guarded_login


class GuardedAdminAuthenticationForm(AdminAuthenticationForm):
    def clean(self):
        username = self.cleaned_data.get('username')
        password = self.cleaned_data.get('password')
        if not username or not password:
            return self.cleaned_data

        def authenticate_staff():
            try:
                super(GuardedAdminAuthenticationForm, self).clean()
                return self.user_cache
            except ValidationError:
                self.user_cache = None
                return None

        user, wait = guarded_login(self.request, username.strip(), authenticate_staff)
        if wait:
            raise ValidationError('Demasiados intentos. Espera antes de volver a intentar.')
        if user is None:
            raise self.get_invalid_login_error()
        return self.cleaned_data

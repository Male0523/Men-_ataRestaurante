from django.core.management.base import BaseCommand

from menus.services import activate_due_menus


class Command(BaseCommand):
    help = 'Activa los menús autorizados cuya hora de publicación ya llegó.'

    def handle(self, *args, **options):
        count = activate_due_menus()
        self.stdout.write(f'Menús activados: {count}')

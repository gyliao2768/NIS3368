# Initial Django schema for NEXUS. Graph content is a validated transactional JSON aggregate.
import django.contrib.auth.models
import django.contrib.auth.validators
import django.db.models.deletion
import django.db.models.functions.text
import django.utils.timezone
import nexus.models
from django.conf import settings
from django.db import migrations, models


def ident():
    return models.CharField(default=nexus.models.new_id, editable=False, max_length=32, primary_key=True, serialize=False)


def timestamp():
    return models.DateTimeField(default=django.utils.timezone.now)


class Migration(migrations.Migration):
    initial = True
    dependencies = [('auth', '0012_alter_user_first_name_max_length')]
    operations = [
        migrations.CreateModel(name='User', fields=[
            ('password', models.CharField(max_length=128, verbose_name='password')),
            ('last_login', models.DateTimeField(blank=True, null=True, verbose_name='last login')),
            ('is_superuser', models.BooleanField(default=False, help_text='Designates that this user has all permissions without explicitly assigning them.', verbose_name='superuser status')),
            ('username', models.CharField(error_messages={'unique': 'A user with that username already exists.'}, help_text='Required. 150 characters or fewer. Letters, digits and @/./+/-/_ only.', max_length=150, unique=True, validators=[django.contrib.auth.validators.UnicodeUsernameValidator()], verbose_name='username')),
            ('first_name', models.CharField(blank=True, max_length=150, verbose_name='first name')),
            ('last_name', models.CharField(blank=True, max_length=150, verbose_name='last name')),
            ('email', models.EmailField(blank=True, max_length=254, verbose_name='email address')),
            ('is_staff', models.BooleanField(default=False, help_text='Designates whether the user can log into this admin site.', verbose_name='staff status')),
            ('is_active', models.BooleanField(default=True, help_text='Designates whether this user should be treated as active. Unselect this instead of deleting accounts.', verbose_name='active')),
            ('date_joined', models.DateTimeField(default=django.utils.timezone.now, verbose_name='date joined')),
            ('id', ident()),
            ('groups', models.ManyToManyField(blank=True, help_text='The groups this user belongs to. A user will get all permissions granted to each of their groups.', related_name='user_set', related_query_name='user', to='auth.group', verbose_name='groups')),
            ('user_permissions', models.ManyToManyField(blank=True, help_text='Specific permissions for this user.', related_name='user_set', related_query_name='user', to='auth.permission', verbose_name='user permissions')),
        ], options={'verbose_name': 'user', 'verbose_name_plural': 'users', 'abstract': False}, managers=[('objects', django.contrib.auth.models.UserManager())]),
        migrations.CreateModel(name='SessionRecord', fields=[('digest', models.CharField(max_length=64, primary_key=True, serialize=False)), ('data', models.TextField()), ('expires_at', models.DateTimeField(db_index=True))]),
        migrations.CreateModel(name='Repository', fields=[('id', ident()), ('name', models.CharField(max_length=60)), ('created_at', timestamp()), ('owner', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, to=settings.AUTH_USER_MODEL))]),
        migrations.CreateModel(name='Snapshot', fields=[('id', ident()), ('status', models.CharField(default='draft', max_length=16)), ('mode', models.CharField(default='collect', max_length=16)), ('schema_version', models.PositiveIntegerField(default=1)), ('content_digest', models.CharField(default='', max_length=64)), ('generated_at', timestamp()), ('updated_at', timestamp()), ('approved_at', models.DateTimeField(null=True)), ('published_at', models.DateTimeField(null=True)), ('base_snapshot', models.ForeignKey(null=True, on_delete=django.db.models.deletion.PROTECT, to='nexus.snapshot'))]),
        migrations.CreateModel(name='Topic', fields=[('id', ident()), ('topic_id', models.CharField(default=nexus.models.new_id, max_length=32)), ('slug', models.SlugField(max_length=80)), ('title', models.CharField(max_length=100)), ('summary', models.TextField(blank=True)), ('category', models.CharField(max_length=40)), ('tags', models.JSONField(default=list)), ('cover_url', models.URLField(max_length=2048, null=True)), ('content', models.JSONField()), ('updated_at', timestamp()), ('snapshot', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='topics', to='nexus.snapshot'))]),
        migrations.CreateModel(name='Graph', fields=[('id', ident()), ('topic_id', models.CharField(max_length=32, null=True)), ('snapshot_id', models.CharField(max_length=32, null=True)), ('title', models.CharField(max_length=100)), ('summary', models.TextField(blank=True)), ('tags', models.JSONField(default=list)), ('content', models.JSONField()), ('version', models.PositiveIntegerField(default=1)), ('generated_at', timestamp()), ('updated_at', timestamp()), ('repository', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='graphs', to='nexus.repository'))]),
        migrations.CreateModel(name='Approval', fields=[('snapshot', models.OneToOneField(on_delete=django.db.models.deletion.PROTECT, primary_key=True, serialize=False, to='nexus.snapshot')), ('digest', models.CharField(max_length=64)), ('signature', models.CharField(max_length=64)), ('approved_at', timestamp()), ('approver', models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, to=settings.AUTH_USER_MODEL))]),
        migrations.CreateModel(name='AuditLog', fields=[('id', ident()), ('actor_id', models.CharField(max_length=32)), ('action', models.CharField(max_length=80)), ('resource_type', models.CharField(max_length=32)), ('resource_id', models.CharField(max_length=100)), ('result', models.CharField(max_length=16)), ('request_id', models.CharField(max_length=64)), ('created_at', models.DateTimeField(db_index=True, default=django.utils.timezone.now)), ('details', models.JSONField(default=dict)), ('previous_signature', models.CharField(default='', max_length=64)), ('signature', models.CharField(max_length=64))]),
        migrations.CreateModel(name='Job', fields=[('id', ident()), ('type', models.CharField(max_length=32)), ('status', models.CharField(db_index=True, default='queued', max_length=16)), ('stage', models.CharField(max_length=16, null=True)), ('payload', models.JSONField()), ('result', models.JSONField(null=True)), ('error', models.JSONField(null=True)), ('request_id', models.CharField(max_length=64)), ('created_at', timestamp()), ('updated_at', timestamp()), ('finished_at', models.DateTimeField(null=True)), ('owner', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, to=settings.AUTH_USER_MODEL))]),
        migrations.CreateModel(name='IdempotencyRecord', fields=[('scope', models.CharField(max_length=64, primary_key=True, serialize=False)), ('fingerprint', models.CharField(max_length=64)), ('response', models.JSONField(null=True)), ('status_code', models.PositiveIntegerField(null=True)), ('location', models.TextField(default='')), ('expires_at', models.DateTimeField(db_index=True))]),
        migrations.CreateModel(name='RequestCache', fields=[('key', models.CharField(max_length=64, primary_key=True, serialize=False)), ('payload', models.JSONField()), ('expires_at', models.DateTimeField(db_index=True))]),
        migrations.CreateModel(name='Counter', fields=[('key', models.CharField(max_length=160, primary_key=True, serialize=False)), ('count', models.PositiveIntegerField(default=0)), ('expires_at', models.DateTimeField(db_index=True))]),
        migrations.CreateModel(name='UsageQuota', fields=[('key', models.CharField(max_length=100, primary_key=True, serialize=False)), ('calls', models.PositiveIntegerField(default=0)), ('tokens', models.PositiveIntegerField(default=0)), ('reserved_cost', models.DecimalField(decimal_places=6, default=0, max_digits=12))]),
        migrations.CreateModel(name='AILease', fields=[('id', models.CharField(default=nexus.models.new_id, max_length=32, primary_key=True, serialize=False)), ('expires_at', models.DateTimeField(db_index=True)), ('user', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, to=settings.AUTH_USER_MODEL))]),
        migrations.CreateModel(name='Dependency', fields=[('name', models.CharField(max_length=16, primary_key=True, serialize=False)), ('status', models.CharField(max_length=16)), ('checked_at', timestamp())]),
        migrations.AddConstraint(model_name='repository', constraint=models.UniqueConstraint(django.db.models.functions.text.Lower('name'), models.F('owner'), name='unique_owner_repository_name')),
        migrations.AddConstraint(model_name='snapshot', constraint=models.UniqueConstraint(fields=('status',), condition=models.Q(status='published'), name='one_published_snapshot')),
        migrations.AddConstraint(model_name='topic', constraint=models.UniqueConstraint(fields=('snapshot', 'slug'), name='unique_snapshot_slug')),
        migrations.AddConstraint(model_name='topic', constraint=models.UniqueConstraint(fields=('snapshot', 'topic_id'), name='unique_snapshot_topic')),
        migrations.AddConstraint(model_name='job', constraint=models.UniqueConstraint(fields=('owner', 'type'), condition=models.Q(type='generate_graph', status__in=['queued', 'running']), name='one_generation_per_user')),
        migrations.AddConstraint(model_name='job', constraint=models.UniqueConstraint(fields=('type',), condition=models.Q(type='refresh_snapshot', status__in=['queued', 'running']), name='one_global_refresh')),
    ]

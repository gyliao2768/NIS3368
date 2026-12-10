from django.db import migrations


def backfill(apps, schema_editor):
    Graph = apps.get_model('nexus', 'Graph')
    for graph in Graph.objects.using(schema_editor.connection.alias).filter(topic_id__isnull=False, snapshot_id__isnull=False).iterator():
        graph.fork_origin = {'kind': 'official', 'topic_id': graph.topic_id, 'snapshot_id': graph.snapshot_id}
        graph.save(update_fields=['fork_origin'], using=schema_editor.connection.alias)


class Migration(migrations.Migration):
    dependencies = [('nexus', '0002_graph_fork_origin_publication_publicationrevision_and_more')]
    operations = [migrations.RunPython(backfill, migrations.RunPython.noop)]

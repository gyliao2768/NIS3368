from django.urls import path
from nexus import views as v
from nexus import submission_views as s
from nexus.article_views import enqueue_node_article, enqueue_node_research, node_article, node_research
from nexus.http import APIError, error_response

urlpatterns = [
    path('api/graphs/node-article/jobs', enqueue_node_article),
    path('api/graphs/node-article', node_article),
    path('api/graphs/node-research', node_research),
    path('api/graphs/node-research/jobs', enqueue_node_research),
    path('api/me/graphs/<str:graph_id>/submissions', s.create),
    path('api/me/submissions', s.mine),
    path('api/admin/submissions', s.admin_list),
    path('api/admin/submissions/<str:submission_id>/review', s.review),
    path('api/admin/snapshots/<str:snapshot_id>/submissions', s.include),
    path('api/health', v.health),
    path('api/topics', v.topics),
    path('api/topics/<str:topic_id>', v.topic_detail),
    path('api/topics/<str:topic_id>/graph', v.topic_graph),
    path('api/graphs/generate', v.generate_graph),
    path('api/graphs/expand/jobs', v.enqueue_expansion),
    path('api/graphs/expand', v.expand_graph),
    path('api/recommendations', v.recommendations),
    path('api/auth/login', v.login),
    path('api/auth/register', v.register),
    path('api/auth/logout', v.logout),
    path('api/auth/me', v.me),
    path('api/me/repositories', v.repositories),
    path('api/me/repositories/<str:repository_id>', v.repository_detail),
    path('api/me/repositories/<str:repository_id>/graphs', v.repository_graphs),
    path('api/me/graphs/<str:graph_id>', v.private_graph),
    path('api/jobs/<str:job_id>', v.job_detail),
    path('api/admin/refresh', v.refresh),
    path('api/admin/snapshots', v.snapshots),
    path('api/admin/snapshots/<str:snapshot_id>', v.snapshot_detail),
    path('api/admin/snapshots/<str:snapshot_id>/approve', v.approve_snapshot),
    path('api/admin/snapshots/<str:snapshot_id>/publish', v.publish_snapshot),
    path('api/admin/snapshots/<str:snapshot_id>/rollback', v.rollback_snapshot),
    path('api/admin/snapshots/<str:snapshot_id>/topics', v.create_draft_topic),
    path('api/admin/snapshots/<str:snapshot_id>/topics/<str:topic_id>', v.edit_draft_topic),
    path('api/admin/audit-logs', v.audit_logs),
    path('api/admin/registrations', v.admin_registrations),
    path('api/admin/registrations/<str:user_id>/review', v.review_registration),
    path('api/admin/status', v.admin_status),
]

def not_found(request, exception):
    return error_response(request, APIError(404, 'RESOURCE_NOT_FOUND', '资源不存在'))

def server_error(request):
    return error_response(request, APIError(500, 'INTERNAL_ERROR', '服务内部异常'))

handler404 = not_found
handler500 = server_error

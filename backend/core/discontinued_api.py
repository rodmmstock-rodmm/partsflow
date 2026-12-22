from django.db import IntegrityError, transaction
from django.db.models import Prefetch, Q
from django.utils import timezone
from django.views.decorators.csrf import csrf_exempt
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from .audit_utils import audit
from .auth_api import require_permission
from .models import Part, PartDiscontinuation, PartDiscontinuationHistory, PartReplacementHistory, PartReplacementRelation


def _part_summary(part):
    return {"id": str(part.id), "sku": part.sku, "name": part.name, "active": part.active}


def _replacement_history_json(item):
    return {
        "action": item.action,
        "created_at": item.created_at.isoformat(),
        "actor": item.actor.name if item.actor else "",
        "source_part_id": str(item.source_part_id) if item.source_part_id else "",
        "source_sku": item.source_sku,
        "source_name": item.source_name,
        "replacement_part_id": str(item.replacement_part_id) if item.replacement_part_id else "",
        "replacement_sku": item.replacement_sku,
        "replacement_name": item.replacement_name,
        "relation_type": item.relation_type,
        "notes": item.notes,
    }


def _record_replacement_history(actor, action, source, replacement, relation_type, notes):
    PartReplacementHistory.objects.create(
        action=action, actor=actor, source_part=source, replacement_part=replacement,
        source_sku=source.sku, source_name=source.name,
        replacement_sku=replacement.sku, replacement_name=replacement.name,
        relation_type=relation_type, notes=notes or "",
    )


def _discontinuation_json(record):
    return {
        **_part_summary(record.part),
        "discontinued": record.is_discontinued,
        "marked_at": record.marked_at.isoformat(),
        "marked_by": record.marked_by.name if record.marked_by else "",
        "reason": record.reason,
        "source": record.source,
        "notes": record.notes,
        "restored_at": record.restored_at.isoformat() if record.restored_at else "",
        "restored_by": record.restored_by.name if record.restored_by else "",
        "replacements": [
            {**_part_summary(link.replacement_part), "relation_type": link.relation_type, "notes": link.notes}
            for link in record.part.replacement_links.all()
        ],
        "replaced_from": [
            {**_part_summary(link.source_part), "relation_type": link.relation_type, "notes": link.notes}
            for link in record.part.replaced_from_links.all()
        ],
        "history": [
            {"action": item.action, "created_at": item.created_at.isoformat(),
             "actor": item.actor.name if item.actor else "", "reason": item.reason,
             "source": item.source, "notes": item.notes}
            for item in record.history.all()
        ],
        "replacement_history": [
            _replacement_history_json(item)
            for item in sorted(
                list(record.part.replacement_history_as_source.all()) +
                list(record.part.replacement_history_as_replacement.all()),
                key=lambda item: item.created_at,
                reverse=True,
            )
        ],
    }


@api_view(["GET"])
@permission_classes([AllowAny])
def discontinued_parts(request):
    _, err = require_permission(request, "can_view_discontinued_parts")
    if err:
        return err
    q = str(request.GET.get("q", "")).strip()
    qs = PartDiscontinuation.objects.filter(restored_at__isnull=True).select_related("part", "marked_by").prefetch_related(
        Prefetch("part__replacement_links", queryset=PartReplacementRelation.objects.select_related("replacement_part")),
        Prefetch("part__replaced_from_links", queryset=PartReplacementRelation.objects.select_related("source_part")),
        Prefetch("history", queryset=PartDiscontinuationHistory.objects.select_related("actor")),
        Prefetch("part__replacement_history_as_source", queryset=PartReplacementHistory.objects.select_related("actor", "source_part", "replacement_part")),
        Prefetch("part__replacement_history_as_replacement", queryset=PartReplacementHistory.objects.select_related("actor", "source_part", "replacement_part")),
    ).order_by("part__sku")
    if q:
        qs = qs.filter(Q(part__sku__icontains=q) | Q(part__name__icontains=q) | Q(reason__icontains=q) | Q(source__icontains=q))
    return Response({"results": [_discontinuation_json(item) for item in qs[:500]]})


@api_view(["GET"])
@permission_classes([AllowAny])
def discontinued_part_detail(request, pk):
    _, err = require_permission(request, "can_view_discontinued_parts")
    if err:
        return err
    record = PartDiscontinuation.objects.filter(part_id=pk).select_related("part", "marked_by", "restored_by").prefetch_related(
        Prefetch("part__replacement_history_as_source", queryset=PartReplacementHistory.objects.select_related("actor", "source_part", "replacement_part")),
        Prefetch("part__replacement_history_as_replacement", queryset=PartReplacementHistory.objects.select_related("actor", "source_part", "replacement_part")),
    ).first()
    if not record:
        return Response({"detail": "ไม่พบข้อมูล Discontinued Part"}, status=404)
    return Response(_discontinuation_json(record))


@csrf_exempt
@api_view(["POST", "DELETE"])
@permission_classes([AllowAny])
def part_discontinuation(request, pk):
    actor, err = require_permission(request, "can_manage_discontinued_parts")
    if err:
        return err
    part = Part.objects.filter(pk=pk).first()
    if not part:
        return Response({"detail": "ไม่พบอะไหล่"}, status=404)
    record = PartDiscontinuation.objects.filter(part=part).first()
    if request.method == "POST":
        now = timezone.now()
        payload = {
            "reason": str(request.data.get("reason") or "").strip(),
            "source": str(request.data.get("source") or "").strip(),
            "notes": str(request.data.get("notes") or "").strip(),
        }
        was_active = bool(record and record.restored_at is None)
        with transaction.atomic():
            if record:
                if not was_active:
                    record.marked_at = now
                    record.marked_by = actor
                    record.restored_at = None
                    record.restored_by = None
                for key, value in payload.items():
                    setattr(record, key, value)
                record.save()
            else:
                record = PartDiscontinuation.objects.create(part=part, marked_at=now, marked_by=actor, **payload)
            if not was_active:
                PartDiscontinuationHistory.objects.create(discontinuation=record, action="MARKED", actor=actor, **payload)
        audit(actor, "UPDATE_DISCONTINUATION" if was_active else "MARK_DISCONTINUED", "Part", part.id, payload)
        return Response(_discontinuation_json(record), status=201)
    if not record or record.restored_at is not None:
        return Response({"detail": "อะไหล่นี้ไม่ได้อยู่ในสถานะ Discontinued"}, status=409)
    with transaction.atomic():
        record.restored_at = timezone.now()
        record.restored_by = actor
        record.save(update_fields=["restored_at", "restored_by", "updated_at"])
        PartDiscontinuationHistory.objects.create(discontinuation=record, action="RESTORED", actor=actor, reason=str(request.data.get("reason") or "").strip(), notes=str(request.data.get("notes") or "").strip())
    audit(actor, "RESTORE_DISCONTINUED", "Part", part.id, {"reason": str(request.data.get("reason") or "").strip()})
    return Response(_discontinuation_json(record))


@csrf_exempt
@api_view(["GET", "POST", "DELETE"])
@permission_classes([AllowAny])
def part_replacements(request, pk):
    actor, err = require_permission(request, "can_view_discontinued_parts" if request.method == "GET" else "can_manage_discontinued_parts")
    if err:
        return err
    part = Part.objects.filter(pk=pk).first()
    if not part:
        return Response({"detail": "ไม่พบอะไหล่"}, status=404)
    if request.method == "GET":
        outgoing = PartReplacementRelation.objects.filter(source_part=part).select_related("replacement_part")
        incoming = PartReplacementRelation.objects.filter(replacement_part=part).select_related("source_part")
        return Response({
            "replacements": [{**_part_summary(x.replacement_part), "relation_type": x.relation_type, "notes": x.notes} for x in outgoing],
            "replaced_from": [{**_part_summary(x.source_part), "relation_type": x.relation_type, "notes": x.notes} for x in incoming],
        })
    if request.method == "DELETE":
        target_id = request.data.get("replacement_part_id") or request.query_params.get("replacement_part_id")
        link = PartReplacementRelation.objects.filter(source_part=part, replacement_part_id=target_id).select_related("replacement_part").first()
        if not link:
            return Response({"detail": "ไม่พบความสัมพันธ์อะไหล่ทดแทน"}, status=404)
        with transaction.atomic():
            _record_replacement_history(actor, PartReplacementHistory.ACTION_UNLINKED, part, link.replacement_part, link.relation_type, link.notes)
            link.delete()
        audit(actor, "UNLINK_PART_REPLACEMENT", "Part", part.id, {"replacement_part_id": str(target_id)})
        return Response({"success": True})
    target = Part.objects.filter(pk=request.data.get("replacement_part_id")).first()
    if not target:
        return Response({"detail": "ไม่พบอะไหล่ทดแทน"}, status=404)
    if target.pk == part.pk:
        return Response({"detail": "ไม่สามารถกำหนดอะไหล่เดียวกันเป็นอะไหล่ทดแทนได้"}, status=400)
    relation_type = str(request.data.get("relation_type") or "ALTERNATIVE").upper()
    if relation_type not in {"ALTERNATIVE", "USED_TOGETHER"}:
        return Response({"detail": "ประเภทความสัมพันธ์ไม่ถูกต้อง"}, status=400)
    notes = str(request.data.get("notes") or "").strip()
    try:
        with transaction.atomic():
            link, created = PartReplacementRelation.objects.get_or_create(
                source_part=part, replacement_part=target,
                defaults={"relation_type": relation_type, "notes": notes},
            )
            if created:
                _record_replacement_history(actor, PartReplacementHistory.ACTION_LINKED, part, target, relation_type, notes)
            elif link.relation_type != relation_type or link.notes != notes:
                link.relation_type = relation_type
                link.notes = notes
                link.save()
                _record_replacement_history(actor, PartReplacementHistory.ACTION_UPDATED, part, target, relation_type, notes)
    except IntegrityError:
        return Response({"detail": "ความสัมพันธ์นี้มีอยู่แล้ว"}, status=409)
    audit(actor, "LINK_PART_REPLACEMENT", "Part", part.id, {"replacement_part": target.sku, "relation_type": relation_type})
    return Response({**_part_summary(target), "relation_type": link.relation_type, "notes": link.notes}, status=201 if created else 200)

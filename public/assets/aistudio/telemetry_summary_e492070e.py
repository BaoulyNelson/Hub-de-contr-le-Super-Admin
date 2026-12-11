"""
Endpoint de télémétrie « summary » (contrat v1.0) pour le Hub de contrôle Super-Admin.

INSTALLATION (dans chaque projet Django source)
-----------------------------------------------
1. Copier ce fichier dans une app existante, par exemple apps/noyau/telemetry_summary.py

2. config/urls.py :
       from apps.noyau.telemetry_summary import summary as telemetry_summary
       urlpatterns += [
           path("api/superadmin/telemetry/summary/", telemetry_summary, name="telemetry_summary"),
       ]

3. config/settings.py :
       TELEMETRY_TOKEN_SHA256 = os.getenv("TELEMETRY_TOKEN_SHA256", "")   # un ou plusieurs hash, séparés par des virgules
       TELEMETRY_ALLOWED_IPS = os.getenv("TELEMETRY_ALLOWED_IPS", "")     # optionnel : IP du Hub, séparées par des virgules
       TELEMETRY_PROJECT = {
           "code": "clairlivre",
           "name": "ClairLivre",
           "type": "accounting_saas",        # accounting_saas | education_erp | radio_media | generic_saas | other
           "environment": "production",      # production | staging | development
           "app_version": "2026.12.1",
       }

4. Générer un jeton (à faire UNE fois, sur votre PC) :
       python -c "import secrets,hashlib; t=secrets.token_urlsafe(48); print('JETON (à saisir dans le Hub) :', t); print('HASH (à mettre dans .env du projet) :', hashlib.sha256(t.encode()).hexdigest())"
   - Le jeton va uniquement dans le Hub.
   - Le hash va dans le .env du projet : TELEMETRY_TOKEN_SHA256=<hash>
   - Pour une rotation sans coupure : mettre l'ancien ET le nouveau hash, séparés par une virgule, puis retirer l'ancien.

5. Recharger l'application (Reload / touch du fichier WSGI), puis tester :
       curl -H "Authorization: Bearer <JETON>" https://votre-domaine/api/superadmin/telemetry/summary/

SÉCURITÉ
--------
- Désactivé par défaut : sans TELEMETRY_TOKEN_SHA256, l'endpoint répond 404 (comme s'il n'existait pas).
- Le jeton n'est jamais stocké en clair ; comparaison en temps constant.
- GET uniquement, réponses en Cache-Control: no-store, aucune donnée nominative.
- Appel de serveur à serveur : n'ajoutez PAS cette URL aux origines CORS.
- Si un en-tête Authorization n'arrive pas jusqu'à Django chez votre hébergeur, l'en-tête
  X-Telemetry-Token est accepté en remplacement.
- Limitation de débit simple basée sur le cache Django (approximative si plusieurs processus).
"""
import hashlib
import hmac
import logging
import time
from datetime import datetime, timedelta, timezone as dt_timezone

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.db import connection
from django.http import JsonResponse
from django.utils import timezone
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_GET

logger = logging.getLogger(__name__)

SCHEMA_VERSION = "1.0"
RATE_LIMIT_PER_MINUTE = 30


# --------------------------------------------------------------------------- #
#  Outils : réponse, authentification, limitation de débit
# --------------------------------------------------------------------------- #
def _json(data, status=200):
    response = JsonResponse(data, status=status, json_dumps_params={"ensure_ascii": False})
    response["Cache-Control"] = "no-store"
    response["X-Content-Type-Options"] = "nosniff"
    return response


def _csv_setting(name):
    raw = getattr(settings, name, "") or ""
    return [item.strip().lower() for item in raw.split(",") if item.strip()]


def _client_ip(request):
    return request.META.get("REMOTE_ADDR", "")


def _is_ip_allowed(request):
    allowed = _csv_setting("TELEMETRY_ALLOWED_IPS")
    return not allowed or _client_ip(request) in allowed


def _extract_token(request):
    header = request.META.get("HTTP_AUTHORIZATION", "")
    scheme, _, value = header.partition(" ")
    if scheme.lower() == "bearer" and value.strip():
        return value.strip()
    return request.META.get("HTTP_X_TELEMETRY_TOKEN", "").strip()


def _is_authorized(request):
    token = _extract_token(request)
    if not token:
        return False
    digest = hashlib.sha256(token.encode("utf-8")).hexdigest()
    authorized = False
    for expected in _csv_setting("TELEMETRY_TOKEN_SHA256"):
        # Pas de sortie anticipée : on compare avec tous les hash, en temps constant.
        authorized |= hmac.compare_digest(digest, expected)
    return authorized


def _is_rate_limited(ip):
    key = f"telemetry:rl:{ip}:{int(time.time() // 60)}"
    cache.add(key, 0, timeout=70)
    try:
        count = cache.incr(key)
    except ValueError:
        count = 1
    return count > RATE_LIMIT_PER_MINUTE


def _safe(collector):
    """Exécute un collecteur ; en cas d'erreur, renvoie None (section absente) sans rien divulguer."""
    try:
        return collector()
    except Exception as exc:  # noqa: BLE001
        logger.warning("Télémétrie : collecteur %s en échec (%s)", collector.__name__, type(exc).__name__)
        return None


def _money_list(rows):
    """rows : itérable de (devise, montant_en_unité_mineure) -> liste conforme au contrat."""
    return [{"currency": str(currency).upper(), "amount_minor": int(amount)} for currency, amount in rows if amount]


# --------------------------------------------------------------------------- #
#  Collecteurs (agrégats uniquement, jamais de données nominatives)
# --------------------------------------------------------------------------- #
def collect_health():
    started = time.perf_counter()
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
            cursor.fetchone()
        database_ok = True
    except Exception:  # noqa: BLE001
        database_ok = False
    latency_ms = round((time.perf_counter() - started) * 1000)
    return {
        "status": "ok" if database_ok else "down",
        "database_ok": database_ok,
        "db_latency_ms": latency_ms,
        "critical_errors_24h": None,   # ADAPTER : compter vos erreurs critiques si vous les journalisez en base
        "last_error_at": None,
    }


def collect_users():
    """Fonctionne avec le modèle utilisateur standard de Django. Les super-utilisateurs sont exclus."""
    user_model = get_user_model()
    comptes = user_model.objects.filter(is_superuser=False)
    limite = timezone.now() - timedelta(days=30)
    return {
        "total": comptes.count(),
        "active_30d": comptes.filter(is_active=True, last_login__gte=limite).count(),
        "mfa_enabled": None,        # ADAPTER si vous utilisez le 2FA
        "mfa_adoption_pct": None,
    }


def collect_tenants():
    """
    ADAPTER : exemple à décommenter et à adapter à VOS modèles et statuts.

    from django.db.models import Count, Q
    from apps.noyau.models import Entreprise            # <- votre modèle de tenant

    il_y_a_30j = timezone.now() - timedelta(days=30)
    agg = Entreprise.objects.aggregate(
        total=Count("id"),
        active=Count("id", filter=Q(statut="ACTIVE")),
        trial=Count("id", filter=Q(statut="ESSAI")),
        suspended=Count("id", filter=Q(statut="SUSPENDUE")),
        free=Count("id", filter=Q(statut="GRATUITE")),
        created_last_30d=Count("id", filter=Q(date_creation__gte=il_y_a_30j)),
    )
    return agg
    """
    return None   # None = « non supporté » : le Hub affichera « Non applicable »


def collect_subscriptions():
    """
    ADAPTER : exemple à décommenter et à adapter à VOS modèles.

    from django.db.models import Sum
    from apps.noyau.models import Abonnement, Paiement  # <- vos modèles

    maintenant = timezone.now()
    actifs = Abonnement.objects.filter(statut="ACTIF")
    mrr = (
        actifs.values_list("devise")
        .annotate(total=Sum("montant_mensuel_centimes"))      # ramener l'annuel à /12 avant de sommer
    )
    encaisse = (
        Paiement.objects.filter(statut="PAYE", date_paiement__gte=maintenant - timedelta(days=30))
        .values_list("devise").annotate(total=Sum("montant_centimes"))
    )
    return {
        "paid_active": actifs.count(),
        "trials_running": Abonnement.objects.filter(statut="ESSAI").count(),
        "trials_expiring_7d": Abonnement.objects.filter(
            statut="ESSAI", fin_essai__lte=maintenant + timedelta(days=7)).count(),
        "pending_payments": Paiement.objects.filter(statut="EN_VERIFICATION").count(),
        "overdue": Abonnement.objects.filter(statut="IMPAYE").count(),
        "mrr": _money_list(mrr),
        "collected_last_30d": _money_list(encaisse),
    }
    """
    return None


def collect_quotas():
    """ADAPTER : liste de {key, label, used, limit} ; limit = None si illimité."""
    return None


def collect_custom_metrics():
    """ADAPTER : compteurs agrégés propres au projet (jamais de détail). Ex. factures émises sur 30 jours."""
    return None


def build_alerts(health, subscriptions):
    alerts = []
    if health and health["status"] != "ok":
        alerts.append({
            "code": "database_down",
            "severity": "critical",
            "message": "La base de données ne répond pas correctement.",
            "count": 1,
        })
    if subscriptions and subscriptions.get("pending_payments"):
        n = subscriptions["pending_payments"]
        alerts.append({
            "code": "payments_pending",
            "severity": "warning",
            "message": f"{n} paiement(s) en attente de validation",
            "count": n,
        })
    return alerts


# --------------------------------------------------------------------------- #
#  Vue
# --------------------------------------------------------------------------- #
@never_cache
@require_GET
def summary(request):
    # Désactivé tant qu'aucun hash n'est configuré : l'endpoint « n'existe pas ».
    if not _csv_setting("TELEMETRY_TOKEN_SHA256"):
        return _json({"error": "not_found"}, status=404)

    if not _is_ip_allowed(request):
        return _json({"error": "forbidden"}, status=403)

    if _is_rate_limited(_client_ip(request)):
        response = _json({"error": "too_many_requests"}, status=429)
        response["Retry-After"] = "60"
        return response

    if not _is_authorized(request):
        response = _json({"error": "unauthorized"}, status=401)
        response["WWW-Authenticate"] = "Bearer"
        return response

    health = _safe(collect_health) or {
        "status": "down", "database_ok": False, "db_latency_ms": None,
        "critical_errors_24h": None, "last_error_at": None,
    }
    sections = {
        "tenants": _safe(collect_tenants),
        "subscriptions": _safe(collect_subscriptions),
        "users": _safe(collect_users),
        "quotas": _safe(collect_quotas),
        "custom_metrics": _safe(collect_custom_metrics),
    }

    # Un collecteur défaillant (≠ « non supporté ») est plus difficile à distinguer ici :
    # si la base est saine mais que la section users échoue, on signale « degraded ».
    if health["status"] == "ok" and sections["users"] is None:
        health["status"] = "degraded"

    payload = {
        "schema_version": SCHEMA_VERSION,
        "generated_at": datetime.now(dt_timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "project": dict(getattr(settings, "TELEMETRY_PROJECT", {})),
        "capabilities": ["health"] + [name for name, value in sections.items() if value is not None],
        "health": health,
    }
    for name, value in sections.items():
        if value is not None:
            payload[name] = value
    payload["alerts"] = build_alerts(health, sections["subscriptions"])

    return _json(payload)

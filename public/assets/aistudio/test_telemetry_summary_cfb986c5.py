"""
Tests de l'endpoint de télémétrie. À placer dans le dossier de tests de votre app
(adaptez l'import en haut si votre fichier ne s'appelle pas telemetry_summary.py).

Lancer : python manage.py test apps.noyau.test_telemetry_summary -v 2
"""
import hashlib

from django.core.cache import cache
from django.test import TestCase, override_settings

TOKEN = "jeton-de-test-0123456789"
TOKEN_HASH = hashlib.sha256(TOKEN.encode()).hexdigest()
URL = "/api/superadmin/telemetry/summary/"
PROJECT = {
    "code": "test",
    "name": "Projet test",
    "type": "generic_saas",
    "environment": "development",
    "app_version": "0.0.1",
}
INTERDITS = {"email", "password", "token", "secret", "iban", "invoice", "facture", "first_name", "last_name"}


def _toutes_les_cles(valeur):
    cles = set()
    if isinstance(valeur, dict):
        for k, v in valeur.items():
            cles.add(str(k).lower())
            cles |= _toutes_les_cles(v)
    elif isinstance(valeur, list):
        for item in valeur:
            cles |= _toutes_les_cles(item)
    return cles


@override_settings(TELEMETRY_TOKEN_SHA256=TOKEN_HASH, TELEMETRY_PROJECT=PROJECT, TELEMETRY_ALLOWED_IPS="")
class TelemetrySummaryTests(TestCase):
    def setUp(self):
        cache.clear()

    def test_sans_jeton_401(self):
        self.assertEqual(self.client.get(URL).status_code, 401)

    def test_mauvais_jeton_401(self):
        r = self.client.get(URL, HTTP_AUTHORIZATION="Bearer mauvais")
        self.assertEqual(r.status_code, 401)

    def test_post_refuse_405(self):
        r = self.client.post(URL, HTTP_AUTHORIZATION=f"Bearer {TOKEN}")
        self.assertEqual(r.status_code, 405)

    def test_bon_jeton_200_et_contrat(self):
        r = self.client.get(URL, HTTP_AUTHORIZATION=f"Bearer {TOKEN}")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r["Cache-Control"], "no-store")
        data = r.json()
        self.assertEqual(data["schema_version"], "1.0")
        self.assertTrue(data["generated_at"].endswith("Z"))
        self.assertEqual(data["project"]["code"], "test")
        self.assertIn(data["health"]["status"], {"ok", "degraded", "down"})
        self.assertIn("health", data["capabilities"])

    def test_en_tete_alternatif_accepte(self):
        r = self.client.get(URL, HTTP_X_TELEMETRY_TOKEN=TOKEN)
        self.assertEqual(r.status_code, 200)

    def test_aucune_donnee_sensible_dans_la_reponse(self):
        data = self.client.get(URL, HTTP_AUTHORIZATION=f"Bearer {TOKEN}").json()
        self.assertFalse(_toutes_les_cles(data) & INTERDITS)

    @override_settings(TELEMETRY_TOKEN_SHA256="")
    def test_desactive_sans_hash_404(self):
        r = self.client.get(URL, HTTP_AUTHORIZATION=f"Bearer {TOKEN}")
        self.assertEqual(r.status_code, 404)

    @override_settings(TELEMETRY_ALLOWED_IPS="203.0.113.7")
    def test_ip_non_autorisee_403(self):
        r = self.client.get(URL, HTTP_AUTHORIZATION=f"Bearer {TOKEN}")
        self.assertEqual(r.status_code, 403)

    def test_limitation_de_debit_429(self):
        statuts = [
            self.client.get(URL, HTTP_AUTHORIZATION=f"Bearer {TOKEN}").status_code for _ in range(35)
        ]
        self.assertIn(429, statuts)

    @override_settings(TELEMETRY_TOKEN_SHA256=f"{'0' * 64},{TOKEN_HASH}")
    def test_rotation_plusieurs_hash(self):
        r = self.client.get(URL, HTTP_AUTHORIZATION=f"Bearer {TOKEN}")
        self.assertEqual(r.status_code, 200)

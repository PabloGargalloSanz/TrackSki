from datetime import datetime, timezone
from decimal import Decimal
import unittest
from pathlib import Path
from unittest.mock import Mock

from app.scrapers.snow.astun_candanchu import (
    parse_astun_candanchu_snow_report, AstunCandanchuSnowScraper,
    ASTUN_CANDANCHU_RESORTS,
)


class AstunCandanchuSnowScraperTest(unittest.TestCase):
    def test_fetches_real_lift_totals_separately_for_each_resort(self) -> None:
        lifts = (Path(__file__).parent / "fixtures" / "astun_candanchu_lifts.html").read_text(encoding="utf-8")
        for resort, expected in zip(ASTUN_CANDANCHU_RESORTS, [(10, 16), (13, 22)]):
            with self.subTest(resort=resort.name):
                pistes_response = Mock()
                pistes_response.text = '''
                <span id="1_LabDatoRemontesR">10</span>
                <span id="1_LabDatoRemontesRCan">14</span>
                <span id="1_RepPistasVerdes_LabDatoEstadoVerde_0">Abierta</span>
                <span id="1_RepPistasVerdesCan_LabDatoEstadoVerde_0">Abierta</span>
                '''
                lifts_response = Mock()
                lifts_response.text = lifts
                details_response = Mock()
                details_response.text = (Path(__file__).parent / "fixtures" / "astun_candanchu_full_report.html").read_text(encoding="utf-8")
                client = Mock()
                client.get.side_effect = [pistes_response, lifts_response, details_response]
                report = AstunCandanchuSnowScraper(client).get_current(resort)
                self.assertEqual((report.open_lifts, report.total_lifts), expected)
                self.assertLessEqual(report.open_lifts, report.total_lifts)
                self.assertEqual((report.green_trails.open, report.green_trails.total), (1, 1))
                self.assertEqual(report.access_status, "Estacion abierta")
                self.assertEqual(report.total_km, Decimal("50") if resort.name == "Astún" else Decimal("50.5"))
                if resort.name == "Astún":
                    self.assertEqual(report.open_km, Decimal("19"))
                    self.assertEqual((report.snow_depth_min_cm, report.snow_depth_max_cm), (20, 20))
                    self.assertEqual(report.avalanche_risk, 1)
                else:
                    self.assertEqual(report.open_km, Decimal("25"))
                    self.assertEqual((report.snow_depth_min_cm, report.snow_depth_max_cm), (15, 50))
                    self.assertEqual(report.avalanche_risk, 2)

    def test_zero_open_km_is_known_even_without_total(self) -> None:
        report = parse_astun_candanchu_snow_report(
            '<span id="1_lblMovilKm">0</span><span id="1_lblMovilAccesos">Abierto</span>',
            "Astún",
        )
        self.assertEqual(report.open_km, Decimal("0"))
        self.assertIsNone(report.total_km)

    def test_current_repeaters_keep_resorts_separate(self) -> None:
        html = """
        <div id="1_pnlEstadoEstacion">Abierta</div>
        <div id="1_pnlEstadoEstacionCan">Cerrada</div>
        <table><tr><td><span id="1_RepPistasVerdes_LabDatoEstadoVerde_0">Abierta</span></td></tr></table>
        <span id="1_RepPistasRojo_LabDatoEstadoRojo_0">Parcialmente abierta</span>
        <span id="1_RepPistasRojo_LabDatoEstadoRojo_1">En proceso</span>
        <span id="1_RepPistasAzul_LabDatoEstadoAzul_0">Abierta</span>
        <span id="1_RepPistasNegro_LabDatoEstadoNegro_0">Cerrada</span>
        <span id="1_RepPistasVerdesCan_LabDatoEstadoVerde_0">Cerrada</span>
        <p>Estacion cerrada por fin de temporada</p>
        """
        report = parse_astun_candanchu_snow_report(html, "Astún")
        self.assertEqual(report.access_status, "Estacion abierta")
        self.assertEqual(report.green_trails.open, 1)
        self.assertEqual(report.green_trails.total, 1)
        self.assertEqual(report.red_trails.open, 1)
        self.assertEqual(report.red_trails.total, 2)
        self.assertEqual(report.blue_trails.open, 1)
        self.assertEqual(report.black_trails.total, 1)
        other = parse_astun_candanchu_snow_report(html, "Candanchú")
        self.assertEqual(other.access_status, "Estacion cerrada")

    def test_rejects_unrecognized_page(self) -> None:
        with self.assertRaises(ValueError):
            parse_astun_candanchu_snow_report("<html>Maintenance</html>", "Astún")

    def test_parses_astun_mobile_fields_and_trails(self) -> None:
        html = """
        <section>
          <span id="1_LabDatoRemontesR">10 / 15</span>
          <span id="1_lblMovilKm">32,5 / 50</span>
          <span id="1_lblMovilEspesorMin">20 cm</span>
          <span id="1_lblMovilEspesorMax">80 cm</span>
          <span id="1_lblMovilRiesgo">2</span>
          <span id="1_lblMovilAccesos">Accesos abiertos</span>
          <table id="RepPistasVerdes">
            <tr><th>Pista</th><th>Estado</th></tr>
            <tr><td>Pista 1</td><td class="estado_abierto">Abierta</td></tr>
            <tr><td>Pista 2</td><td>Cerrada</td></tr>
          </table>
          <table id="RepPistasAzules">
            <tr><td>Pista 3</td><td class="text-success">Abierta</td></tr>
          </table>
        </section>
        """

        report = parse_astun_candanchu_snow_report(
            html,
            "Astún",
            reported_at=datetime(2026, 9, 16, 10, 0, tzinfo=timezone.utc),
        )

        self.assertEqual(report.open_lifts, 10)
        self.assertEqual(report.total_lifts, 15)
        self.assertEqual(report.open_km, Decimal("32.5"))
        self.assertEqual(report.total_km, Decimal("50"))
        self.assertEqual(report.snow_depth_min_cm, 20)
        self.assertEqual(report.snow_depth_max_cm, 80)
        self.assertEqual(report.avalanche_risk, 2)
        self.assertEqual(report.access_status, "Accesos abiertos")
        self.assertEqual(report.green_trails.open, 1)
        self.assertEqual(report.green_trails.total, 2)
        self.assertEqual(report.blue_trails.open, 1)
        self.assertEqual(report.blue_trails.total, 1)
        self.assertEqual(report.data_source, "astun_candanchu")
        self.assertTrue(report.is_verified)

    def test_parses_candanchu_fields(self) -> None:
        html = """
        <section>
          <span id="1_LabDatoRemontesRCan">8 / 20</span>
          <span id="1_lblMovilKmCan">25 / 42</span>
          <span id="1_lblMovilEspesorMinCan">15 cm</span>
          <span id="1_lblMovilEspesorMaxCan">60 cm</span>
          <span id="1_lblMovilRiesgoCan">3</span>
          <span id="1_lblMovilAccesosCan">Estacion abierta</span>
        </section>
        """

        report = parse_astun_candanchu_snow_report(html, "Candanchú")

        self.assertEqual(report.open_lifts, 8)
        self.assertEqual(report.total_lifts, 20)
        self.assertEqual(report.open_km, Decimal("25"))
        self.assertEqual(report.total_km, Decimal("42"))
        self.assertEqual(report.access_status, "Estacion abierta")

    def test_returns_closed_status_when_expected_fields_are_missing(self) -> None:
        html = """
        <section>
          <h1>Parte de nieve</h1>
          <p>Estacion cerrada por fin de temporada.</p>
        </section>
        """

        report = parse_astun_candanchu_snow_report(html, "Astún")

        self.assertEqual(report.open_lifts, 0)
        self.assertEqual(report.total_lifts, 0)
        self.assertEqual(report.open_km, Decimal("0"))
        self.assertEqual(report.total_km, Decimal("0"))
        self.assertEqual(report.access_status, "Estacion cerrada")

    def test_closed_status_forces_counters_to_zero(self) -> None:
        html = """
        <section>
          <span id="1_LabDatoRemontesR">15</span>
          <span id="1_lblMovilAccesos">Estacion cerrada</span>
        </section>
        """

        report = parse_astun_candanchu_snow_report(html, "Astún")

        self.assertEqual(report.open_lifts, 0)
        self.assertEqual(report.total_lifts, 0)
        self.assertEqual(report.open_km, Decimal("0"))
        self.assertEqual(report.total_km, Decimal("0"))
        self.assertEqual(report.access_status, "Estacion cerrada")


if __name__ == "__main__":
    unittest.main()

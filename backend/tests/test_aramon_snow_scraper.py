import unittest
import httpx
from unittest.mock import Mock
from datetime import datetime, timezone
from decimal import Decimal

from app.scrapers.snow.aramon import parse_aramon_snow_report, AramonSnowScraper, ARAMON_RESORTS
from app.scrapers.snow.base import SnowScraperResort


class AramonSnowScraperTest(unittest.TestCase):
    def test_reference_totals_for_reports_without_total(self) -> None:
        for name, total in [("Cerler", "81"), ("Formigal", "143"), ("Panticosa", "39"), ("Valdelinares", "17")]:
            with self.subTest(name=name):
                client = Mock()
                client.get.return_value.text = '''<div class="item-stats">
                <p class="item-stats__value">9 km</p>
                <p class="item-stats__label">Kilómetros esquiables</p></div>'''
                scraper = AramonSnowScraper(client)
                resort = SnowScraperResort(0, name, "https://example.com/report")
                report = scraper.get_current(resort)
                self.assertEqual(report.open_km, Decimal("9"))
                self.assertEqual(report.total_km, Decimal(total))
                client.get.return_value.text = "<p>Estacion cerrada</p>"
                self.assertEqual(scraper.get_current(resort).total_km, Decimal(total))

    def test_explicit_report_total_takes_priority(self) -> None:
        client = Mock()
        client.get.return_value.text = '''<div class="item-stats">
        <p class="item-stats__value">9 / 82 km</p>
        <p class="item-stats__label">Kilómetros esquiables</p></div>'''
        self.assertEqual(AramonSnowScraper(client).get_current(ARAMON_RESORTS[0]).total_km, Decimal("82"))

    def test_retries_transient_timeouts(self) -> None:
        client = Mock()
        response = Mock()
        response.text = "<p>Estacion cerrada</p>"
        client.get.side_effect = [httpx.ConnectTimeout("handshake"), httpx.ReadTimeout("read"), response]
        report = AramonSnowScraper(client).get_current(ARAMON_RESORTS[0])
        self.assertEqual(report.access_status, "Estacion cerrada")
        self.assertEqual(client.get.call_count, 3)

    def test_stops_after_three_timeouts(self) -> None:
        client = Mock()
        client.get.side_effect = httpx.ConnectTimeout("handshake")
        with self.assertRaises(httpx.ConnectTimeout):
            AramonSnowScraper(client).get_current(ARAMON_RESORTS[0])
        self.assertEqual(client.get.call_count, 3)

    def test_follows_redirects(self) -> None:
        client = Mock()
        client.get.return_value.text = "<p>Estacion cerrada</p>"
        AramonSnowScraper(client).get_current(ARAMON_RESORTS[0])
        client.get.assert_called_once_with(ARAMON_RESORTS[0].url, follow_redirects=True)

    def test_parses_common_snow_report_items(self) -> None:
        html = """
        <ul>
          <li class="snow-report__item">
            <p class="snow-report__title">Remontes abiertos</p>
            <p class="snow-report__num">12 / 21</p>
            <p class="snow-report__info">Remontes disponibles</p>
          </li>
          <li class="snow-report__item">
            <p class="snow-report__title">Kilómetros esquiables</p>
            <p class="snow-report__num">43,5 / 145</p>
          </li>
          <li class="snow-report__item">
            <p class="snow-report__title">Espesor de la nieve</p>
            <p class="snow-report__num">20 - 75 cm</p>
          </li>
        </ul>
        <div class="snow-report__footer">
          <p class="snow-report__footer-txt">Riesgo de aludes 2/5 limitado</p>
        </div>
        """

        report = parse_aramon_snow_report(
            html,
            reported_at=datetime(2026, 9, 14, 10, 0, tzinfo=timezone.utc),
        )

        self.assertEqual(report.open_lifts, 12)
        self.assertEqual(report.total_lifts, 21)
        self.assertEqual(report.open_km, Decimal("43.5"))
        self.assertEqual(report.total_km, Decimal("145"))
        self.assertEqual(report.snow_depth_min_cm, 20)
        self.assertEqual(report.snow_depth_max_cm, 75)
        self.assertEqual(report.avalanche_risk, 2)
        self.assertEqual(report.data_source, "aramon")
        self.assertTrue(report.is_verified)

    def test_returns_closed_status_when_expected_items_are_missing(self) -> None:
        html = """
        <section>
          <h6>Parte de nieve diario</h6>
          <p>Emitido a las 16:39 h del 5 de abril de 2026</p>
          <p>Observaciones</p>
          <p>Estacion cerrada</p>
          <p>Temporada de esqui 2025-2026 finalizada.</p>
        </section>
        """

        report = parse_aramon_snow_report(html)

        self.assertEqual(report.open_lifts, 0)
        self.assertEqual(report.total_lifts, 0)
        self.assertEqual(report.open_km, Decimal("0"))
        self.assertEqual(report.total_km, Decimal("0"))
        self.assertEqual(report.access_status, "Estacion cerrada")

    def test_rejects_page_when_expected_items_are_missing(self) -> None:
        html = """
        <section>
          <h6>Parte de nieve diario</h6>
          <p>Disponible proximamente</p>
        </section>
        """

        with self.assertRaises(ValueError):
            parse_aramon_snow_report(html)

    def test_current_markup_uses_resort_totals_not_sector_totals(self) -> None:
        html = '''
        <div class="item-stats"><p class="item-stats__value">6</p>
        <p class="item-stats__label">Remontes abiertos</p></div>
        <div class="score-list__header"><p class="score-list__title">Remontes</p>
        <p class="score-list__value"><span>6</span> / <span>19</span></p></div>
        <div class="score-item"><span class="score-item__text">Pistas verdes</span>
        <span class="score-item__value"><span>1</span> / <span>10</span></span></div>
        <div class="score-list__header"><p class="score-list__title">Remontes</p>
        <p class="score-list__value"><span>4</span> / <span>10</span></p></div>
        '''
        report = parse_aramon_snow_report(html)
        self.assertEqual((report.open_lifts, report.total_lifts), (6, 19))
        self.assertEqual((report.green_trails.open, report.green_trails.total), (1, 10))
        self.assertEqual(report.access_status, "Estacion abierta")

    def test_current_km_and_avalanche_risk(self) -> None:
        for km in ("9", "9,5", "0"):
            with self.subTest(km=km):
                html = f'''
                <div class="item-stats item-stats--column">
                  <div class="item-stats__head"><p class="item-stats__value">{km} km</p></div>
                  <div class="item-stats__info"><p class="item-stats__label">Kilómetros esquiables</p></div>
                </div>
                <div class="score-item score-item--sm">
                  <span class="score-item__text">Riesgo aludes</span>
                  <div class="tag-legend tag-legend--fill"><span class="score-item__value">1. Débil</span></div>
                </div>
                <div class="score-item"><span class="score-item__text">Riesgo aludes</span>
                  <span class="score-item__value">3. Notable</span></div>
                '''
                report = parse_aramon_snow_report(html)
                self.assertEqual(report.open_km, Decimal(km.replace(",", ".")))
                self.assertIsNone(report.total_km)
                self.assertEqual(report.avalanche_risk, 1)

    def test_missing_avalanche_risk_does_not_read_other_counters(self) -> None:
        html = '''<div class="item-stats"><p class="item-stats__value">9 km</p>
        <p class="item-stats__label">Kilómetros esquiables</p></div>
        <div class="score-item"><span class="score-item__text">Riesgo aludes</span>
        <span class="score-item__value">Sin datos</span></div><p>Pistas 2/5</p>'''
        self.assertIsNone(parse_aramon_snow_report(html).avalanche_risk)


if __name__ == "__main__":
    unittest.main()

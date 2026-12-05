from decimal import Decimal

# Checked 2026-12-05. These are resort capacities, not daily opening figures.
# https://www.aramon.com/cerler/conoce-la-estacion-cerler.html
# https://www.aramon.com/valdelinares/conoce-la-estacion-valdelinares.html
# https://www.turismodearagon.com/ficha/aramon-formigal-panticosa/
# Formigal: 182 km combined domain minus Panticosa's 39 km.
REFERENCE_TOTAL_KM = {
    "Cerler": Decimal("81"),
    "Formigal": Decimal("143"),
    "Panticosa": Decimal("39"),
    "Valdelinares": Decimal("17"),
}


def reference_total_km(name: str) -> Decimal | None:
    return REFERENCE_TOTAL_KM.get(name)

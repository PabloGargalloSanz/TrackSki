from pydantic import BaseModel
from decimal import Decimal


class Coordinates(BaseModel):
    latitude: float
    longitude: float


class Resort(BaseModel):
    reference_total_km: Decimal | None = None
    id: int
    name: str
    country: str
    region: str | None
    location: Coordinates
    data_source: str
    is_verified: bool

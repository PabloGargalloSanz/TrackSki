import Link from "next/link";
import { notFound } from "next/navigation";

import {
  getResortMap,
  getResortSummary,
  type ResortAccessRoad,
  type ResortMap,
  type RoadIncident,
} from "../../../lib/api";
import { ResortAccessMap } from "./ResortAccessMap";

export const dynamic = "force-dynamic";

type ResortDetailPageProps = {
  params: Promise<{ id: string }>;
};

const SHOW_ACCESS_MAP = false;

const severityOrder = ["critical", "high", "medium", "low", "unknown"];

const severityLabels: Record<string, string> = {
  critical: "Criticas",
  high: "Altas",
  medium: "Medias",
  low: "Leves",
  unknown: "Sin clasificar",
};

const accessStatusLabels: Record<string, string> = {
  open: "Abierto",
  caution: "Precaucion",
  affected: "Peligro",
  chains: "Peligro",
  closed: "Cerrado",
  unknown: "Sin datos",
};

const weatherIcons: Record<string, string> = {
  clear: "/weather/clear.svg",
  partlyClear: "/weather/partly-clear.svg",
  partlyCloudy: "/weather/partly-cloudy.svg",
  cloud: "/weather/cloud.svg",
  rainLight: "/weather/rain-light.svg",
  rain: "/weather/rain.svg",
  rainHeavy: "/weather/rain-heavy.svg",
  snow: "/weather/snow.svg",
  storm: "/weather/storm.svg",
  fog: "/weather/fog.svg",
};

function weatherIconType(weather: string | null): keyof typeof weatherIcons {
  const normalizedWeather = weather?.toLocaleLowerCase("es-ES") ?? "";

  if (normalizedWeather.includes("tormenta")) {
    return "storm";
  }
  if (
    normalizedWeather.includes("nieve") ||
    normalizedWeather.includes("nevada")
  ) {
    return "snow";
  }
  if (
    normalizedWeather.includes("lluvia") ||
    normalizedWeather.includes("llovizna") ||
    normalizedWeather.includes("chubasco")
  ) {
    if (
      normalizedWeather.includes("moderada") ||
      normalizedWeather.includes("fuerte") ||
      normalizedWeather.includes("intensa")
    ) {
      return "rainHeavy";
    }
    if (
      normalizedWeather.includes("ligera") ||
      normalizedWeather.includes("leve") ||
      normalizedWeather.includes("llovizna")
    ) {
      return "rainLight";
    }
    return "rain";
  }
  if (normalizedWeather.includes("niebla")) {
    return "fog";
  }
  if (
    normalizedWeather.includes("principalmente despejado") ||
    normalizedWeather.includes("poco nuboso")
  ) {
    return "partlyClear";
  }
  if (
    normalizedWeather.includes("parcialmente nuboso") ||
    normalizedWeather.includes("parcialmente cubierto")
  ) {
    return "partlyCloudy";
  }
  if (
    normalizedWeather.includes("despejado") &&
    !normalizedWeather.includes("nuboso")
  ) {
    return "clear";
  }
  if (
    normalizedWeather.includes("cubierto") ||
    normalizedWeather.includes("nuboso") ||
    normalizedWeather.includes("nublado")
  ) {
    return "cloud";
  }

  return "cloud";
}

function formatForecastDate(value: string): string {
  return new Intl.DateTimeFormat("es-ES", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "Europe/Madrid",
  }).format(new Date(`${value}T12:00:00Z`));
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("es-ES", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Europe/Madrid",
  }).format(new Date(value));
}

function valueOrDash(value: number | string | null, suffix = ""): string {
  return value === null ? "-" : `${value}${suffix}`;
}

function compactNumber(value: number | null): string {
  return value === null ? "-" : new Intl.NumberFormat("es-ES").format(value);
}

function isClosedSnowReport(accessStatus: string | null): boolean {
  return accessStatus?.toLocaleLowerCase("es-ES").includes("cerrada") ?? false;
}

function kmRange(incident: RoadIncident): string {
  const { start_km: start, end_km: end } = incident;

  if (start === null && end === null) {
    return "Tramo sin km informado";
  }

  const startKm = Math.round(start ?? end ?? 0);
  const endKm = end === null ? null : Math.round(end);

  if (endKm === null || startKm === endKm) {
    return `km ${startKm}`;
  }

  return `km ${startKm} - ${endKm}`;
}

function incidentTitle(incident: RoadIncident): string {
  return incident.road_code ?? "Carretera sin codigo";
}

function incidentSummary(incident: RoadIncident): string {
  return `${incidentTypeLabel(incident)} - ${kmRange(incident)}`;
}

function groupIncidentsBySeverity(incidents: RoadIncident[]) {
  return severityOrder
    .map((severity) => ({
      severity,
      label: severityLabels[severity],
      incidents: incidents.filter((incident) => incident.severity === severity),
    }))
    .filter((group) => group.incidents.length > 0);
}

function accessStatusLabel(status: string): string {
  return accessStatusLabels[status] ?? status;
}

function incidentsForRoad(
  road: ResortAccessRoad,
  incidents: RoadIncident[],
): RoadIncident[] {
  return incidents.filter((incident) => incident.road_id === road.road.id);
}

function roadAccessStatus(incidents: RoadIncident[]): {
  label: string;
  tone: string;
} {
  if (incidents.length === 0) {
    return { label: "Abierto", tone: "open" };
  }

  if (
    incidents.some(
      (incident) =>
        incident.incident_type === "road_closed" &&
        ["critical", "high"].includes(incident.severity),
    )
  ) {
    return { label: "Cerrado", tone: "closed" };
  }

  if (
    incidents.some((incident) => ["critical", "high"].includes(incident.severity))
  ) {
    return { label: "Peligro", tone: "danger" };
  }

  return { label: "Precaucion", tone: "warning" };
}

function accessProblemSummary(incidents: RoadIncident[]): string {
  if (incidents.length === 0) {
    return "";
  }

  const labels = incidents.map((incident) => incidentTypeLabel(incident));
  const uniqueLabels = Array.from(new Set(labels));

  return uniqueLabels.slice(0, 3).join(", ");
}

function incidentTypeLabel(incident: RoadIncident): string {
  const labels: Record<string, string> = {
    road_closed: "Corte de carretera",
    chains_required: "Cadenas",
    snow: "Nieve",
    ice: "Hielo",
    hail: "Granizo",
    roadworks: "Obras",
    accident: "Accidente",
    restriction: "Restriccion",
    congestion: "Retencion",
    obstruction: "Obstaculo",
    weather: "Meteorologia",
  };

  return labels[incident.incident_type] ?? incident.title ?? incident.incident_type;
}

export default async function ResortDetailPage({
  params,
}: ResortDetailPageProps) {
  const { id } = await params;
  const resortId = Number(id);

  if (!Number.isInteger(resortId) || resortId <= 0) {
    notFound();
  }

  let summary;
  let mapData: ResortMap | null = null;

  try {
    if (SHOW_ACCESS_MAP) {
      [summary, mapData] = await Promise.all([
        getResortSummary(resortId),
        getResortMap(resortId),
      ]);
    } else {
      summary = await getResortSummary(resortId);
    }
  } catch (error) {
    console.error(`No se pudo cargar el resumen de la estacion ${id}:`, error);

    return (
      <main className="page">
        <Link className="back-link" href="/">
          Volver a estaciones
        </Link>
        <section className="status-panel" role="alert">
          <h1>No se pudo cargar la estacion</h1>
          <p>Comprueba que la API este disponible e intentalo de nuevo.</p>
        </section>
      </main>
    );
  }

  if (!summary) {
    notFound();
  }

  const {
    resort,
    latest_snow_report: snow,
    latest_weather_report: weather,
    weather_forecasts: forecasts,
    weather_alerts: alerts,
    access_status: accessStatus,
  } = summary;
  const incidentGroups = groupIncidentsBySeverity(accessStatus.incidents);
  const isSnowReportClosed = snow ? isClosedSnowReport(snow.access_status) : false;
  const totalKm = Number(snow?.total_km) > 0 ? snow!.total_km : resort.reference_total_km;

  return (
    <main className="page">
      <Link className="back-link" href="/">
        Volver a estaciones
      </Link>

      <header className="detail-header">
        <div>
          <p className="eyebrow">TrackSki</p>
          <h1>{resort.name}</h1>
          <p className="lead">
            {resort.region ? `${resort.region}, ` : ""}
            {resort.country}
          </p>
        </div>
      </header>

      <div className="detail-grid">
        <section className="detail-section">
          <div className="section-heading">
            <h2>Nieve y pistas</h2>
            {snow && <time dateTime={snow.reported_at}>Parte del {formatDate(snow.reported_at)}</time>}
          </div>
          {snow ? (
            <>
              {isSnowReportClosed && (
                <div className="snow-status-banner">
                  <strong>{snow.access_status}</strong>
                </div>
              )}
              {!isSnowReportClosed && (
                <>
                  <dl className="metric-grid">
                    <div>
                      <dt>Remontes</dt>
                      <dd>
                        {snow.open_lifts} / {snow.total_lifts}
                      </dd>
                    </div>
                    <div>
                      <dt>Kilometros abiertos</dt>
                      <dd>
                          {!totalKm
                            ? `${snow.open_km} km`
                            : `${compactNumber(Number(snow.open_km))} / ${compactNumber(Number(totalKm))} km`}
                      </dd>
                    </div>
                    <div>
                      <dt>Espesor minimo</dt>
                      <dd>{valueOrDash(snow.snow_depth_min_cm, " cm")}</dd>
                    </div>
                    <div>
                      <dt>Espesor maximo</dt>
                      <dd>{valueOrDash(snow.snow_depth_max_cm, " cm")}</dd>
                    </div>
                    <div>
                      <dt>Riesgo de aludes</dt>
                      <dd>{valueOrDash(snow.avalanche_risk, " / 5")}</dd>
                    </div>
                    <div>
                      <dt>Acceso</dt>
                      <dd>{snow.access_status ?? "-"}</dd>
                    </div>
                  </dl>
                  <dl className="trail-grid">
                    <div>
                      <dt><span className="trail-icon trail-icon--green" aria-hidden="true" />Verdes</dt>
                      <dd>{snow.green_trails.open} / {snow.green_trails.total}</dd>
                    </div>
                    <div>
                      <dt><span className="trail-icon trail-icon--blue" aria-hidden="true" />Azules</dt>
                      <dd>{snow.blue_trails.open} / {snow.blue_trails.total}</dd>
                    </div>
                    <div>
                      <dt><span className="trail-icon trail-icon--red" aria-hidden="true" />Rojas</dt>
                      <dd>{snow.red_trails.open} / {snow.red_trails.total}</dd>
                    </div>
                    <div>
                      <dt><span className="trail-icon trail-icon--black" aria-hidden="true" />Negras</dt>
                      <dd>{snow.black_trails.open} / {snow.black_trails.total}</dd>
                    </div>
                  </dl>
                </>
              )}
            </>
          ) : (
            <div className="snow-status-banner" title="Sin parte de nieve disponible; cerrada por defecto">
              <strong>Estacion cerrada</strong>
            </div>
          )}
        </section>

        <section className="detail-section">
          <div className="section-heading">
            <h2>Meteorologia</h2>
            {weather && <time>{formatDate(weather.reported_at)}</time>}
          </div>
          {weather ? (
            <>
              <dl className="metric-grid">
                <div>
                  <dt>Estado</dt>
                  <dd>{weather.weather ?? "-"}</dd>
                </div>
                <div>
                  <dt>Temperatura</dt>
                  <dd>{valueOrDash(weather.temperature_celsius, " C")}</dd>
                </div>
                <div>
                  <dt>Viento</dt>
                  <dd>{valueOrDash(weather.wind_speed_kmh, " km/h")}</dd>
                </div>
                <div>
                  <dt>Direccion</dt>
                  <dd>{weather.wind_direction ?? "-"}</dd>
                </div>
                <div>
                  <dt>Precipitacion</dt>
                  <dd>{valueOrDash(weather.precipitation_mm, " mm")}</dd>
                </div>
                <div>
                  <dt>Visibilidad</dt>
                  <dd>{valueOrDash(weather.visibility_m, " m")}</dd>
                </div>
              </dl>

              <div className="subsection">
                <div className="subsection-heading">
                  <h3>Avisos meteorologicos</h3>
                  <span>{alerts.length}</span>
                </div>
                {alerts.length > 0 ? (
                  <div className="compact-list">
                    {alerts.map((alert) => (
                      <article className="compact-row" key={alert.id}>
                        <div>
                          <div className="inline-heading">
                            <span
                              className={`severity-pill severity-pill--${alert.level}`}
                            >
                              {alert.level}
                            </span>
                            <h4>{alert.event}</h4>
                          </div>
                          <p>{alert.headline ?? alert.description ?? alert.area}</p>
                          <p className="meta-line">{alert.area}</p>
                        </div>
                        <div className="alert-validity">
                          {alert.onset && <time>Desde {formatDate(alert.onset)}</time>}
                          {alert.expires && (
                            <time>Hasta {formatDate(alert.expires)}</time>
                          )}
                        </div>
                      </article>
                    ))}
                  </div>
                ) : (
                  <p className="empty-message">
                    Sin avisos meteorologicos activos.
                  </p>
                )}
              </div>

            </>
          ) : (
            <p className="empty-message">
              No hay datos meteorologicos disponibles.
            </p>
          )}
        </section>
      </div>

      <section className="detail-section forecast-section">
        <div className="section-heading">
          <h2>Prevision meteorologica</h2>
        </div>
        {forecasts.length > 0 ? (
          <div className="forecast-card-list">
            {forecasts.map((forecast) => (
              <article className="forecast-card" key={forecast.id}>
                <div className="forecast-card__header">
                  <img
                    alt=""
                    aria-hidden="true"
                    src={weatherIcons[weatherIconType(forecast.weather)]}
                  />
                  <h3>{formatForecastDate(forecast.forecast_date)}</h3>
                </div>
                <p>{forecast.weather ?? "Sin estado informado"}</p>
                <dl>
                  <div>
                    <dt>Temp.</dt>
                    <dd>
                      {compactNumber(forecast.temperature_min_celsius)} /{" "}
                      {compactNumber(forecast.temperature_max_celsius)} C
                    </dd>
                  </div>
                  <div>
                    <dt>Nieve</dt>
                    <dd>{compactNumber(forecast.snowfall_cm)} cm</dd>
                  </div>
                  <div>
                    <dt>Lluvia</dt>
                    <dd>{compactNumber(forecast.precipitation_mm)} mm</dd>
                  </div>
                  <div>
                    <dt>Viento</dt>
                    <dd>{compactNumber(forecast.wind_speed_max_kmh)} km/h</dd>
                  </div>
                </dl>
              </article>
            ))}
          </div>
        ) : (
          <p className="empty-message">
            No hay prevision meteorologica disponible.
          </p>
        )}
      </section>

      {SHOW_ACCESS_MAP && mapData && <ResortAccessMap mapData={mapData} />}

      <div className="access-grid">
        <section className="detail-section roads-section">
          <div className="section-heading">
            <h2>Accesos por carretera</h2>
            <strong
              className={`status-chip status-chip--${accessStatus.overall_status}`}
            >
              {accessStatusLabel(accessStatus.overall_status)}
            </strong>
          </div>
          {accessStatus.roads.length > 0 ? (
            <div className="road-list">
              {accessStatus.roads.map((accessRoad) => {
                const roadIncidents = incidentsForRoad(
                  accessRoad,
                  accessStatus.incidents,
                );
                const status = roadAccessStatus(roadIncidents);
                const latestIncident = roadIncidents[0];
                const problemSummary = accessProblemSummary(roadIncidents);

                return (
                  <article className="road-row" key={accessRoad.id}>
                    <div>
                      <h3>{accessRoad.road.name ?? accessRoad.road.code}</h3>
                      {problemSummary && <p>{problemSummary}</p>}
                    </div>
                    <div className="road-status">
                      <strong className={`status-dot status-dot--${status.tone}`}>
                        {status.label}
                      </strong>
                      {latestIncident && (
                        <time>{formatDate(latestIncident.updated_at)}</time>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <p className="empty-message">
              No hay carreteras asociadas a esta estacion.
            </p>
          )}

          {accessStatus.alternatives.length > 0 && (
            <div className="alternative-list">
              <h3>Alternativas</h3>
              {accessStatus.alternatives.map((alternative) => (
                <article className="alternative-row" key={alternative.id}>
                  <h4>{alternative.title}</h4>
                  <p>{alternative.description}</p>
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="detail-section incidents-section">
          <div className="section-heading">
            <h2>Incidencias de carretera</h2>
            <span className="count-badge">{accessStatus.incidents.length}</span>
          </div>

          {incidentGroups.length > 0 ? (
            <div className="incident-group-list">
              {incidentGroups.map((group) => (
                <details
                  className="incident-group"
                  key={group.severity}
                  open={group.severity === "critical" || group.severity === "high"}
                >
                  <summary>
                    <span
                      className={`severity-pill severity-pill--${group.severity}`}
                    >
                      {group.label}
                    </span>
                    <span>{group.incidents.length}</span>
                  </summary>
                  <div className="incident-list">
                    {group.incidents.map((incident) => (
                      <article className="incident-row" key={incident.id}>
                        <div>
                          <h4>{incidentTitle(incident)}</h4>
                          <p className="meta-line">{incidentSummary(incident)}</p>
                        </div>
                        <div className="road-status">
                          <strong>{incident.status}</strong>
                          <time>{formatDate(incident.updated_at)}</time>
                        </div>
                      </article>
                    ))}
                  </div>
                </details>
              ))}
            </div>
          ) : (
            <p className="empty-message">Sin incidencias activas conocidas.</p>
          )}
        </section>
      </div>
    </main>
  );
}
